"use client";

import { useEffect, useState } from "react";
import { playSfx } from "@/lib/arena/audio";

export type DebugTrigger = "win" | "loss" | "draw" | "big_win" | "reset";

export default function ArenaDebugPanel({
  onTrigger,
}: {
  onTrigger: (action: DebugTrigger) => void;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const isDev = process.env.NODE_ENV !== "production";
    const hasParam = new URLSearchParams(window.location.search).get("debug") === "1";
    setVisible(isDev || hasParam);
  }, []);

  if (!visible) return null;

  const buttons: { id: DebugTrigger; label: string; tone: string }[] = [
    { id: "win", label: "Win", tone: "border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/15" },
    { id: "big_win", label: "Big Win", tone: "border-amber-400/45 text-amber-200 hover:bg-amber-400/15" },
    { id: "loss", label: "Loss", tone: "border-rose-400/40 text-rose-200 hover:bg-rose-500/15" },
    { id: "draw", label: "Draw", tone: "border-yellow-300/40 text-yellow-200 hover:bg-yellow-400/15" },
    { id: "reset", label: "Reset", tone: "border-white/15 text-zinc-300 hover:bg-white/[0.08]" },
  ];

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-white/15 bg-black/40 px-3 py-2">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
        Visual Debug
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {buttons.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => {
              playSfx("click");
              onTrigger(b.id);
            }}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] transition ${b.tone}`}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}
