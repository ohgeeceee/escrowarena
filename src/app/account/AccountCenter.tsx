"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  LockIcon,
  ShieldCheckIcon,
  ShieldLockIcon,
  SpinnerIcon,
  UserIcon,
} from "@/components/arena/icons";
import type { ApiAccountProfile } from "@/lib/client-types";
import { generateQrSvgPath } from "@/lib/qr-svg";
import type { KycDocumentType, KycStatus } from "@/types/domain";

const AVATAR_THEMES: Record<string, { label: string; bg: string; ring: string; text: string }> = {
  emerald: {
    label: "Emerald",
    bg: "from-emerald-400/30 to-emerald-600/20",
    ring: "border-emerald-400/50",
    text: "text-emerald-200",
  },
  amber: {
    label: "Amber",
    bg: "from-amber-400/30 to-amber-600/20",
    ring: "border-amber-400/50",
    text: "text-amber-200",
  },
  sky: {
    label: "Sky",
    bg: "from-sky-400/30 to-sky-600/20",
    ring: "border-sky-400/50",
    text: "text-sky-200",
  },
  violet: {
    label: "Violet",
    bg: "from-violet-400/30 to-violet-600/20",
    ring: "border-violet-400/50",
    text: "text-violet-200",
  },
  rose: {
    label: "Rose",
    bg: "from-rose-400/30 to-rose-600/20",
    ring: "border-rose-400/50",
    text: "text-rose-200",
  },
  zinc: {
    label: "Obsidian",
    bg: "from-zinc-400/25 to-zinc-700/20",
    ring: "border-zinc-400/40",
    text: "text-zinc-200",
  },
};

const DOC_TYPE_LABELS: Record<KycDocumentType, string> = {
  PASSPORT: "Passport",
  DRIVERS_LICENSE: "Driver's License",
  NATIONAL_ID: "National / State ID",
};

