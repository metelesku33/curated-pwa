// ============================================================
// supabase/client.js — Supabase client + full API layer
// Import this in index.html via: <script type="module" src="supabase/client.js">
// ============================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// --------------- CONFIG ---------------
// Replace these with your project values from:
// Supabase Dashboard → Project Settings → API
const SUPABASE_URL = window.SUPABASE_URL || 'https://YOUR_PROJECT_ID.supabase.co';
const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY || 'YOUR_ANON_PUBLIC_KEY';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,       // keeps user logged in across refreshes
    detectSessionInUrl: true,   // handles magic link / OAuth redirect
  },
});

// ============================================================
// AUTH API
// ============================================================
export const Auth = {

  /** Sign up with email + password */
  async signUp({ email, password, username, fullName }) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { username, full_name: fullName },
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) throw error;
    return data;
  },

  /** Sign in with email + password */
  async signIn({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  /** Sign in via Google OAuth */
  async signInWithGoogle() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
  },

  /** Sign out */
  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  /** Get current session */
  async getSession() {
    const { data } = await supabase.auth.getSession();
    return data.session;
  },

  /** Get current user */
  async getUser() {
    const { data } = await supabase.auth.getUser();
    return data.user;
  },

  /** Listen to auth state changes */
  onAuthChange(callback) {
    return supabase.auth.onAuthStateChange((_event, session) => callback(session));
  },
};

// ============================================================
// PROFILES API
// ============================================================
export const Profiles = {

  async get(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) throw error;
    return data;
  },

  async update(userId, updates) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /** Upload avatar image, return public URL */
  async uploadAvatar(userId, file) {
    const ext = file.name.split('.').pop();
    const path = `${userId}/avatar.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true });
    if (uploadError) throw uploadError;
    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    return data.publicUrl;
  },
};

// ============================================================
// LISTINGS API
// ============================================================
export const Listings = {

  /**
   * Fetch paginated listings for the main feed.
   * Featured/boosted listings appear first.
   */
  async getFeed({ page = 0, pageSize = 20, categorySlug = null } = {}) {
    let query = supabase
      .from('listings')
      .select(`
        *,
        profiles ( id, username, avatar_url, rating, verified ),
        categories ( slug, name, icon )
      `)
      .eq('status', 'active')
      .order('boost_level', { ascending: false })
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);

    if (categorySlug) {
      const { data: cat } = await supabase
        .from('categories').select('id').eq('slug', categorySlug).single();
      if (cat) query = query.eq('category_id', cat.id);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  /** Full-text search */
  async search({ query, categorySlug = null, minPrice = null, maxPrice = null, page = 0, pageSize = 20 } = {}) {
    let q = supabase
      .from('listings')
      .select(`*, profiles(id,username,avatar_url,rating), categories(slug,name,icon)`)
      .eq('status', 'active')
      .order('boost_level', { ascending: false })
      .order('created_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);

    if (query) q = q.textSearch('title', query, { type: 'websearch', config: 'english' });
    if (categorySlug) {
      const { data: cat } = await supabase.from('categories').select('id').eq('slug', categorySlug).single();
      if (cat) q = q.eq('category_id', cat.id);
    }
    if (minPrice !== null) q = q.gte('price', minPrice);
    if (maxPrice !== null) q = q.lte('price', maxPrice);

    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  /** Get single listing by ID, also increments view count */
  async getById(id) {
    const { data, error } = await supabase
      .from('listings')
      .select(`*, profiles(id,username,avatar_url,rating,review_count,verified,location), categories(slug,name,icon)`)
      .eq('id', id)
      .single();
    if (error) throw error;
    // Fire-and-forget view count increment
    supabase.rpc('increment_view_count', { listing_id: id }).then(() => {});
    return data;
  },

  /** Get listings by current user */
  async getMyListings(userId, status = null) {
    let q = supabase
      .from('listings')
      .select(`*, categories(slug,name,icon)`)
      .eq('user_id', userId)
      .neq('status', 'deleted')
      .order('created_at', { ascending: false });
    if (status) q = q.eq('status', status);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  /** Create a new listing (without images — add images after) */
  async create({ userId, title, description, price, categorySlug, condition, location }) {
    const { data: cat } = await supabase
      .from('categories').select('id').eq('slug', categorySlug).single();

    const { data, error } = await supabase
      .from('listings')
      .insert({
        user_id: userId,
        title,
        description,
        price,
        category_id: cat?.id,
        condition,
        location,
        status: 'active',
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /**
   * Upload images for a listing.
   * Returns array of public URLs which are saved to listings.images.
   */
  async uploadImages(userId, listingId, files) {
    const urls = [];
    for (const file of files) {
      const ext = file.name.split('.').pop();
      const path = `${userId}/${listingId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage
        .from('listing-images')
        .upload(path, file, { cacheControl: '3600', upsert: false });
      if (error) throw error;
      const { data } = supabase.storage.from('listing-images').getPublicUrl(path);
      urls.push(data.publicUrl);
    }
    // Append URLs to the listing
    const { data: listing } = await supabase
      .from('listings').select('images').eq('id', listingId).single();
    const merged = [...(listing.images || []), ...urls];
    await supabase.from('listings').update({ images: merged }).eq('id', listingId);
    return urls;
  },

  async update(listingId, updates) {
    const { data, error } = await supabase
      .from('listings').update(updates).eq('id', listingId).select().single();
    if (error) throw error;
    return data;
  },

  async markSold(listingId) {
    return Listings.update(listingId, { status: 'sold', sold_at: new Date().toISOString() });
  },

  async delete(listingId) {
    // Soft delete
    return Listings.update(listingId, { status: 'deleted' });
  },
};

