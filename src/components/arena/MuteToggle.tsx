"use client";

import { useEffect } from "react";
import { hydrateMuted, useMuted } from "@/lib/arena/useMuted";
import { playSfx } from "@/lib/arena/audio";
import { SpeakerIcon } from "./icons";

export default function MuteToggle({ className = "" }: { className?: string }) {
  const { muted, set } = useMuted();

  useEffect(() => {
    hydrateMuted();
  }, []);

  function toggle() {
    if (muted) {
      set(false);
      playSfx("click");
    } else {
      playSfx("click");
      set(true);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={muted}
      aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
      title={muted ? "Sound off — click to unmute" : "Sound on — click to mute"}
      className={`touch-target group inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 ${className}`}
    >
      <SpeakerIcon muted={muted} className="h-4 w-4" />
      <span className="hidden font-mono text-[10px] font-semibold uppercase tracking-[0.16em] sm:inline">
        {muted ? "Muted" : "Sound"}
      </span>
    </button>
  );
}
