import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill="#111114" stroke="rgba(255,255,255,.14)" />
      <path d="M20 6.5 33.5 20 20 33.5 6.5 20 20 6.5Z" stroke="#10B981" strokeWidth="2" />
      <path
        d="M20 13 27 20 20 27 13 20 20 13Z"
        fill="#10B981"
        fillOpacity="0.2"
        stroke="#F59E0B"
        strokeWidth="1.6"
      />
      <circle cx="20" cy="20" r="2.2" fill="#F4F4F5" />
    </svg>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
      <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
      <path d="M12 16.7v1.6" />
    </Svg>
  );
}

export function ShieldLockIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 2.8 19.5 5.6v6.1c0 4.6-3.1 7.8-7.5 9.5-4.4-1.7-7.5-4.9-7.5-9.5V5.6L12 2.8Z" />
      <rect x="9" y="11" width="6" height="4.8" rx="1.2" />
      <path d="M10.3 11V9.8a1.7 1.7 0 0 1 3.4 0V11" />
    </Svg>
  );
}

export function ShieldCheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 2.8 19.5 5.6v6.1c0 4.6-3.1 7.8-7.5 9.5-4.4-1.7-7.5-4.9-7.5-9.5V5.6L12 2.8Z" />
      <path d="m8.7 12 2.3 2.3 4.4-4.6" />
    </Svg>
  );
}

export function SpeakerIcon({ muted, ...props }: IconProps & { muted?: boolean }) {
  return (
    <Svg {...props}>
      <path d="M4 9.5v5h3.2l4.3 3.6V5.9L7.2 9.5H4Z" />
      {muted ? (
        <>
          <path d="m15.5 9.5 5 5" />
          <path d="m20.5 9.5-5 5" />
        </>
      ) : (
        <>
          <path d="M15.2 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18 6.4a8 8 0 0 1 0 11.2" />
        </>
      )}
    </Svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19 12H5" />
      <path d="m11 18-6-6 6-6" />
    </Svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </Svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 11a8 8 0 0 0-14.3-4.4L4 8.4" />
      <path d="M4 4v4.4h4.4" />
      <path d="M4 13a8 8 0 0 0 14.3 4.4L20 15.6" />
      <path d="M20 20v-4.4h-4.4" />
    </Svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.2" />
      <path d="M15.5 8.5V6.7a2 2 0 0 0-2-2H6.7a2 2 0 0 0-2 2v6.8a2 2 0 0 0 2 2h1.8" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m4.5 12.5 5 5 10-11" />
    </Svg>
  );
}

export function BoltIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M13 2.5 5.5 13.2H11l-1 8.3 8.5-11.2H13l0-7.8Z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </Svg>
  );
}

export function BotIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4.5" y="8" width="15" height="11" rx="3" />
      <path d="M12 8V4.5" />
      <circle cx="12" cy="3.6" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="13.2" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13.2" r="1.1" fill="currentColor" stroke="none" />
      <path d="M9.3 16.4h5.4" />
      <path d="M1.8 12.5v2.5M22.2 12.5v2.5" />
    </Svg>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.2" r="3.6" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </Svg>
  );
}

export function TrophyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 4h8v5.2a4 4 0 0 1-8 0V4Z" />
      <path d="M8 5.5H5.2v1.6A3.2 3.2 0 0 0 8 10.2M16 5.5h2.8v1.6a3.2 3.2 0 0 1-2.8 3.1" />
      <path d="M12 13.2V17M8.2 20h7.6M9.5 17h5" />
    </Svg>
  );
}

export function SpinnerIcon({ className = "h-4 w-4 animate-spin", ...props }: IconProps) {
  return (
    <Svg className={className} {...props}>
      <path d="M12 3a9 9 0 1 0 9 9" />
    </Svg>
  );
}

export function ChatBubbleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.8 8.8 0 0 1-3.8-.86L3 20.5l1.4-4.7A8.4 8.4 0 0 1 4 11.5a8.5 8.5 0 1 1 17 0Z" />
      <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth={2.4} />
    </Svg>
  );
}

export function SendIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 3 10 14" />
      <path d="m21 3-7 18-4-7-7-4 18-7Z" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M9.5 7V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7" />
      <path d="M6.5 7 7.4 19a1.8 1.8 0 0 0 1.8 1.7h5.6a1.8 1.8 0 0 0 1.8-1.7L17.5 7" />
      <path d="M10 11.2v5.5M14 11.2v5.5" />
    </Svg>
  );
}

export function GiftIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="8" width="17" height="4" rx="1" />
      <path d="M12 8v12.5" />
      <path d="M19 12v7.2a1.3 1.3 0 0 1-1.3 1.3H6.3A1.3 1.3 0 0 1 5 19.2V12" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10.5 3 12 8 12 8s1.5-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </Svg>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m12 3 1.8 4.9L19 9.7l-4.9 1.8L12 16.5l-1.8-5L5.2 9.7l5-1.8L12 3Z" />
      <path d="M19 16v4M17 18h4M5 17v2.5M3.8 18.2h2.5" />
    </Svg>
  );
}

export function UsersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5a6 6 0 0 1 12 0" />
      <circle cx="16.8" cy="9.5" r="2.4" />
      <path d="M16.5 14.4a4.6 4.6 0 0 1 4.5 5.1" />
    </Svg>
  );
}

export function CrownIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3.5 18 1.5-10 4.5 4L12 5.5l2.5 6.5 4.5-4 1.5 10H3.5Z" />
      <path d="M5 20.5h14" />
    </Svg>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="m8.2 10.8 7.5-4.2M8.2 13.2l7.5 4.2" />
    </Svg>
  );
}

