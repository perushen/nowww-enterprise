"use client";

import { createBrowserClient } from "@supabase/ssr";
import { publicSupabaseConfig, authFetch } from "./config";

export function createClient() {
  const config = publicSupabaseConfig();
  if (!config) {
    throw new Error("Supabase is not configured");
  }
  return createBrowserClient(config.url, config.key, { global: { fetch: authFetch } });
}

export function isSupabaseConfigured() {
  return Boolean(publicSupabaseConfig());
}
