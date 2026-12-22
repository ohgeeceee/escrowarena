"use client";

import { useId } from "react";
import styles from "./CoinFlipStage.module.css";

/**
 * Embossed vector coin face. Rendered inside the 3D coin disc; all artwork is
 * inline SVG so it stays sharp at any size and needs no image assets.
 */
export default function CoinFace({ face }: { face: "HEADS" | "TAILS" }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const heads = face === "HEADS";
  const metal = `url(#metal-${uid})`;
  const display = "var(--font-space-grotesk), sans-serif";
  const mono = "var(--font-jetbrains-mono), monospace";

  return (
    <div className={`${styles.inner} ${heads ? styles.innerHeads : styles.innerTails}`}>
      <div className={styles.faceRing} />
      <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={`metal-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.34" stopColor={heads ? "#d4d4d8" : "#f4e4c4"} />
            <stop offset="0.62" stopColor={heads ? "#8a8a94" : "#c29d63"} />
            <stop offset="1" stopColor={heads ? "#f4f4f5" : "#f7e7c6"} />
          </linearGradient>
        </defs>

        {/* etched rings */}
        <circle cx="100" cy="100" r="86" fill="none" stroke={metal} strokeOpacity="0.38" strokeWidth="1.2" strokeDasharray="2 5" />
        <circle cx="100" cy="100" r="79" fill="none" stroke={metal} strokeOpacity="0.22" strokeWidth="1" />
        <circle cx="100" cy="100" r="72" fill="none" stroke="#000" strokeOpacity="0.45" strokeWidth="1.2" />
        <circle cx="100" cy="100" r="71" fill="none" stroke={metal} strokeOpacity="0.14" strokeWidth="0.8" />

        {/* compass ticks */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line
            key={deg}
            x1="100"
            y1="20"
            x2="100"
            y2={deg % 90 === 0 ? "26" : "23.5"}
            stroke={metal}
            strokeOpacity="0.7"
            strokeWidth="1.6"
            strokeLinecap="round"
            transform={`rotate(${deg} 100 100)`}
          />
        ))}

        <text
          x="100"
          y="39"
          textAnchor="middle"
          fill={metal}
          fillOpacity="0.78"
          style={{ fontFamily: mono, fontSize: 7.4, letterSpacing: 2.8, fontWeight: 600 }}
        >
          WAGER ARENA
        </text>

        {heads ? (
          <g transform="translate(100 82)">
            <path
              d="M0 -28 L26 -4 L32 16 L-32 16 L-26 -4 Z"
              fill="#000"
              fillOpacity="0.5"
              transform="translate(0 1.8)"
            />
            <path d="M-31 16 L-35 -13 L-17 -1 L0 -25 L17 -1 L35 -13 L31 16 Z" fill={metal} />
            <rect x="-31" y="20" width="62" height="6.5" rx="2" fill={metal} />
            <path
              d="M0 -25 V16 M-17 -1 V16 M17 -1 V16 M-35 -13 L-31 16 M35 -13 L31 16"
              stroke="#0b0b0d"
              strokeOpacity="0.38"
              strokeWidth="1.2"
              fill="none"
            />
            <circle cx="-35" cy="-16" r="3.6" fill={metal} />
            <circle cx="0" cy="-28" r="3.6" fill={metal} />
            <circle cx="35" cy="-16" r="3.6" fill={metal} />
          </g>
        ) : (
          <g transform="translate(100 82)" fill="none" stroke={metal}>
            <path d="M0 -24 L24 0 L0 24 L-24 0 Z" fill="#000" fillOpacity="0.45" stroke="none" transform="translate(0 1.8)" />
            <path d="M0 -24 L24 0 L0 24 L-24 0 Z" strokeWidth="2.8" fill={metal} fillOpacity="0.16" />
            <path d="M0 -14 L14 0 L0 14 L-14 0 Z" fill={metal} stroke="none" />
            <path d="M0 -14 L0 14 M-14 0 L14 0" stroke="#1a130b" strokeOpacity="0.55" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="4.6" fill="#1a130b" stroke="none" />
            <path d="M-37 0 H-29 M29 0 H37 M0 -37 V-29 M0 29 V37" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="-37" cy="0" r="2" fill={metal} stroke="none" />
            <circle cx="37" cy="0" r="2" fill={metal} stroke="none" />
          </g>
        )}

        {/* embossed wordmark */}
        <text
          x="100"
          y="141.5"
          textAnchor="middle"
          fill="#000"
          fillOpacity="0.55"
          style={{ fontFamily: display, fontWeight: 700, fontSize: 29, letterSpacing: 5.5 }}
        >
          {face}
        </text>
        <text
          x="100"
          y="140"
          textAnchor="middle"
          fill={metal}
          style={{ fontFamily: display, fontWeight: 700, fontSize: 29, letterSpacing: 5.5 }}
        >
          {face}
        </text>

        <text
          x="100"
          y="164"
          textAnchor="middle"
          fill={metal}
          fillOpacity="0.7"
          style={{ fontFamily: mono, fontSize: 6.4, letterSpacing: 2, fontWeight: 600 }}
        >
          PROVABLY FAIR · 1V1
        </text>
      </svg>

      <div className={styles.sheen} />
    </div>
  );
}