function KycBadge({ status }: { status: KycStatus }) {
  const styles: Record<KycStatus, string> = {
    VERIFIED: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200",
    PENDING: "border-amber-400/45 bg-amber-400/15 text-amber-200",
    REJECTED: "border-rose-500/45 bg-rose-500/15 text-rose-200",
    UNVERIFIED: "border-white/15 bg-white/[0.05] text-zinc-400",
  };
  const labels: Record<KycStatus, string> = {
    VERIFIED: "Verified Identity",
    PENDING: "KYC Pending Review",
    REJECTED: "KYC Needs Resubmission",
    UNVERIFIED: "Identity Unverified",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${styles[status]}`}
    >
      <ShieldCheckIcon className="h-3.5 w-3.5" />
      {labels[status]}
    </span>
  );
}

async function compressImageFile(file: File, maxDim: number, quality = 0.85): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select a PNG, JPEG, or WebP image file.");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function AccountCenter() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");

  const [tab, setTab] = useState<"profile" | "security" | "verify">(
    initialTab === "security" || initialTab === "verify" ? initialTab : "profile",
  );
  const [profile, setProfile] = useState<ApiAccountProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [bio, setBio] = useState("");
  const [country, setCountry] = useState("");
  const [avatarColor, setAvatarColor] = useState("emerald");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [sessionBusy, setSessionBusy] = useState(false);

  // Password change state
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // 2FA state
  const [twoFaSetup, setTwoFaSetup] = useState<{
    secret: string;
    formattedSecret: string;
    otpauthUri: string;
  } | null>(null);
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState("");
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [twoFaMsg, setTwoFaMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [freshBackupCodes, setFreshBackupCodes] = useState<string[] | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // 2FA manage (disable / regen)
  const [manageMode, setManageMode] = useState<"none" | "regen" | "disable">("none");
  const [managePassword, setManagePassword] = useState("");
  const [manageCode, setManageCode] = useState("");

  // KYC form state
  const [kycName, setKycName] = useState("");
  const [kycDob, setKycDob] = useState("");
  const [kycCountry, setKycCountry] = useState("");
  const [kycDocType, setKycDocType] = useState<KycDocumentType>("DRIVERS_LICENSE");
  const [kycDocNum, setKycDocNum] = useState("");
  const [kycFront, setKycFront] = useState<string | null>(null);
  const [kycBack, setKycBack] = useState<string | null>(null);
  const [kycSelfie, setKycSelfie] = useState<string | null>(null);
  const [kycNote, setKycNote] = useState("");
  const [kycBusy, setKycBusy] = useState(false);
  const [kycMsg, setKycMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/account/profile", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError(data?.error?.message ?? `Failed to load account (${res.status})`);
        return;
      }
      const p = data.profile as ApiAccountProfile;
      setProfile(p);
      setDisplayName(p.displayName);
      setEmail(p.email);
      setBio(p.bio ?? "");
      setCountry(p.country ?? "");
      setAvatarColor(p.avatarColor || "emerald");
      setAvatarUrl(p.avatarUrl ?? null);
      setKycCountry((prev) => prev || p.country || "");
      setLoadError(null);
    } catch {
      setLoadError("Network error while loading account settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const qrSvg = useMemo(() => {
    if (!twoFaSetup?.otpauthUri) return null;
    try {
      return generateQrSvgPath(twoFaSetup.otpauthUri);
    } catch {
      return null;
    }
  }, [twoFaSetup?.otpauthUri]);

  const emailChanged = profile ? email.trim().toLowerCase() !== profile.email : false;

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    setProfileBusy(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          currentPassword: emailChanged ? emailPassword : undefined,
          bio: bio.trim() || null,
          country: country.trim() || null,
          avatarColor,
          avatarUrl,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setProfileMsg({ tone: "err", text: data?.error?.message ?? "Could not save profile." });
        return;
      }
      setProfile(data.profile);
      setEmailPassword("");
      setProfileMsg({ tone: "ok", text: "Profile updated successfully." });
      router.refresh();
    } catch {
      setProfileMsg({ tone: "err", text: "Network error while saving profile." });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileMsg(null);
    try {
      const compressed = await compressImageFile(file, 256, 0.84);
      setAvatarUrl(compressed);
    } catch (err) {
      setProfileMsg({
        tone: "err",
        text: err instanceof Error ? err.message : "Could not process avatar image.",
      });
    }
  }

  async function handleRevokeSessions() {
    setSessionBusy(true);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/account/sessions/revoke", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setProfileMsg({ tone: "err", text: data?.error?.message ?? "Could not revoke sessions." });
        return;
      }
      setProfileMsg({
        tone: "ok",
        text:
          data.revokedCount > 0
            ? `Signed out ${data.revokedCount} other session(s).`
            : "No other active sessions were found.",
      });
      await load();
    } finally {
      setSessionBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPassMsg(null);
    if (newPass.length < 8) {
      setPassMsg({ tone: "err", text: "New password must be at least 8 characters." });
      return;
    }
    if (newPass !== confirmPass) {
      setPassMsg({ tone: "err", text: "New passwords do not match." });
      return;
    }
    setPassBusy(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPassMsg({ tone: "err", text: data?.error?.message ?? "Could not update password." });
        return;
      }
      setCurPass("");
      setNewPass("");
      setConfirmPass("");
      setPassMsg({
        tone: "ok",
        text: "Password updated! Other logged-in devices have been signed out for safety.",
      });
      await load();
    } catch {
      setPassMsg({ tone: "err", text: "Network error while updating password." });
    } finally {
      setPassBusy(false);
    }
  }

  async function handleStartTwoFa() {
    setTwoFaMsg(null);
    setFreshBackupCodes(null);
    setTwoFaBusy(true);
    try {
      const res = await fetch("/api/account/2fa/setup", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTwoFaMsg({ tone: "err", text: data?.error?.message ?? "Could not start 2FA setup." });
        return;
      }
      setTwoFaSetup(data);
      setTwoFaVerifyCode("");
    } catch {
      setTwoFaMsg({ tone: "err", text: "Network error while starting 2FA setup." });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleConfirmTwoFa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaMsg(null);
    setTwoFaBusy(true);
    try {
      const res = await fetch("/api/account/2fa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: twoFaVerifyCode.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTwoFaMsg({ tone: "err", text: data?.error?.message ?? "Invalid 2FA code." });
        return;
      }
      setTwoFaSetup(null);
      setTwoFaVerifyCode("");
      setFreshBackupCodes(data.backupCodes ?? []);
      setTwoFaMsg({
        tone: "ok",
        text: "Two-factor authentication is now enabled! Save your backup recovery codes below.",
      });
      await load();
      router.refresh();
    } catch {
      setTwoFaMsg({ tone: "err", text: "Network error while verifying 2FA." });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleManageTwoFa(e: React.FormEvent) {
    e.preventDefault();
    if (manageMode === "none") return;
    setTwoFaMsg(null);
    setTwoFaBusy(true);
    try {
      const endpoint =
        manageMode === "disable" ? "/api/account/2fa/disable" : "/api/account/2fa/backup-codes";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          password: managePassword,
          code: manageCode.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTwoFaMsg({ tone: "err", text: data?.error?.message ?? "Verification failed." });
        return;
      }
      setManagePassword("");
      setManageCode("");
      setManageMode("none");
      if (data.backupCodes) {
        setFreshBackupCodes(data.backupCodes);
        setTwoFaMsg({
          tone: "ok",
          text: "Generated 8 new backup recovery codes. Previous codes are now invalidated.",
        });
      } else {
        setFreshBackupCodes(null);
        setTwoFaMsg({ tone: "ok", text: "Two-factor authentication has been disabled." });
      }
      await load();
      router.refresh();
    } catch {
      setTwoFaMsg({ tone: "err", text: "Network error while updating 2FA settings." });
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleKycFile(
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (v: string | null) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setKycMsg(null);
    try {
      const compressed = await compressImageFile(file, 1280, 0.84);
      setter(compressed);
    } catch (err) {
      setKycMsg({
        tone: "err",
        text: err instanceof Error ? err.message : "Could not process uploaded photo.",
      });
    }
  }

  async function handleSubmitKyc(e: React.FormEvent) {
    e.preventDefault();
    setKycMsg(null);
    if (!kycFront) {
      setKycMsg({ tone: "err", text: "Please upload a clear photo of the front of your ID." });
      return;
    }
    setKycBusy(true);
    try {
      const res = await fetch("/api/account/kyc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullLegalName: kycName.trim(),
          dateOfBirth: kycDob,
          country: kycCountry.trim(),
          documentType: kycDocType,
          documentNumber: kycDocNum.trim(),
          documentFrontData: kycFront,
          documentBackData: kycBack,
          selfieData: kycSelfie,
          userNote: kycNote.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setKycMsg({ tone: "err", text: data?.error?.message ?? "Could not submit verification." });
        return;
      }
      setKycDocNum("");
      setKycFront(null);
      setKycBack(null);
      setKycSelfie(null);
      setKycNote("");
      setKycMsg({
        tone: "ok",
        text: "Identity verification submitted! An Escrow Arena admin will review your documents shortly.",
      });
      await load();
      router.refresh();
    } catch {
      setKycMsg({ tone: "err", text: "Network error while submitting verification." });
    } finally {
      setKycBusy(false);
    }
  }

  function downloadBackupCodes(codes: string[]) {
    const content = [
      "Escrow Arena — 2FA Backup Recovery Codes",
      `Account: ${profile?.email ?? ""}`,
      `Generated: ${new Date().toISOString()}`,
      "",
      "Each code can be used ONCE if you lose access to your authenticator app:",
      "",
      ...codes,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "escrow-arena-2fa-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="glass-panel flex items-center justify-center gap-3 rounded-3xl px-6 py-16 text-zinc-300">
        <SpinnerIcon className="h-5 w-5 animate-spin text-emerald-400" />
        <span className="font-mono text-xs uppercase tracking-[0.14em]">Loading account &amp; security…</span>
      </div>
    );
  }

  if (loadError || !profile) {
    return (
      <div className="glass-panel rounded-3xl border-rose-500/35 px-6 py-8 text-center">
        <p className="font-display text-lg font-bold text-rose-200">Unable to load account</p>
        <p className="mt-1 text-sm text-zinc-400">{loadError}</p>
      </div>
    );
  }

  const theme = AVATAR_THEMES[avatarColor] ?? AVATAR_THEMES.emerald;
  const initials = (displayName || profile.displayName).slice(0, 2).toUpperCase();
  const latestKyc = profile.kycSubmissions[0] ?? null;

  return (
    <div className="space-y-7">
      {/* Top Profile Banner */}
      <section className="glass-panel overflow-hidden rounded-[26px] p-6">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div
              className={`relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-gradient-to-br ${theme.bg} ${theme.ring}`}
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={profile.displayName} className="h-full w-full object-cover" />
              ) : (
                <span className={`font-display text-xl font-bold ${theme.text}`}>{initials}</span>
              )}
            </div>
            <div>
              <p className="hud-label text-emerald-300/80">Account &amp; Security Center</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
                  {profile.displayName}
                </h1>
                {profile.kycStatus === "VERIFIED" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-200">
                    <ShieldCheckIcon className="h-3 w-3" />
                    Verified
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 font-mono text-xs text-zinc-400">
                {profile.email} · Joined {formatDate(profile.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                profile.twoFactorEnabled
                  ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                  : "border-amber-400/40 bg-amber-400/10 text-amber-200"
              }`}
            >
              <ShieldLockIcon className="h-3.5 w-3.5" />
              {profile.twoFactorEnabled ? "2FA Protected" : "2FA Not Enabled"}
            </span>
            <KycBadge status={profile.kycStatus} />
          </div>
        </div>
      </section>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "profile", label: "Edit Profile", icon: UserIcon },
              {
                id: "security",
                label: profile.twoFactorEnabled ? "Security & 2FA ✓" : "Security & 2FA",
                icon: ShieldLockIcon,
              },
              {
                id: "verify",
                label:
                  profile.kycStatus === "VERIFIED"
                    ? "Verify Identity ✓"
                    : profile.kycStatus === "PENDING"
                      ? "Verify Identity (Pending)"
                      : "Verify Identity",
                icon: ShieldCheckIcon,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.13em] transition ${
                  tab === item.id
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                    : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300 hover:bg-white/[0.08]"
          >
            Back to Wallet
          </Link>
          <Link
            href="/faq"
            className="inline-flex h-10 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300 hover:bg-white/[0.08]"
          >
            Help &amp; FAQ
          </Link>
        </div>
      </div>

      {/* TAB 1: EDIT PROFILE */}
      {tab === "profile" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleSaveProfile} className="glass-panel rounded-[24px] p-6 lg:col-span-2">
            <h2 className="font-display text-lg font-bold text-white">Public Profile &amp; Account Info</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Update how you appear at live escrow tables, chat, and referral leaderboards.
            </p>

            <div className="mt-6 space-y-5">
              {/* Avatar picker */}
              <div className="glass-inset rounded-2xl p-4">
                <span className="hud-label block">Avatar &amp; Accent Color</span>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <div
                    className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-gradient-to-br ${theme.bg} ${theme.ring}`}
                  >
                    {avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={avatarUrl} alt="Avatar preview" className="h-full w-full object-cover" />
                    ) : (
                      <span className={`font-display text-lg font-bold ${theme.text}`}>{initials}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:bg-white/[0.12]">
                      Upload Photo
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleAvatarUpload}
                        className="sr-only"
                      />
                    </label>
                    {avatarUrl ? (
                      <button
                        type="button"
                        onClick={() => setAvatarUrl(null)}
                        className="cursor-pointer rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-200 hover:bg-rose-500/20"
                      >
                        Remove Photo
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries(AVATAR_THEMES).map(([key, cfg]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAvatarColor(key)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition ${
                        avatarColor === key
                          ? `${cfg.ring} bg-white/[0.08] ${cfg.text}`
                          : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {cfg.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="hud-label mb-1.5 block">Display Name</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="arena-input"
                  />
                </label>

                <label className="block">
                  <span className="hud-label mb-1.5 block">Country / Region (Optional)</span>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="e.g. United States"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="arena-input"
                  />
                </label>
              </div>

              <label className="block">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="hud-label">Player Bio (Optional)</span>
                  <span className="font-mono text-[10px] text-zinc-500">{bio.length}/240</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={240}
                  placeholder="Tell other players your favorite games or duel style…"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="arena-input resize-none"
                />
              </label>

              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-black/25 p-4">
                <label className="block">
                  <span className="hud-label mb-1.5 block">Account Email</span>
                  <input
                    type="email"
                    required
                    maxLength={120}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="arena-input"
                  />
                </label>
                {emailChanged ? (
                  <label className="block">
                    <span className="hud-label mb-1.5 block text-amber-300">
                      Current Password (Required to change email)
                    </span>
                    <input
                      type="password"
                      required
                      placeholder="Confirm your current password"
                      value={emailPassword}
                      onChange={(e) => setEmailPassword(e.target.value)}
                      className="arena-input"
                    />
                  </label>
                ) : null}
              </div>

              {profileMsg ? (
                <p
                  role={profileMsg.tone === "err" ? "alert" : "status"}
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    profileMsg.tone === "ok"
                      ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {profileMsg.text}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={profileBusy}
                className="btn-shine inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-sm font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500 disabled:opacity-50"
              >
                {profileBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />}
                {profileBusy ? "Saving changes…" : "Save profile changes"}
              </button>
            </div>
          </form>

          {/* Right column: Security checklist & active sessions */}
          <div className="space-y-5">
            <div className="glass-panel-soft rounded-[24px] p-5">
              <p className="hud-label text-emerald-300/80">Account Protection</p>
              <h3 className="mt-1 font-display text-base font-bold text-white">Security Checklist</h3>
              <ul className="mt-4 space-y-3 text-xs">
                <li className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                  <div>
                    <p className="font-semibold text-zinc-100">Two-Factor Auth (2FA)</p>
                    <p className="mt-0.5 text-zinc-400">
                      {profile.twoFactorEnabled
                        ? `${profile.remainingBackupCodes} backup code(s) remaining`
                        : "Protect your wallet from unauthorized logins"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("security")}
                    className="shrink-0 cursor-pointer rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-emerald-200 hover:bg-emerald-500/20"
                  >
                    {profile.twoFactorEnabled ? "Manage" : "Enable"}
                  </button>
                </li>
                <li className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                  <div>
                    <p className="font-semibold text-zinc-100">Identity Verification</p>
                    <p className="mt-0.5 text-zinc-400">
                      {profile.kycStatus === "VERIFIED"
                        ? "Verified badge active on your profile"
                        : profile.kycStatus === "PENDING"
                          ? "Under admin review"
                          : "Verify ID for a Verified badge & faster recovery"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("verify")}
                    className="shrink-0 cursor-pointer rounded-lg border border-amber-400/35 bg-amber-400/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-amber-200 hover:bg-amber-400/20"
                  >
                    {profile.kycStatus === "VERIFIED" ? "View" : "Verify"}
                  </button>
                </li>
              </ul>
            </div>

            <div className="glass-panel-soft rounded-[24px] p-5">
              <p className="hud-label">Active Sessions</p>
              <p className="mt-2 font-display text-2xl font-bold text-white">
                {profile.activeSessionCount}{" "}
                <span className="text-sm font-normal text-zinc-400">
                  active device{profile.activeSessionCount === 1 ? "" : "s"}
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                If you signed in on a shared device, sign out all other sessions immediately.
              </p>
              <button
                type="button"
                disabled={sessionBusy}
                onClick={() => void handleRevokeSessions()}
                className="mt-4 inline-flex h-9 w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-50"
              >
                {sessionBusy ? "Signing out…" : "Sign out all other devices"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: SECURITY & 2FA */}
      {tab === "security" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* 2FA Card */}
          <section className="glass-panel rounded-[24px] p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="hud-label text-emerald-300/80">Authenticator App (TOTP)</p>
                <h2 className="mt-1 font-display text-lg font-bold text-white">
                  Two-Factor Authentication
                </h2>
              </div>
              <span
                className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                  profile.twoFactorEnabled
                    ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                    : "border-zinc-500/40 bg-white/[0.04] text-zinc-400"
                }`}
              >
                {profile.twoFactorEnabled ? "Enabled" : "Off"}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Lock your account with a time-based 6-digit code from Google Authenticator, Authy, 1Password, or Apple Passwords—plus 8 single-use backup recovery codes so you never get locked out.
            </p>

            {twoFaMsg ? (
              <p
                role={twoFaMsg.tone === "err" ? "alert" : "status"}
                className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
                  twoFaMsg.tone === "ok"
                    ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                }`}
              >
                {twoFaMsg.text}
              </p>
            ) : null}

            {/* Fresh Backup Codes display */}
            {freshBackupCodes && freshBackupCodes.length > 0 ? (
              <div className="mt-5 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
                <p className="hud-label text-amber-200">Save Your Backup Recovery Codes</p>
                <p className="mt-1 text-xs text-amber-100/90">
                  These 8 codes are shown <strong>only once</strong>. Store them offline—each code unlocks your account once if you lose your phone.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {freshBackupCodes.map((code) => (
                    <div
                      key={code}
                      className="mono-tabular rounded-lg border border-amber-300/25 bg-black/50 px-3 py-1.5 text-center text-xs font-bold tracking-[0.14em] text-amber-100"
                    >
                      {code}
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(freshBackupCodes.join("\n")).catch(() => undefined);
                      setCopiedCodes(true);
                      window.setTimeout(() => setCopiedCodes(false), 1800);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300/40 bg-amber-400/15 px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-100 hover:bg-amber-400/25"
                  >
                    {copiedCodes ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
                    {copiedCodes ? "Copied!" : "Copy All"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBackupCodes(freshBackupCodes)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-100 hover:bg-white/[0.12]"
                  >
                    Download .txt
                  </button>
                </div>
              </div>
            ) : null}

            {/* Case A: 2FA is OFF and not yet started */}
            {!profile.twoFactorEnabled && !twoFaSetup ? (
              <div className="mt-5">
                <button
                  type="button"
                  disabled={twoFaBusy}
                  onClick={() => void handleStartTwoFa()}
                  className="btn-shine inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500 disabled:opacity-50"
                >
                  {twoFaBusy ? (
                    <SpinnerIcon className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldLockIcon className="h-4 w-4" />
                  )}
                  Set up 2FA Authenticator
                </button>
              </div>
            ) : null}

            {/* Case B: 2FA enrollment in progress */}
            {!profile.twoFactorEnabled && twoFaSetup ? (
              <div className="mt-5 space-y-4">
                <div className="glass-inset flex flex-col items-center rounded-2xl p-5 text-center">
                  <p className="hud-label mb-3 text-emerald-300/90">
                    1. Scan QR Code with your Authenticator App
                  </p>
                  {qrSvg ? (
                    <div className="rounded-2xl bg-white p-3 shadow-lg">
                      <svg
                        viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
                        className="h-44 w-44"
                        role="img"
                        aria-label="2FA QR Code"
                      >
                        <rect width="100%" height="100%" fill="#ffffff" />
                        <path d={qrSvg.path} fill="#09090b" />
                      </svg>
                    </div>
                  ) : null}

                  <p className="mt-4 text-[11px] text-zinc-400">Or enter this setup key manually:</p>
                  <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2">
                    <code className="mono-tabular text-xs font-semibold text-emerald-200">
                      {twoFaSetup.formattedSecret}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(twoFaSetup.secret).catch(() => undefined);
                        setCopiedSecret(true);
                        window.setTimeout(() => setCopiedSecret(false), 1600);
                      }}
                      className="cursor-pointer rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                      title="Copy setup key"
                    >
                      {copiedSecret ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <form onSubmit={handleConfirmTwoFa} className="space-y-3">
                  <label className="block">
                    <span className="hud-label mb-1.5 block">
                      2. Enter 6-Digit Code to Confirm
                    </span>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      value={twoFaVerifyCode}
                      onChange={(e) => setTwoFaVerifyCode(e.target.value)}
                      className="arena-input mono-tabular text-center text-lg tracking-[0.25em]"
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={twoFaBusy}
                      className="btn-shine inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                    >
                      {twoFaBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <CheckIcon className="h-4 w-4" />}
                      Verify &amp; Activate 2FA
                    </button>
                    <button
                      type="button"
                      onClick={() => setTwoFaSetup(null)}
                      className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400 hover:text-zinc-200"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            ) : null}

            {/* Case C: 2FA is ACTIVE */}
            {profile.twoFactorEnabled ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                  <p className="font-semibold text-white">Your account is protected with 2FA</p>
                  <p className="mt-1 text-emerald-100/85">
                    Enabled on {formatDate(profile.twoFactorEnabledAt)} ·{" "}
                    <strong>{profile.remainingBackupCodes}</strong> unused backup recovery code(s) remaining.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode(manageMode === "regen" ? "none" : "regen");
                      setManagePassword("");
                      setManageCode("");
                    }}
                    className="cursor-pointer rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 hover:bg-white/[0.1]"
                  >
                    Regenerate Backup Codes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManageMode(manageMode === "disable" ? "none" : "disable");
                      setManagePassword("");
                      setManageCode("");
                    }}
                    className="cursor-pointer rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-200 hover:bg-rose-500/20"
                  >
                    Disable 2FA
                  </button>
                </div>

                {manageMode !== "none" ? (
                  <form
                    onSubmit={handleManageTwoFa}
                    className="space-y-3 rounded-2xl border border-white/10 bg-black/35 p-4"
                  >
                    <p className="hud-label text-amber-200">
                      {manageMode === "disable"
                        ? "Confirm to Disable 2FA"
                        : "Confirm to Generate New Backup Codes"}
                    </p>
                    <label className="block">
                      <span className="hud-label mb-1 block">Current Password</span>
                      <input
                        type="password"
                        required
                        value={managePassword}
                        onChange={(e) => setManagePassword(e.target.value)}
                        className="arena-input"
                      />
                    </label>
                    <label className="block">
                      <span className="hud-label mb-1 block">
                        {manageMode === "disable"
                          ? "Authenticator or Backup Code"
                          : "6-Digit Authenticator Code"}
                      </span>
                      <input
                        type="text"
                        required
                        placeholder={manageMode === "disable" ? "123456 or XXXX-XXXX" : "123456"}
                        value={manageCode}
                        onChange={(e) => setManageCode(e.target.value)}
                        className="arena-input mono-tabular"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={twoFaBusy}
                        className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-xl px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] disabled:opacity-50 ${
                          manageMode === "disable"
                            ? "border border-rose-400/50 bg-rose-500/25 text-rose-100 hover:bg-rose-500/35"
                            : "border border-emerald-400/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30"
                        }`}
                      >
                        {twoFaBusy
                          ? "Working…"
                          : manageMode === "disable"
                            ? "Confirm Disable 2FA"
                            : "Generate New Codes"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setManageMode("none")}
                        className="cursor-pointer rounded-xl border border-white/10 px-3 font-mono text-[10px] uppercase text-zinc-400 hover:text-zinc-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* Change Password Card */}
          <section className="glass-panel rounded-[24px] p-6">
            <p className="hud-label text-amber-300/90">Password Management</p>
            <h2 className="mt-1 font-display text-lg font-bold text-white">Change Password</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Use a strong, unique password of at least 8 characters. Updating your password signs out all other devices.
            </p>

            <form onSubmit={handleChangePassword} className="mt-5 space-y-4">
              <label className="block">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="hud-label">Current Password</span>
                  <Link
                    href="/forgot-password"
                    className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-300/90 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={curPass}
                  onChange={(e) => setCurPass(e.target.value)}
                  className="arena-input"
                />
              </label>

              <label className="block">
                <span className="hud-label mb-1.5 block">New Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className="arena-input"
                />
              </label>

              <label className="block">
                <span className="hud-label mb-1.5 block">Confirm New Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  className="arena-input"
                />
              </label>

              {passMsg ? (
                <p
                  role={passMsg.tone === "err" ? "alert" : "status"}
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    passMsg.tone === "ok"
                      ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {passMsg.text}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={passBusy}
                className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-5 font-display text-sm font-bold text-white transition hover:bg-white/[0.14] disabled:opacity-50"
              >
                {passBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <LockIcon className="h-4 w-4" />}
                {passBusy ? "Updating password…" : "Update Password"}
              </button>
            </form>
          </section>
        </div>
      ) : null}

      {/* TAB 3: VERIFY IDENTITY (KYC) */}
      {tab === "verify" ? (
        <div className="space-y-6">
          {/* Status Overview */}
          <section className="glass-panel rounded-[24px] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="hud-label text-emerald-300/80">Identity Verification (KYC)</p>
                <h2 className="mt-1 font-display text-xl font-bold text-white">
                  {profile.kycStatus === "VERIFIED"
                    ? "Your identity is verified"
                    : profile.kycStatus === "PENDING"
                      ? "Your verification is under admin review"
                      : profile.kycStatus === "REJECTED"
                        ? "Previous submission needs an update"
                        : "Verify your identity for a Verified badge"}
                </h2>
                <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-zinc-400">
                  Identity verification adds a <strong className="text-emerald-200">Verified</strong> shield badge to your profile, helps protect your account against unauthorized recovery attempts, and speeds up support &amp; high-value payouts. Withdrawals remain available even while optional.
                </p>
              </div>
              <KycBadge status={profile.kycStatus} />
            </div>

            {profile.kycStatus === "VERIFIED" ? (
              <div className="mt-5 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                Verified on <strong>{formatDate(profile.kycVerifiedAt)}</strong>. Thank you for helping keep Escrow Arena safe and trusted!
              </div>
            ) : null}

            {profile.kycStatus === "PENDING" ? (
              <div className="mt-5 rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4 text-xs text-amber-100">
                We received your documents on <strong>{formatDate(latestKyc?.createdAt)}</strong>. An administrator will review them in the Admin Console and update your status here.
              </div>
            ) : null}

            {profile.kycStatus === "REJECTED" && latestKyc?.adminNote ? (
              <div className="mt-5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-100">
                <p className="font-semibold text-rose-200">Reviewer feedback:</p>
                <p className="mt-1">{latestKyc.adminNote}</p>
                <p className="mt-1.5 text-rose-200/80">
                  You can submit a fresh verification below with clearer photos or updated details.
                </p>
              </div>
            ) : null}
          </section>

          {/* Submission Form (when UNVERIFIED or REJECTED) */}
          {profile.kycStatus === "UNVERIFIED" || profile.kycStatus === "REJECTED" ? (
            <form onSubmit={handleSubmitKyc} className="glass-panel rounded-[24px] p-6">
              <h3 className="font-display text-base font-bold text-white">Submit Government-Issued ID</h3>
              <p className="mt-1 text-xs text-zinc-400">
                For your privacy, we only retain the last 4 characters of your document number. Must be 18+ years old.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="hud-label mb-1.5 block">Full Legal Name</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    placeholder="Matches your government ID"
                    value={kycName}
                    onChange={(e) => setKycName(e.target.value)}
                    className="arena-input"
                  />
                </label>

                <label className="block">
                  <span className="hud-label mb-1.5 block">Date of Birth (18+)</span>
                  <input
                    type="date"
                    required
                    value={kycDob}
                    onChange={(e) => setKycDob(e.target.value)}
                    className="arena-input"
                  />
                </label>

                <label className="block">
                  <span className="hud-label mb-1.5 block">Country of Issue</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder="e.g. United States"
                    value={kycCountry}
                    onChange={(e) => setKycCountry(e.target.value)}
                    className="arena-input"
                  />
                </label>

                <label className="block">
                  <span className="hud-label mb-1.5 block">Document Type</span>
                  <select
                    value={kycDocType}
                    onChange={(e) => setKycDocType(e.target.value as KycDocumentType)}
                    className="arena-input arena-select"
                  >
                    <option value="DRIVERS_LICENSE">Driver&apos;s License</option>
                    <option value="PASSPORT">Passport</option>
                    <option value="NATIONAL_ID">National / State ID Card</option>
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="hud-label mb-1.5 block">
                    Document Number (only last 4 digits are saved)
                  </span>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={40}
                    placeholder="Enter your ID or passport number"
                    value={kycDocNum}
                    onChange={(e) => setKycDocNum(e.target.value)}
                    className="arena-input mono-tabular"
                  />
                </label>
              </div>

              {/* Photo Uploads */}
              <div className="mt-5 grid gap-4 md:grid-cols-3">
                {[
                  {
                    label: "Front of ID (Required)",
                    value: kycFront,
                    setter: setKycFront,
                    hint: "Clear, glare-free photo",
                  },
                  {
                    label: "Back of ID (Optional)",
                    value: kycBack,
                    setter: setKycBack,
                    hint: "Recommended for licenses",
                  },
                  {
                    label: "Selfie with ID (Optional)",
                    value: kycSelfie,
                    setter: setKycSelfie,
                    hint: "Speeds up manual review",
                  },
                ].map((slot) => (
                  <div key={slot.label} className="glass-inset flex flex-col justify-between rounded-2xl p-4">
                    <div>
                      <span className="hud-label block">{slot.label}</span>
                      <p className="mt-1 text-[11px] text-zinc-500">{slot.hint}</p>
                    </div>
                    {slot.value ? (
                      <div className="mt-3 space-y-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={slot.value}
                          alt={slot.label}
                          className="h-32 w-full rounded-xl border border-white/10 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => slot.setter(null)}
                          className="w-full cursor-pointer rounded-lg border border-rose-500/35 bg-rose-500/10 py-1 font-mono text-[10px] uppercase text-rose-200 hover:bg-rose-500/20"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <label className="mt-3 flex h-28 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 text-center transition hover:border-emerald-400/45 hover:bg-emerald-500/[0.05]">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-300">
                          Choose Image
                        </span>
                        <span className="mt-1 text-[10px] text-zinc-500">PNG, JPG, or WebP</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void handleKycFile(e, slot.setter)}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>

              <label className="mt-4 block">
                <span className="hud-label mb-1.5 block">Additional Note (Optional)</span>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="Anything helpful for our verification reviewer"
                  value={kycNote}
                  onChange={(e) => setKycNote(e.target.value)}
                  className="arena-input"
                />
              </label>

              {kycMsg ? (
                <p
                  role={kycMsg.tone === "err" ? "alert" : "status"}
                  className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
                    kycMsg.tone === "ok"
                      ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {kycMsg.text}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={kycBusy}
                className="btn-shine mt-5 inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-sm font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500 disabled:opacity-50"
              >
                {kycBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <ShieldCheckIcon className="h-4 w-4" />}
                {kycBusy ? "Submitting for review…" : "Submit Identity Verification"}
              </button>
            </form>
          ) : null}

          {/* Submission History */}
          {profile.kycSubmissions.length > 0 ? (
            <section className="glass-panel overflow-hidden rounded-[24px]">
              <div className="border-b border-white/[0.06] px-5 py-3.5">
                <h3 className="font-display text-sm font-bold text-white">Verification History</h3>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {profile.kycSubmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-zinc-100">
                        {DOC_TYPE_LABELS[sub.documentType]} ·{" "}
                        <span className="mono-tabular text-zinc-400">••••{sub.documentNumberLast4}</span>
                      </p>
                      <p className="mt-0.5 text-zinc-400">
                        {sub.fullLegalName} ({sub.country}) · Submitted {formatDate(sub.createdAt)}
                      </p>
                      {sub.adminNote ? (
                        <p className="mt-1 text-amber-200/90">Reviewer note: {sub.adminNote}</p>
                      ) : null}
                    </div>
                    <KycBadge status={sub.status} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
