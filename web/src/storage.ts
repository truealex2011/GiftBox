/** Session storage in cookies (mirrored to localStorage as a fallback when cookies are blocked). */
const DAYS = 30;

function setCookie(name: string, value: string, days: number) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${days * 86400}; path=/; SameSite=Lax`;
  } catch {}
}

function getCookie(name: string): string | null {
  try {
    for (const part of document.cookie.split("; ")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
    }
  } catch {}
  return null;
}

export function loadSession<T>(key: string): T | null {
  let raw = getCookie(key);
  if (!raw) {
    try {
      raw = localStorage.getItem(key);
    } catch {}
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveSession(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  setCookie(key, raw, DAYS);
  try {
    localStorage.setItem(key, raw);
  } catch {}
}

export function clearSession(key: string) {
  setCookie(key, "", 0);
  try {
    localStorage.removeItem(key);
  } catch {}
}

export const HOST_KEY = "giftbox.host";
export const PLAYER_KEY = "giftbox.player";
