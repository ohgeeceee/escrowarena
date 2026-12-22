"use client";

import { useSyncExternalStore } from "react";
import { hydrateMuted, isMuted, setMuted, subscribeMuted } from "./audio";

const serverSnapshot = () => false;

/** Shared mute state backed by localStorage; SSR renders unmuted then syncs. */
export function useMuted(): { muted: boolean; toggle: () => void; set: (next: boolean) => void } {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, serverSnapshot);
  return {
    muted,
    toggle: () => setMuted(!isMuted()),
    set: (next: boolean) => setMuted(next),
  };
}

export { hydrateMuted };
