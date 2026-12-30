"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const BUTTON_CLASS =
  "rounded-md border border-neutral-200 bg-transparent px-2.5 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 sm:px-3 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900";

const PROFILE_PATH = "/stima-luce/profilo";

function isAnnoLuceProfilePath(pathname: string) {
  return pathname === PROFILE_PATH || pathname.startsWith(`${PROFILE_PATH}/`);
}

export function AnnoLuceAccountButton({
  initialSignedIn,
}: {
  initialSignedIn?: boolean;
}) {
  const pathname = usePathname();
  const onProfilePage = isAnnoLuceProfilePath(pathname);
  const signedInHref = onProfilePage ? "/stima-luce/account" : PROFILE_PATH;
  const signedInLabel = onProfilePage ? "Stime" : "Profilo";
  const [signedIn, setSignedIn] = useState<boolean | null>(
    initialSignedIn === undefined ? null : initialSignedIn,
  );

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};
    try {
      const supabase = createClient();
      void supabase.auth.getUser().then(({ data, error }) => {
        if (cancelled) return;
        if (data.user) {
          setSignedIn(true);
          return;
        }
        if (error && initialSignedIn !== undefined) return;
        setSignedIn(false);
      });
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          setSignedIn(true);
          return;
        }
        if (initialSignedIn === true) return;
        setSignedIn(false);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      if (!cancelled && initialSignedIn === undefined) {
        queueMicrotask(() => {
          if (!cancelled) setSignedIn(false);
        });
      }
    }
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [initialSignedIn]);

  if (signedIn === null) {
    return (
      <span
        className={`${BUTTON_CLASS} invisible pointer-events-none`}
        aria-hidden
      >
        {signedInLabel}
      </span>
    );
  }

  if (signedIn) {
    return (
      <Link href={signedInHref} className={BUTTON_CLASS}>
        {signedInLabel}
      </Link>
    );
  }

  return (
    <Link href="/stima-luce/accedi" className={BUTTON_CLASS}>
      Accedi
    </Link>
  );
}
