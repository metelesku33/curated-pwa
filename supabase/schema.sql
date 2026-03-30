-- ============================================================
-- CURATED Marketplace — Supabase Database Schema
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- Enable UUID extension (already on by default in Supabase)
create extension if not exists "uuid-ossp";

-- ============================================================
-- 1. PROFILES (extends Supabase auth.users)
-- ============================================================
create table public.profiles (
  id          uuid references auth.users(id) on delete cascade primary key,
  username    text unique not null,
  full_name   text,
  avatar_url  text,
  bio         text,
  location    text,
  phone       text,
  rating      numeric(3,2) default 5.00,
  review_count integer default 0,
  verified    boolean default false,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'avatar_url', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 2. CATEGORIES
-- ============================================================
create table public.categories (
  id    serial primary key,
  slug  text unique not null,
  name  text not null,
  icon  text not null,  -- Material Symbol name
  count integer default 0
);

insert into public.categories (slug, name, icon) values
  ('furniture',   'Furniture',    'chair'),
  ('electronics', 'Electronics',  'devices'),
  ('vehicles',    'Vehicles',     'directions_car'),
  ('fashion',     'Fashion',      'checkroom'),
  ('housing',     'Housing',      'home_work'),
  ('services',    'Services',     'handyman'),
  ('collectibles','Collectibles', 'diamond'),
  ('jobs',        'Jobs',         'work'),
  ('other',       'Other',        'inventory_2');

-- ============================================================
-- 3. LISTINGS
-- ============================================================
create table public.listings (
  id           uuid default uuid_generate_v4() primary key,
  user_id      uuid references public.profiles(id) on delete cascade not null,
  title        text not null,
  description  text,
  price        numeric(12,2) not null,
  currency     text default 'USD',
  category_id  integer references public.categories(id),
  condition    text check (condition in ('new','like_new','good','fair','poor')) default 'good',
  location     text,
  latitude     numeric(10,7),
  longitude    numeric(10,7),
  images       text[] default '{}',   -- array of Storage URLs
  status       text check (status in ('active','pending','sold','deleted')) default 'active',
  view_count   integer default 0,
  -- Topping / boosting
  is_featured  boolean default false,
  featured_until timestamptz,
  boost_level  integer default 0 check (boost_level between 0 and 3),
  -- metadata
  created_at   timestamptz default now(),
  updated_at   timestamptz default now(),
  sold_at      timestamptz
);

-- Full text search index
create index listings_fts_idx on public.listings
  using gin(to_tsvector('english', title || ' ' || coalesce(description, '')));

-- Location index
create index listings_location_idx on public.listings(latitude, longitude);

-- Status + featured index (for sorted feed)
create index listings_feed_idx on public.listings(status, is_featured desc, boost_level desc, created_at desc);

-- Increment view count (called from frontend)
create or replace function public.increment_view_count(listing_id uuid)
returns void language plpgsql security definer as $$
begin
  update public.listings set view_count = view_count + 1 where id = listing_id;
end;
$$;

-- Auto-update updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

create trigger listings_updated_at before update on public.listings
  for each row execute function public.set_updated_at();

-- ============================================================
-- 4. LISTING IMAGES (Storage bucket config is done separately)
-- ============================================================
-- Images are stored in Supabase Storage bucket "listing-images"
-- URL format: {SUPABASE_URL}/storage/v1/object/public/listing-images/{user_id}/{listing_id}/{filename}
-- The listings.images column stores the public URLs

-- ============================================================
-- 5. SAVED / FAVOURITES
-- ============================================================
create table public.saved_listings (
  user_id    uuid references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, listing_id)
);

-- ============================================================
-- 6. MESSAGES (simple thread per listing between two users)
-- ============================================================
create table public.message_threads (
  id          uuid default uuid_generate_v4() primary key,
  listing_id  uuid references public.listings(id) on delete set null,
  buyer_id    uuid references public.profiles(id) on delete cascade,
  seller_id   uuid references public.profiles(id) on delete cascade,
  last_message_at timestamptz default now(),
  created_at  timestamptz default now(),
  unique(listing_id, buyer_id, seller_id)
);

create table public.messages (
  id         uuid default uuid_generate_v4() primary key,
  thread_id  uuid references public.message_threads(id) on delete cascade not null,
  sender_id  uuid references public.profiles(id) on delete cascade not null,
  body       text not null,
  read       boolean default false,
  created_at timestamptz default now()
);

create index messages_thread_idx on public.messages(thread_id, created_at);

-- Update thread's last_message_at on new message
create or replace function public.update_thread_last_message()
returns trigger language plpgsql as $$
begin
  update public.message_threads set last_message_at = now() where id = new.thread_id;
  return new;
end;
$$;

create trigger on_new_message after insert on public.messages
  for each row execute function public.update_thread_last_message();

-- ============================================================
-- 7. BOOST / TOP PURCHASES (payment via Stripe webhook)
-- ============================================================
create table public.boost_purchases (
  id           uuid default uuid_generate_v4() primary key,
  listing_id   uuid references public.listings(id) on delete cascade not null,
  user_id      uuid references public.profiles(id) on delete cascade not null,
  boost_level  integer not null check (boost_level between 1 and 3),
  duration_days integer not null,  -- 1, 7, 30
  price_paid   numeric(8,2) not null,
  currency     text default 'EUR',
  stripe_payment_intent text unique,
  status       text check (status in ('pending','paid','expired','refunded')) default 'pending',
  starts_at    timestamptz,
  expires_at   timestamptz,
  created_at   timestamptz default now()
);

