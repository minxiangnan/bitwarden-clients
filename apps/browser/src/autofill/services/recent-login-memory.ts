/**
 * The login a tab just filled or submitted. Kept in memory for a few minutes so
 * the next page, usually a second-factor form, can use that item's TOTP.
 * Nothing is written to disk.
 */
const RECENT_LOGIN_TTL_MS = 5 * 60 * 1000;

type RecentLogin = {
  cipherId: string;
  host: string;
  at: number;
};

const byTab = new Map<number, RecentLogin>();

/** Host plus a non-default port. `www` is ignored so the login and the next page match. */
export function loginHost(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (!host) {
      return null;
    }
    if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
      return `${host}:${parsed.port}`;
    }
    return host;
  } catch {
    return null;
  }
}

export function rememberLogin(
  tabId: number,
  url: string,
  cipherId: string,
  now = Date.now(),
): void {
  const host = loginHost(url);
  if (host == null || !cipherId) {
    return;
  }
  byTab.set(tabId, { cipherId, host, at: now });
}

export function recallLogin(tabId: number, url: string, now = Date.now()): string | null {
  const stored = byTab.get(tabId);
  if (!stored) {
    return null;
  }
  if (now - stored.at > RECENT_LOGIN_TTL_MS) {
    byTab.delete(tabId);
    return null;
  }
  const host = loginHost(url);
  if (host == null || host !== stored.host) {
    return null;
  }
  return stored.cipherId;
}

export function forgetLogin(tabId: number): void {
  byTab.delete(tabId);
}

/** Test hook. Production code never clears another tab's record. */
export function clearRecentLogins(): void {
  byTab.clear();
}
