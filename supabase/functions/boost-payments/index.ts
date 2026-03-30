// supabase/functions/create-boost-checkout/index.ts
// Deploy: supabase functions deploy create-boost-checkout
//
// This Supabase Edge Function creates a Stripe Checkout session
// for listing boosts and handles the webhook to activate the boost.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Stripe from 'https://esm.sh/stripe@13?target=deno';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2023-10-16',
  httpClient: Stripe.createFetchHttpClient(),
});

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ============================================================
// POST /create-boost-checkout
// Body: { listing_id, boost_level, user_id }
// ============================================================
async function createCheckout(req: Request): Promise<Response> {
  const { listing_id, boost_level, user_id } = await req.json();

  const PLANS: Record<number, { name: string; days: number; price: number }> = {
    1: { name: 'Boost — 7 days',    days: 7,  price: 299  },  // cents
    2: { name: 'Top — 7 days',      days: 7,  price: 599  },
    3: { name: 'Featured — 30 days',days: 30, price: 1499 },
  };

  const plan = PLANS[boost_level];
  if (!plan) return new Response('Invalid boost level', { status: 400 });

  // Get listing info
  const { data: listing } = await supabase
    .from('listings').select('title').eq('id', listing_id).single();

  // Create pending purchase record
  const { data: purchase, error: purchaseError } = await supabase
    .from('boost_purchases')
    .insert({ listing_id, user_id, boost_level, duration_days: plan.days, price_paid: plan.price / 100, status: 'pending' })
    .select().single();
  if (purchaseError) throw purchaseError;

  // Create Stripe Checkout session
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card'],
    line_items: [{
      price_data: {
        currency: 'eur',
        product_data: {
          name: `CURATED ${plan.name}`,
          description: `Boost listing: "${listing?.title}"`,
        },
        unit_amount: plan.price,
      },
      quantity: 1,
    }],
    mode: 'payment',
    success_url: `${Deno.env.get('APP_URL')}/?boost=success&listing=${listing_id}`,
    cancel_url:  `${Deno.env.get('APP_URL')}/?boost=cancelled`,
    metadata: {
      listing_id,
      user_id,
      boost_level: String(boost_level),
      purchase_id: purchase.id,
      duration_days: String(plan.days),
    },
  });

  // Save payment intent ID
  await supabase.from('boost_purchases')
    .update({ stripe_payment_intent: session.payment_intent as string })
    .eq('id', purchase.id);

  return new Response(JSON.stringify({ url: session.url }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ============================================================
// POST /stripe-webhook
// Activates boost after successful payment
// ============================================================
async function handleWebhook(req: Request): Promise<Response> {
  const signature = req.headers.get('stripe-signature')!;
  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body, signature, Deno.env.get('STRIPE_WEBHOOK_SECRET')!
    );
  } catch (err) {
    return new Response(`Webhook Error: ${err.message}`, { status: 400 });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const { listing_id, boost_level, duration_days, purchase_id } = session.metadata!;

    await supabase.rpc('activate_boost', {
      p_listing_id: listing_id,
      p_boost_level: parseInt(boost_level),
      p_duration_days: parseInt(duration_days),
      p_stripe_payment_intent: session.payment_intent as string,
      p_price_paid: (session.amount_total || 0) / 100,
    });

    console.log(`Boost activated for listing ${listing_id}`);
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
}

// ============================================================
// Router
// ============================================================
serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const url = new URL(req.url);
  try {
    if (url.pathname.endsWith('create-boost-checkout')) return await createCheckout(req);
    if (url.pathname.endsWith('stripe-webhook')) return await handleWebhook(req);
    return new Response('Not found', { status: 404 });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