// ============================================================
// SAVED / FAVOURITES API
// ============================================================
export const Saved = {

  async getAll(userId) {
    const { data, error } = await supabase
      .from('saved_listings')
      .select(`listing_id, listings(*, profiles(username,avatar_url), categories(slug,name,icon))`)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data.map(d => d.listings);
  },

  async toggle(userId, listingId) {
    const { data: existing } = await supabase
      .from('saved_listings')
      .select('listing_id')
      .eq('user_id', userId)
      .eq('listing_id', listingId)
      .single();

    if (existing) {
      await supabase.from('saved_listings')
        .delete().eq('user_id', userId).eq('listing_id', listingId);
      return false; // now unsaved
    } else {
      await supabase.from('saved_listings')
        .insert({ user_id: userId, listing_id: listingId });
      return true; // now saved
    }
  },

  async isSaved(userId, listingId) {
    const { data } = await supabase
      .from('saved_listings')
      .select('listing_id')
      .eq('user_id', userId)
      .eq('listing_id', listingId)
      .single();
    return !!data;
  },
};

// ============================================================
// MESSAGES API
// ============================================================
export const Messages = {

  /** Get or create a thread between buyer and seller for a listing */
  async getOrCreateThread(listingId, buyerId, sellerId) {
    // Try to find existing thread
    const { data: existing } = await supabase
      .from('message_threads')
      .select('*')
      .eq('listing_id', listingId)
      .eq('buyer_id', buyerId)
      .single();
    if (existing) return existing;

    const { data, error } = await supabase
      .from('message_threads')
      .insert({ listing_id: listingId, buyer_id: buyerId, seller_id: sellerId })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /** Get all threads for a user (inbox) */
  async getInbox(userId) {
    const { data, error } = await supabase
      .from('message_threads')
      .select(`
        *,
        listings(id, title, images, price),
        buyer:profiles!message_threads_buyer_id_fkey(id, username, avatar_url),
        seller:profiles!message_threads_seller_id_fkey(id, username, avatar_url),
        messages(body, created_at, read, sender_id)
      `)
      .or(`buyer_id.eq.${userId},seller_id.eq.${userId}`)
      .order('last_message_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  /** Get messages in a thread */
  async getMessages(threadId) {
    const { data, error } = await supabase
      .from('messages')
      .select(`*, profiles(id, username, avatar_url)`)
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data;
  },

  /** Send a message */
  async send(threadId, senderId, body) {
    const { data, error } = await supabase
      .from('messages')
      .insert({ thread_id: threadId, sender_id: senderId, body })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /** Mark all messages in thread as read */
  async markRead(threadId, userId) {
    await supabase
      .from('messages')
      .update({ read: true })
      .eq('thread_id', threadId)
      .neq('sender_id', userId);
  },

  /**
   * Subscribe to real-time messages in a thread.
   * Returns unsubscribe function — call it on cleanup.
   */
  subscribe(threadId, onMessage) {
    const channel = supabase
      .channel(`thread:${threadId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `thread_id=eq.${threadId}`,
      }, payload => onMessage(payload.new))
      .subscribe();
    return () => supabase.removeChannel(channel);
  },
};

// ============================================================
// BOOST API (frontend side — Stripe handled server-side)
// ============================================================
export const Boosts = {

  PLANS: [
    { level: 1, name: 'Boost',    days: 7,  price: 2.99,  label: '7 days',  description: 'Appear above regular listings' },
    { level: 2, name: 'Top',      days: 7,  price: 5.99,  label: '7 days',  description: 'Top section placement + badge' },
    { level: 3, name: 'Featured', days: 30, price: 14.99, label: '30 days', description: 'Homepage featured slot + badge' },
  ],

  /**
   * Create a pending boost purchase record.
   * Returns the record ID — pass to Stripe payment metadata.
   */
  async createPendingPurchase(listingId, userId, plan) {
    const { data, error } = await supabase
      .from('boost_purchases')
      .insert({
        listing_id: listingId,
        user_id: userId,
        boost_level: plan.level,
        duration_days: plan.days,
        price_paid: plan.price,
        status: 'pending',
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /** Get boost status for a listing */
  async getStatus(listingId) {
    const { data } = await supabase
      .from('listings')
      .select('is_featured, boost_level, featured_until')
      .eq('id', listingId)
      .single();
    return data;
  },
};

// ============================================================
// CATEGORIES API
// ============================================================
export const Categories = {
  async getAll() {
    const { data, error } = await supabase.from('categories').select('*').order('name');
    if (error) throw error;
    return data;
  },
};

// ============================================================
// REALTIME — convenience wrapper
// ============================================================
export const Realtime = {
  /** Subscribe to new listings in a category */
  onNewListing(categoryId, callback) {
    const channel = supabase
      .channel('new-listings')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'listings',
        filter: categoryId ? `category_id=eq.${categoryId}` : undefined,
      }, payload => callback(payload.new))
      .subscribe();
    return () => supabase.removeChannel(channel);
  },
};

export default supabase;
