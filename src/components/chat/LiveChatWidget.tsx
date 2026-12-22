"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { io, type Socket } from "socket.io-client";
import {
  ChatBubbleIcon,
  CloseIcon,
  SendIcon,
  ShieldCheckIcon,
  SpinnerIcon,
  TrashIcon,
} from "@/components/arena/icons";
import { playSfx } from "@/lib/arena/audio";
import type { ApiChatMessage, ApiUser } from "@/lib/client-types";
import { readStoredUserId } from "@/lib/identity";

type RealtimeMode = "connecting" | "live" | "polling";

type RoomState = {
  messages: ApiChatMessage[];
  loaded: boolean;
  hasMore: boolean;
  loadingMore: boolean;
};

const EMPTY_ROOM: RoomState = {
  messages: [],
  loaded: false,
  hasMore: false,
  loadingMore: false,
};

const MAX_LENGTH = 400;
const MAX_LOCAL_MESSAGES = 200;
const TABLE_PATH_RE = /^\/tables\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const HIDDEN_PATHS = new Set(["/login", "/register"]);

function compareBigIntId(a: string, b: string): number {
  const ai = BigInt(a);
  const bi = BigInt(b);
  return ai < bi ? -1 : ai > bi ? 1 : 0;
}

function mergeMessages(existing: ApiChatMessage[], incoming: ApiChatMessage[]): ApiChatMessage[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<string, ApiChatMessage>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const merged = [...byId.values()].sort((a, b) => compareBigIntId(a.id, b.id));
  return merged.length > MAX_LOCAL_MESSAGES ? merged.slice(merged.length - MAX_LOCAL_MESSAGES) : merged;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "";
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase() || "??";
}