export function XSocialIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function FacebookIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M13.5 21v-7.2h2.4l.4-2.8h-2.8V9.2c0-.8.25-1.4 1.45-1.4h1.5V5.3c-.26-.04-1.15-.12-2.18-.12-2.16 0-3.64 1.32-3.64 3.74V11H8.2v2.8h2.43V21h2.87z" />
    </svg>
  );
}

export function InstagramIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/* ── Rock · Paper · Scissors vector weapons ───────────────────────────── */

export type RpsMoveName = "ROCK" | "PAPER" | "SCISSORS";

export function RpsVector({ move, className = "h-16 w-16" }: { move: RpsMoveName | string; className?: string }) {
  if (move === "ROCK") {
    return (
      <svg viewBox="0 0 96 96" fill="none" className={className} aria-hidden="true">
        <path
          d="M48 7 79 23 89 56 67 88 29 88 7 56 17 23 48 7Z"
          fill="currentColor"
          fillOpacity="0.08"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M48 7v35M17 23l31 19 31-19M7 56l41-14 41 14M29 88l19-48 19 48M24 41l24-6 24 6M31 70l17-5 17 5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.85"
        />
        <path d="M48 7 38 34l10 8 10-8L48 7Z" fill="currentColor" fillOpacity="0.32" />
        <path d="M7 56 29 88l19-48L7 56Z" fill="currentColor" fillOpacity="0.12" />
      </svg>
    );
  }
  if (move === "PAPER") {
    return (
      <svg viewBox="0 0 96 96" fill="none" className={className} aria-hidden="true">
        <rect
          x="31"
          y="18"
          width="46"
          height="62"
          rx="7"
          transform="rotate(8 31 18)"
          stroke="currentColor"
          strokeOpacity="0.32"
          strokeWidth="2"
        />
        <rect
          x="20"
          y="12"
          width="50"
          height="68"
          rx="7"
          fill="currentColor"
          fillOpacity="0.07"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path d="M55 12v17h15" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path
          d="M31 40h25M31 50h28M31 60h20M31 70h13"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="62" cy="68" r="5" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 96" fill="none" className={className} aria-hidden="true">
      <circle cx="27" cy="73" r="11" stroke="currentColor" strokeWidth="3" />
      <circle cx="69" cy="73" r="11" stroke="currentColor" strokeWidth="3" />
      <path
        d="M34 64 73 17l7-4-2 10-40 50-4-9Z"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M62 64 23 17l-7-4 2 10 40 50 4-9Z"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="47" r="3.4" fill="currentColor" />
    </svg>
  );
}

/** Bold geometric glyph used on HUDs, chips and the waiting room. */
export function GameGlyph({ game, className = "h-5 w-5" }: { game: string; className?: string }) {
  switch (game) {
    case "COINFLIP":
      return (
        <Svg className={className}>
          <circle cx="12" cy="12" r="8.4" />
          <circle cx="12" cy="12" r="4.8" strokeDasharray="1.6 2.2" />
          <path d="M12 7.6v8.8" />
        </Svg>
      );
    case "RPSLS":
      return (
        <Svg className={className}>
          <path d="m12 3 8.5 6.2-3.2 9.8H6.7L3.5 9.2 12 3Z" />
          <circle cx="12" cy="12" r="2.2" />
        </Svg>
      );
    case "MORRA":
      return (
        <Svg className={className}>
          <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11" />
          <path d="M12 11V4.5a1.5 1.5 0 0 1 3 0V11" />
          <path d="M6.5 13.5v-2a1.5 1.5 0 0 1 3 0" />
          <path d="M15 11v1.5a4.5 4.5 0 0 1-9 0" />
          <path d="M6.5 13.5c0 4 2.2 6.5 5.5 6.5s5.5-2.5 5.5-6.5v-2a1.5 1.5 0 0 0-2.5-1.1" />
        </Svg>
      );
    case "GOLIATH":
      return (
        <Svg className={className}>
          <path d="M14.5 4.5 19.5 4.5 19.5 9.5 9.5 19.5 4.5 14.5 14.5 4.5Z" />
          <path d="m4 20 3.5-3.5M14 7l3 3" />
        </Svg>
      );
    case "MIND_READ":
      return (
        <Svg className={className}>
          <path d="M4 12h16" />
          <path d="m8 8-4 4 4 4" />
          <path d="m16 8 4 4-4 4" />
        </Svg>
      );
    case "BULLSEYE":
      return (
        <Svg className={className}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.8" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </Svg>
      );
    case "SHELL_GAME":
      return (
        <Svg className={className}>
          <path d="M6.5 5.5h11l-1.5 13H8L6.5 5.5Z" />
          <circle cx="12" cy="15" r="1.8" fill="currentColor" stroke="none" />
        </Svg>
      );
    case "BOMB_WIRE":
      return (
        <Svg className={className}>
          <circle cx="11" cy="13.5" r="6.5" />
          <path d="M15.5 8.5 18 6m0 0-1-2m1 2 2-1m-2 1 1 2" />
        </Svg>
      );
    case "MYSTERY_BOX":
      return (
        <Svg className={className}>
          <path d="M3.5 8.5 12 4l8.5 4.5v7L12 20l-8.5-4.5v-7Z" />
          <path d="M12 12v8M3.5 8.5 12 12l8.5-3.5" />
        </Svg>
      );
    default:
      return (
        <Svg className={className}>
          <path d="M12 3 20 7.4v9.2L12 21l-8-4.4V7.4L12 3Z" />
          <path d="m8.6 15.2 3.4-7 3.4 7M9.6 13h4.8" />
        </Svg>
      );
  }
}
