"use client";

import { useEffect } from "react";
import { REFERRAL_COOKIE_NAME } from "@/lib/referrals";

const STORAGE_KEY = "wager_arena_ref_code";

export default function ReferralLandingClient({ code }: { code: string }) {
  useEffect(() => {
    if (!code) return;
    try {
      const maxAge = 60 * 60 * 24 * 30; // 30 days
      document.cookie = `${REFERRAL_COOKIE_NAME}=${encodeURIComponent(code)}; path=/; max-age=${maxAge}; samesite=lax`;
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      /* ignore storage restrictions */
    }
  }, [code]);

  return null;
}