export default function LiveChatWidget() {
  const pathname = usePathname() ?? "/";
  const hidden = HIDDEN_PATHS.has(pathname);

  const tableIdMatch = TABLE_PATH_RE.exec(pathname);
  const activeTableId = tableIdMatch ? tableIdMatch[1].toLowerCase() : null;
  const tableRoomKey = activeTableId ? `table:${activeTableId}` : null;

  const [open, setOpen] = useState(false);
  const [activeRoom, setActiveRoom] = useState<string>("global");
  const [realtime, setRealtime] = useState<RealtimeMode>("connecting");
  const [rooms, setRooms] = useState<Record<string, RoomState>>({ global: EMPTY_ROOM });
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});

  // Identity (real production session cookie, with dev fallback when enabled)
  const [authLoaded, setAuthLoaded] = useState(false);
  const [sessionUser, setSessionUser] = useState<ApiUser | null>(null);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);
  const [devUser, setDevUser] = useState<ApiUser | null>(null);

  // Composer state
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isNearBottomRef = useRef(true);
  const openRef = useRef(open);
  openRef.current = open;
  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;
  const tableRoomKeyRef = useRef<string | null>(tableRoomKey);
  tableRoomKeyRef.current = tableRoomKey;
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;

  const currentUser = sessionUser ?? (devAuthEnabled ? devUser : null);
  const currentUserIdRef = useRef<string | null>(null);
  currentUserIdRef.current = currentUser?.id ?? null;

  // Keep activeRoom synced with table navigation.
  useEffect(() => {
    if (!tableRoomKey) {
      setActiveRoom((prev) => (prev.startsWith("table:") ? "global" : prev));
      return;
    }
    setActiveRoom((prev) => {
      if (prev.startsWith("table:") && prev !== tableRoomKey) return tableRoomKey;
      if (!openRef.current) return tableRoomKey;
      return prev;
    });
  }, [tableRoomKey]);

  // Fetch current user identity whenever the route changes (catches login/logout).
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: ApiUser | null; devAuthEnabled?: boolean } | null) => {
        if (!active) return;
        const me = data?.user ?? null;
        const devAllowed = Boolean(data?.devAuthEnabled);
        setSessionUser(me);
        setDevAuthEnabled(devAllowed);
        setAuthLoaded(true);

        if (!me && devAllowed) {
          const stored = readStoredUserId();
          fetch("/api/dev/users", { cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((uData: { users?: ApiUser[] } | null) => {
              if (!active) return;
              const list = uData?.users ?? [];
              const picked =
                (stored ? list.find((u) => u.id === stored) : null) ?? list[0] ?? null;
              setDevUser(picked);
            })
            .catch(() => undefined);
        } else {
          setDevUser(null);
        }
      })
      .catch(() => {
        if (active) setAuthLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  const fetchRoomHistory = useCallback(async (roomKey: string, mode: "initial" | "after" = "initial") => {
    try {
      const current = roomsRef.current[roomKey];
      const lastId =
        mode === "after" && current && current.messages.length > 0
          ? current.messages[current.messages.length - 1].id
          : null;
      const params = new URLSearchParams({ room: roomKey, limit: "50" });
      if (lastId) params.set("afterId", lastId);

      const res = await fetch(`/api/chat/messages?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        roomKey: string;
        messages: ApiChatMessage[];
        hasMore: boolean;
      };

      setRooms((prev) => {
        const existing = prev[roomKey] ?? EMPTY_ROOM;
        const nextMessages = lastId
          ? mergeMessages(existing.messages, data.messages)
          : mergeMessages([], data.messages);
        return {
          ...prev,
          [roomKey]: {
            messages: nextMessages,
            loaded: true,
            hasMore: lastId ? existing.hasMore : data.hasMore,
            loadingMore: false,
          },
        };
      });

      if (lastId && data.messages.length > 0) {
        const externalCount = data.messages.filter(
          (m) => m.user.id !== currentUserIdRef.current,
        ).length;
        if (externalCount > 0 && (!openRef.current || activeRoomRef.current !== roomKey)) {
          setUnread((prev) => ({
            ...prev,
            [roomKey]: (prev[roomKey] ?? 0) + externalCount,
          }));
        }
      }
    } catch {
      /* ignore transient fetch errors */
    }
  }, []);

  const loadOlder = useCallback(async (roomKey: string) => {
    const current = roomsRef.current[roomKey];
    if (!current || !current.hasMore || current.loadingMore || current.messages.length === 0) return;

    const oldestId = current.messages[0].id;
    const container = listRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;

    setRooms((prev) => ({
      ...prev,
      [roomKey]: { ...(prev[roomKey] ?? EMPTY_ROOM), loadingMore: true },
    }));

    try {
      const params = new URLSearchParams({ room: roomKey, limit: "40", beforeId: oldestId });
      const res = await fetch(`/api/chat/messages?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        setRooms((prev) => ({
          ...prev,
          [roomKey]: { ...(prev[roomKey] ?? EMPTY_ROOM), loadingMore: false },
        }));
        return;
      }
      const data = (await res.json()) as { messages: ApiChatMessage[]; hasMore: boolean };
      setRooms((prev) => {
        const existing = prev[roomKey] ?? EMPTY_ROOM;
        return {
          ...prev,
          [roomKey]: {
            messages: mergeMessages(data.messages, existing.messages),
            loaded: true,
            hasMore: data.hasMore,
            loadingMore: false,
          },
        };
      });
      requestAnimationFrame(() => {
        if (container) {
          const delta = container.scrollHeight - prevScrollHeight;
          container.scrollTop += delta;
        }
      });
    } catch {
      setRooms((prev) => ({
        ...prev,
        [roomKey]: { ...(prev[roomKey] ?? EMPTY_ROOM), loadingMore: false },
      }));
    }
  }, []);

  // Persistent Socket.IO connection for live chat across route changes.
  useEffect(() => {
    let cancelled = false;
    const socket = io({
      path: process.env.NEXT_PUBLIC_SOCKET_IO_PATH ?? "/socket.io",
      transports: ["websocket", "polling"],
      reconnectionDelayMax: 5_000,
    });
    socketRef.current = socket;

    const subscribeRoom = (roomKey: string) => {
      socket.emit(
        "chat:subscribe",
        { roomKey },
        (ack?: { ok?: boolean; roomKey?: string; onlineCount?: number }) => {
          if (cancelled || !ack?.ok || !ack.roomKey) return;
          if (typeof ack.onlineCount === "number") {
            const count = ack.onlineCount;
            setOnlineCounts((prev) => ({ ...prev, [ack.roomKey!]: count }));
          }
        },
      );
    };

    socket.on("connect", () => {
      if (cancelled) return;
      setRealtime("live");
      subscribeRoom("global");
      const currentTableRoom = tableRoomKeyRef.current;
      if (currentTableRoom) {
        subscribeRoom(currentTableRoom);
        void fetchRoomHistory(
          currentTableRoom,
          roomsRef.current[currentTableRoom]?.loaded ? "after" : "initial",
        );
      }
      void fetchRoomHistory("global", roomsRef.current.global?.loaded ? "after" : "initial");
    });

    socket.on("disconnect", () => {
      if (!cancelled) setRealtime("connecting");
    });

    socket.on("connect_error", () => {
      if (!cancelled) {
        setRealtime((current) => (current === "live" ? "connecting" : "polling"));
      }
    });

    socket.on("server:resync", () => {
      if (cancelled) return;
      void fetchRoomHistory("global", "initial");
      const currentTableRoom = tableRoomKeyRef.current;
      if (currentTableRoom) {
        void fetchRoomHistory(currentTableRoom, "initial");
      }
    });

    socket.on("chat:presence", (payload: { roomKey?: string; onlineCount?: number }) => {
      if (cancelled || !payload?.roomKey || typeof payload.onlineCount !== "number") return;
      setOnlineCounts((prev) => ({ ...prev, [payload.roomKey!]: payload.onlineCount! }));
    });

    socket.on("chat:message", (message: ApiChatMessage) => {
      if (cancelled || !message?.roomKey || !message?.id) return;
      setRealtime("live");
      let isNew = false;
      setRooms((prev) => {
        const existing = prev[message.roomKey] ?? EMPTY_ROOM;
        if (!existing.messages.some((m) => m.id === message.id)) {
          isNew = true;
        }
        return {
          ...prev,
          [message.roomKey]: {
            ...existing,
            loaded: true,
            messages: mergeMessages(existing.messages, [message]),
          },
        };
      });

      if (
        isNew &&
        message.user.id !== currentUserIdRef.current &&
        (!openRef.current || activeRoomRef.current !== message.roomKey)
      ) {
        setUnread((prev) => ({
          ...prev,
          [message.roomKey]: (prev[message.roomKey] ?? 0) + 1,
        }));
      }
      if (isNew && openRef.current && activeRoomRef.current === message.roomKey && !isNearBottomRef.current) {
        setShowJumpButton(true);
      }
    });

    socket.on("chat:deleted", (payload: { id?: string; roomKey?: string }) => {
      if (cancelled || !payload?.id || !payload?.roomKey) return;
      setRooms((prev) => {
        const existing = prev[payload.roomKey!];
        if (!existing) return prev;
        return {
          ...prev,
          [payload.roomKey!]: {
            ...existing,
            messages: existing.messages.filter((m) => m.id !== payload.id),
          },
        };
      });
    });

    return () => {
      cancelled = true;
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [fetchRoomHistory]);

  // Subscribe/unsubscribe when entering or leaving a live table page.
  useEffect(() => {
    if (!tableRoomKey) return;
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit(
        "chat:subscribe",
        { roomKey: tableRoomKey },
        (ack?: { ok?: boolean; roomKey?: string; onlineCount?: number }) => {
          if (ack?.ok && ack.roomKey && typeof ack.onlineCount === "number") {
            setOnlineCounts((prev) => ({ ...prev, [ack.roomKey!]: ack.onlineCount! }));
          }
        },
      );
    }
    void fetchRoomHistory(tableRoomKey, roomsRef.current[tableRoomKey]?.loaded ? "after" : "initial");

    return () => {
      if (socketRef.current?.connected) {
        socketRef.current.emit("chat:unsubscribe", { roomKey: tableRoomKey });
      }
    };
  }, [tableRoomKey, fetchRoomHistory]);

  // Initial fetch & polling fallback if Socket.IO isn't connected.
  useEffect(() => {
    if (!roomsRef.current[activeRoom]?.loaded) {
      void fetchRoomHistory(activeRoom, "initial");
    }
    const intervalMs = open ? 3_000 : 10_000;
    const timer = window.setInterval(() => {
      if (!socketRef.current?.connected) {
        void fetchRoomHistory(activeRoom, roomsRef.current[activeRoom]?.loaded ? "after" : "initial");
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [activeRoom, open, fetchRoomHistory]);

  // Clear unread counter for active room when opened or switched.
  useEffect(() => {
    if (!open) return;
    setUnread((prev) => {
      if (!prev[activeRoom]) return prev;
      return { ...prev, [activeRoom]: 0 };
    });
  }, [open, activeRoom]);

  // Auto-scroll when new messages arrive if near bottom, or on room switch/open.
  const activeState = rooms[activeRoom] ?? EMPTY_ROOM;
  const latestMessageId =
    activeState.messages.length > 0 ? activeState.messages[activeState.messages.length - 1].id : null;

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpButton(false);
    }
  }, [open, activeRoom, latestMessageId]);

  // Reset scroll to bottom when opening the drawer or switching channels.
  useEffect(() => {
    if (!open) return;
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [open, activeRoom]);

  // Escape key closes chat when open.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function handleListScroll() {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 64;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowJumpButton(false);
  }

  function jumpToLatest() {
    const el = listRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (sending || !currentUser) return;
    const body = draft.trim();
    if (!body) return;

    setSending(true);
    setSendError(null);
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (!sessionUser && devAuthEnabled && devUser?.id) {
        headers["x-user-id"] = devUser.id;
      }
      const res = await fetch("/api/chat/messages", {
        method: "POST",
        headers,
        body: JSON.stringify({ room: activeRoom, body }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSendError(data?.error?.message ?? `Could not send message (${res.status})`);
        return;
      }
      const created = data?.message as ApiChatMessage | undefined;
      if (created) {
        isNearBottomRef.current = true;
        setRooms((prev) => {
          const existing = prev[created.roomKey] ?? EMPTY_ROOM;
          return {
            ...prev,
            [created.roomKey]: {
              ...existing,
              loaded: true,
              messages: mergeMessages(existing.messages, [created]),
            },
          };
        });
      }
      setDraft("");
      playSfx("click");
      inputRef.current?.focus();
    } catch {
      setSendError("Network error while sending message.");
    } finally {
      setSending(false);
    }
  }

  async function handleDelete(message: ApiChatMessage) {
    if (deletingId || !currentUser) return;
    setDeletingId(message.id);
    setSendError(null);
    try {
      const headers: Record<string, string> = {};
      if (!sessionUser && devAuthEnabled && devUser?.id) {
        headers["x-user-id"] = devUser.id;
      }
      const res = await fetch(`/api/chat/messages/${message.id}`, {
        method: "DELETE",
        headers,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setSendError(data?.error?.message ?? "Could not delete message.");
        return;
      }
      setRooms((prev) => {
        const existing = prev[message.roomKey];
        if (!existing) return prev;
        return {
          ...prev,
          [message.roomKey]: {
            ...existing,
            messages: existing.messages.filter((m) => m.id !== message.id),
          },
        };
      });
    } catch {
      setSendError("Network error while deleting message.");
    } finally {
      setDeletingId(null);
    }
  }

  const totalUnread = useMemo(() => {
    let sum = unread.global ?? 0;
    if (tableRoomKey) sum += unread[tableRoomKey] ?? 0;
    return sum;
  }, [unread, tableRoomKey]);

  const activeOnline = onlineCounts[activeRoom] ?? null;
  const globalOnline = onlineCounts.global ?? null;

  if (hidden) return null;

  return (
    <>
      {/* Floating launcher pill when collapsed */}
      <AnimatePresence>
        {!open ? (
          <motion.button
            key="chat-launcher"
            type="button"
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.18 }}
            onClick={() => {
              if (tableRoomKey && (unread[tableRoomKey] ?? 0) > 0 && (unread.global ?? 0) === 0) {
                setActiveRoom(tableRoomKey);
              }
              setOpen(true);
            }}
            aria-label="Open Arena Live Chat"
            className="glass-panel fixed bottom-4 right-4 z-40 inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-2xl border border-emerald-400/35 px-4 text-zinc-100 shadow-[0_18px_45px_-16px_rgba(16,185,129,0.55)] transition hover:border-emerald-300/60 hover:bg-[#19191f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 sm:bottom-5 sm:right-5"
          >
            <span className="relative flex h-7 w-7 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
              <ChatBubbleIcon className="h-4 w-4" />
              <span
                className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-[#141417] ${
                  realtime === "live"
                    ? "bg-emerald-400"
                    : realtime === "polling"
                      ? "bg-amber-400"
                      : "bg-zinc-500"
                }`}
              />
            </span>
            <span className="font-display text-xs font-bold tracking-[0.04em] text-zinc-100">
              Live Chat
            </span>
            {globalOnline !== null && globalOnline > 0 ? (
              <span className="mono-tabular rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {globalOnline}
              </span>
            ) : null}
            {totalUnread > 0 ? (
              <span className="mono-tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 font-mono text-[10px] font-bold text-zinc-950 shadow-[0_0_16px_rgba(245,158,11,0.75)]">
                {totalUnread > 99 ? "99+" : totalUnread}
              </span>
            ) : null}
          </motion.button>
        ) : null}
      </AnimatePresence>

      {/* Expanded live chat panel */}
      <AnimatePresence>
        {open ? (
          <motion.section
            key="chat-drawer"
            role="dialog"
            aria-label="Arena Live Chat"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="glass-panel fixed bottom-3 right-3 z-50 flex h-[min(540px,calc(100dvh-5.5rem))] w-[calc(100vw-1.5rem)] max-w-[392px] flex-col overflow-hidden rounded-[24px] border border-white/12 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)] sm:bottom-5 sm:right-5"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-black/25 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/12 text-emerald-300">
                  <ChatBubbleIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate font-display text-sm font-bold text-white">
                      Arena Live Chat
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] ${
                        realtime === "live"
                          ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-300"
                          : realtime === "polling"
                            ? "border-amber-400/35 bg-amber-400/12 text-amber-300"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          realtime === "live"
                            ? "pulse-dot bg-emerald-400"
                            : realtime === "polling"
                              ? "bg-amber-400"
                              : "bg-zinc-500"
                        }`}
                      />
                      {realtime === "live" ? "Live" : realtime === "polling" ? "Sync" : "…"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">
                    {activeRoom === "global" ? "escrowarena.com · lobby" : "This live table"}
                    {activeOnline !== null && activeOnline > 0 ? ` · ${activeOnline} online` : ""}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimize live chat"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-zinc-100"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            {/* Channel switcher when inside a live table */}
            {tableRoomKey ? (
              <div className="flex items-center gap-1 border-b border-white/[0.06] bg-black/20 px-3 py-2">
                {(
                  [
                    { key: tableRoomKey, label: "Table Chat" },
                    { key: "global", label: "Global Lobby" },
                  ] as const
                ).map((tab) => {
                  const selected = activeRoom === tab.key;
                  const tabUnread = unread[tab.key] ?? 0;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveRoom(tab.key)}
                      className={`flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                        selected
                          ? "bg-emerald-500/18 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.38)]"
                          : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {!selected && tabUnread > 0 ? (
                        <span className="mono-tabular rounded-full bg-amber-400 px-1.5 py-px font-mono text-[9px] font-bold text-zinc-950">
                          {tabUnread > 9 ? "9+" : tabUnread}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Message list */}
            <div className="relative flex-1 overflow-hidden">
              <div
                ref={listRef}
                onScroll={handleListScroll}
                className="h-full space-y-2.5 overflow-y-auto px-3.5 py-3"
              >
                {activeState.hasMore ? (
                  <div className="flex justify-center pb-1">
                    <button
                      type="button"
                      disabled={activeState.loadingMore}
                      onClick={() => void loadOlder(activeRoom)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.08] disabled:opacity-50"
                    >
                      {activeState.loadingMore ? (
                        <SpinnerIcon className="h-3 w-3 animate-spin" />
                      ) : null}
                      {activeState.loadingMore ? "Loading…" : "Load earlier"}
                    </button>
                  </div>
                ) : null}

                {!activeState.loaded ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-zinc-500">
                    <SpinnerIcon className="h-5 w-5 animate-spin text-emerald-400" />
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                      Connecting to chat…
                    </span>
                  </div>
                ) : activeState.messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-4 py-10 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-300">
                      <ChatBubbleIcon className="h-5 w-5" />
                    </span>
                    <p className="mt-3 font-display text-sm font-semibold text-zinc-200">
                      {activeRoom === "global"
                        ? "Arena lobby chat is open"
                        : "Table chat is ready"}
                    </p>
                    <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-zinc-500">
                      {activeRoom === "global"
                        ? "Say hello, call out a 1v1 challenge, or share an open wager."
                        : "Chat live with your opponent and spectators at this table."}
                    </p>
                  </div>
                ) : (
                  activeState.messages.map((msg) => {
                    const isMine = currentUser?.id === msg.user.id;
                    const isAdmin = msg.user.role === "ADMIN";
                    const canDelete = Boolean(
                      currentUser && (currentUser.role === "ADMIN" || isMine),
                    );
                    return (
                      <div
                        key={msg.id}
                        className={`group flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition ${
                          isMine
                            ? "border border-emerald-400/18 bg-emerald-500/[0.06]"
                            : isAdmin
                              ? "border border-amber-400/20 bg-amber-400/[0.05]"
                              : "border border-transparent hover:bg-white/[0.03]"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-display text-[10px] font-bold ${
                            isAdmin
                              ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                              : isMine
                                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                                : "border-white/10 bg-white/[0.05] text-zinc-300"
                          }`}
                        >
                          {initialsOf(msg.user.displayName)}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`truncate font-display text-xs font-semibold ${
                                  isAdmin
                                    ? "text-amber-200"
                                    : isMine
                                      ? "text-emerald-200"
                                      : "text-zinc-100"
                                }`}
                              >
                                {msg.user.displayName}
                              </span>
                              {isAdmin ? (
                                <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/40 bg-amber-400/15 px-1 py-px font-mono text-[8px] font-bold uppercase tracking-[0.1em] text-amber-200">
                                  <ShieldCheckIcon className="h-2.5 w-2.5" />
                                  Admin
                                </span>
                              ) : isMine ? (
                                <span className="rounded border border-emerald-400/30 bg-emerald-500/12 px-1 py-px font-mono text-[8px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
                                  You
                                </span>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="mono-tabular font-mono text-[9px] text-zinc-500">
                                {formatMessageTime(msg.createdAt)}
                              </span>
                              {canDelete ? (
                                <button
                                  type="button"
                                  disabled={deletingId === msg.id}
                                  onClick={() => void handleDelete(msg)}
                                  title={
                                    currentUser?.role === "ADMIN" && !isMine
                                      ? "Remove message (Admin)"
                                      : "Delete your message"
                                  }
                                  aria-label="Delete message"
                                  className="cursor-pointer rounded p-0.5 text-zinc-500 opacity-0 transition hover:bg-rose-500/15 hover:text-rose-300 focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-40"
                                >
                                  <TrashIcon className="h-3 w-3" />
                                </button>
                              ) : null}
                            </div>
                          </div>

                          <p className="mt-0.5 break-words text-[13px] leading-snug text-zinc-200">
                            {msg.body}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {showJumpButton ? (
                <button
                  type="button"
                  onClick={jumpToLatest}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 cursor-pointer rounded-full border border-emerald-400/45 bg-[#121614]/95 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 shadow-lg backdrop-blur transition hover:bg-emerald-500/20"
                >
                  New messages ↓
                </button>
              ) : null}
            </div>

            {/* Composer */}
            <div className="border-t border-white/[0.07] bg-black/30 p-3">
              {sendError ? (
                <p
                  role="alert"
                  className="mb-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200"
                >
                  {sendError}
                </p>
              ) : null}

              {!authLoaded ? (
                <div className="flex h-10 items-center justify-center font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  Checking session…
                </div>
              ) : currentUser ? (
                <form onSubmit={handleSend} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      ref={inputRef}
                      type="text"
                      value={draft}
                      maxLength={MAX_LENGTH}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (sendError) setSendError(null);
                      }}
                      placeholder={
                        activeRoom === "global"
                          ? `Message lobby as ${currentUser.displayName}…`
                          : `Message table as ${currentUser.displayName}…`
                      }
                      aria-label="Chat message"
                      className="arena-input h-10 flex-1 py-0 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={sending || draft.trim().length === 0}
                      aria-label="Send message"
                      className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {sending ? (
                        <SpinnerIcon className="h-4 w-4 animate-spin" />
                      ) : (
                        <SendIcon className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {draft.length >= 300 ? (
                    <div className="flex justify-end">
                      <span
                        className={`mono-tabular font-mono text-[10px] ${
                          draft.length >= MAX_LENGTH ? "text-rose-300" : "text-zinc-500"
                        }`}
                      >
                        {draft.length}/{MAX_LENGTH}
                      </span>
                    </div>
                  ) : null}
                </form>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2">
                  <span className="text-xs text-zinc-400">Sign in to join the live chat</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Link
                      href={`/login?next=${encodeURIComponent(pathname)}`}
                      onClick={() => setOpen(false)}
                      className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:bg-white/[0.12]"
                    >
                      Sign in
                    </Link>
                    <Link
                      href="/register"
                      onClick={() => setOpen(false)}
                      className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 transition hover:bg-emerald-500/25"
                    >
                      Join
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </>
  );
}