-- After successful payment: activate boost on listing
create or replace function public.activate_boost(
  p_listing_id uuid,
  p_boost_level integer,
  p_duration_days integer,
  p_stripe_payment_intent text,
  p_price_paid numeric
)
returns void language plpgsql security definer as $$
declare
  v_expires_at timestamptz := now() + (p_duration_days || ' days')::interval;
begin
  -- Update listing
  update public.listings set
    is_featured   = true,
    boost_level   = p_boost_level,
    featured_until = v_expires_at,
    updated_at    = now()
  where id = p_listing_id;

  -- Record purchase
  update public.boost_purchases set
    status     = 'paid',
    starts_at  = now(),
    expires_at = v_expires_at
  where stripe_payment_intent = p_stripe_payment_intent;
end;
$$;

-- Cron job to expire boosts (run via pg_cron or Supabase Edge Function scheduler)
create or replace function public.expire_boosts()
returns void language plpgsql security definer as $$
begin
  update public.listings set
    is_featured    = false,
    boost_level    = 0,
    featured_until = null
  where is_featured = true
    and featured_until < now();

  update public.boost_purchases set status = 'expired'
  where status = 'paid' and expires_at < now();
end;
$$;

-- ============================================================
-- 8. REVIEWS
-- ============================================================
create table public.reviews (
  id          uuid default uuid_generate_v4() primary key,
  reviewer_id uuid references public.profiles(id) on delete cascade,
  reviewed_id uuid references public.profiles(id) on delete cascade,
  listing_id  uuid references public.listings(id) on delete set null,
  rating      integer not null check (rating between 1 and 5),
  body        text,
  created_at  timestamptz default now(),
  unique(reviewer_id, listing_id)
);

-- Recalculate seller rating after new review
create or replace function public.update_seller_rating()
returns trigger language plpgsql as $$
begin
  update public.profiles set
    rating       = (select avg(rating)::numeric(3,2) from public.reviews where reviewed_id = new.reviewed_id),
    review_count = (select count(*) from public.reviews where reviewed_id = new.reviewed_id)
  where id = new.reviewed_id;
  return new;
end;
$$;

create trigger on_new_review after insert on public.reviews
  for each row execute function public.update_seller_rating();

-- ============================================================
-- 9. ROW LEVEL SECURITY (RLS)
-- ============================================================

-- PROFILES
alter table public.profiles enable row level security;
create policy "Public profiles are viewable by everyone" on public.profiles for select using (true);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);

-- LISTINGS
alter table public.listings enable row level security;
create policy "Active listings are public" on public.listings for select using (status != 'deleted');
create policy "Users can insert own listings" on public.listings for insert with check (auth.uid() = user_id);
create policy "Users can update own listings" on public.listings for update using (auth.uid() = user_id);
create policy "Users can delete own listings" on public.listings for delete using (auth.uid() = user_id);

-- SAVED
alter table public.saved_listings enable row level security;
create policy "Users can manage own saves" on public.saved_listings using (auth.uid() = user_id);

-- MESSAGES
alter table public.message_threads enable row level security;
create policy "Thread participants can view" on public.message_threads for select
  using (auth.uid() = buyer_id or auth.uid() = seller_id);
create policy "Buyers can create threads" on public.message_threads for insert
  with check (auth.uid() = buyer_id);

alter table public.messages enable row level security;
create policy "Thread participants can view messages" on public.messages for select
  using (
    auth.uid() in (
      select buyer_id from public.message_threads where id = thread_id
      union
      select seller_id from public.message_threads where id = thread_id
    )
  );
create policy "Participants can send messages" on public.messages for insert
  with check (auth.uid() = sender_id);

-- REVIEWS
alter table public.reviews enable row level security;
create policy "Reviews are public" on public.reviews for select using (true);
create policy "Users can write reviews" on public.reviews for insert with check (auth.uid() = reviewer_id);

-- BOOST PURCHASES
alter table public.boost_purchases enable row level security;
create policy "Users can view own boosts" on public.boost_purchases for select using (auth.uid() = user_id);
create policy "Users can create boost records" on public.boost_purchases for insert with check (auth.uid() = user_id);

-- ============================================================
-- 10. STORAGE BUCKETS (run in Supabase Dashboard → Storage)
-- ============================================================
-- Create via Dashboard OR via this SQL:

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'listing-images',
  'listing-images',
  true,
  10485760,  -- 10 MB per file
  array['image/jpeg','image/png','image/webp','image/gif']
) on conflict do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,   -- 2 MB
  array['image/jpeg','image/png','image/webp']
) on conflict do nothing;

-- Storage RLS policies
create policy "Listing images are publicly accessible"
  on storage.objects for select using (bucket_id = 'listing-images');

create policy "Users can upload listing images"
  on storage.objects for insert
  with check (bucket_id = 'listing-images' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "Users can delete own listing images"
  on storage.objects for delete
  using (bucket_id = 'listing-images' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "Avatars are public"
  on storage.objects for select using (bucket_id = 'avatars');

create policy "Users can upload own avatar"
  on storage.objects for insert
  with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);

-- ============================================================
-- DONE. Next step: copy .env.example → .env and fill in values
-- ============================================================
