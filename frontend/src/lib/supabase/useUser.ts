"use client";

import { isAuthRetryableFetchError, type User } from "@supabase/supabase-js";
import posthog from "posthog-js";
import { useEffect, useState } from "react";
import { createClient } from "./client";
import { supabaseConfigured } from "./config";

const posthogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() && process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim(),
);

// This module is shared by every useUser() caller, so a user is identified once
// per browser session rather than once for each component that reads the session.
let identifiedUserId: string | null = null;

function personProperties(user: User): Record<string, string> {
  const properties: Record<string, string> = {};
  if (user.email) properties.email = user.email;

  const metadata = user.user_metadata ?? {};
  const name = [metadata.full_name, metadata.name].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
  if (name) properties.name = name.trim();

  return properties;
}

function identifyUser(user: User) {
  // Supabase user.id is the stable UUID that identifies the account, unlike its
  // mutable email address or profile name.
  if (!posthogConfigured || !user.id || identifiedUserId === user.id) return;

  if (identifiedUserId) posthog.reset();
  posthog.identify(user.id, personProperties(user));
  identifiedUserId = user.id;
}

function clearIdentifiedUser() {
  if (identifiedUserId && posthogConfigured) posthog.reset();
  identifiedUserId = null;
}

/** The signed-in user (null when signed out), or undefined while loading. */
export function useUser(): User | null | undefined {
  const [user, setUser] = useState<User | null | undefined>(
    supabaseConfigured ? undefined : null,
  );

  useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = createClient();
    supabase.auth.getUser().then(({ data, error }) => {
      // Supabase unreachable doesn't mean signed out: the stored session (below) stands.
      if (data.user || !isAuthRetryableFetchError(error)) {
        if (data.user) identifyUser(data.user);
        else clearIdentifiedUser();
        setUser(data.user);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) identifyUser(session.user);
      else clearIdentifiedUser();
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return user;
}
