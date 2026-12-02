import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

// getSessionUser() is a network round trip to the auth server. Most
// screens only need the signed-in user's id or metadata, which the locally
// stored session already has (getSession refreshes an expired token first).
// RLS on the server still guards every query, so use these for "who am I".
// Keep getUser() only where the server must validate the token itself.

export async function getCurrentUser(): Promise<User | null> {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user ?? null;
}

export async function getCurrentUserId(): Promise<string | null> {
  return (await getCurrentUser())?.id ?? null;
}

// Same `{ data: { user } }` shape as getSessionUser(), for call sites
// that already destructure it.
export async function getSessionUser(): Promise<{ data: { user: User | null } }> {
  return { data: { user: await getCurrentUser() } };
}
