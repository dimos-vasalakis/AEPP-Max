"use client";

import type { User } from "@supabase/supabase-js";
import posthog from "posthog-js";
import { useEffect, useState } from "react";
import { createClient } from "./client";
import { supabaseConfigured } from "./config";

// This module-level value lets every useUser consumer share one PostHog identity
// boundary rather than identifying again for each component that reads the session.
let identifiedUserId: string | null = null;
const posthogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() && process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim(),
);

function syncPostHogIdentity(user: User | null) {
  if (!posthogConfigured) return;

  const nextUserId = user?.id ?? null;
  if (nextUserId === identifiedUserId) return;

  // A direct account switch must not retain the previous person's analytics state.
  if (identifiedUserId) posthog.reset();

  if (user) {
    const name = [user.user_metadata.full_name, user.user_metadata.name].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    const properties: Record<string, string> = {};
    if (user.email) properties.email = user.email;
    if (name) properties.name = name.trim();

    // Supabase user IDs are immutable account UUIDs; email and name are person properties.
    posthog.identify(user.id, properties);
  }

  identifiedUserId = nextUserId;
}

/** The signed-in user (null when signed out), or undefined while loading. */
export function useUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(
    supabaseConfigured ? undefined : null,
  );

  useEffect(() => {
    if (!supabaseConfigured) return;
    const setSessionUser = (nextUser: User | null) => {
      syncPostHogIdentity(nextUser);
      setUser(nextUser);
    };
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setSessionUser(data.user));
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setSessionUser(session?.user ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  return user;
}
