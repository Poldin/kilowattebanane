"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function AnnoLuceAccountButton() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    void supabase.auth.getUser().then(({ data }) => {
      setSignedIn(Boolean(data.user));
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session?.user));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (signedIn) {
    return (
      <Link
        href="/anno-luce/account"
        className="rounded-md border border-neutral-200 bg-transparent px-2.5 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 sm:px-3 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
      >
        Account
      </Link>
    );
  }

  return (
    <Link
      href="/anno-luce/accedi"
      className="rounded-md border border-neutral-200 bg-transparent px-2.5 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 sm:px-3 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
    >
      Accedi
    </Link>
  );
}
