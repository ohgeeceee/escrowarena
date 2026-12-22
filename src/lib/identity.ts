/** Client-side helpers for the dev identity picker (localStorage only). */

export const USER_ID_STORAGE_KEY = "wager-arena:userId";

export function readStoredUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(USER_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeUserId(userId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(USER_ID_STORAGE_KEY, userId);
  } catch {
    /* storage unavailable (private mode) — identity simply won't persist */
  }
}
