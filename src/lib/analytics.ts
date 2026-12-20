import { supabase } from './supabaseClient';

/**
 * The site's own visit counter (supabase/migrations/0008_site_stats.sql): each page view and a
 * few actions go into site_events, which only the Stats page can read back, summed up.
 *
 * No cookies, no IP address, no account id: a browser is known by a random id it keeps here, and
 * a visit by another that lapses after 30 minutes idle. Nothing is recorded on the dev server,
 * by automated browsers, from a browser that asks not to be tracked (Global Privacy Control or
 * Do Not Track), or from one switched off on the Stats page. Recording never gets in the way: a
 * failure is ignored.
 */

const VISITOR_KEY = 'r4e-visitor';
const VISIT_KEY = 'r4e-visit';
const OPT_OUT_KEY = 'r4e-no-stats';
const VISIT_GAP_MS = 30 * 60 * 1000;

/** Whether this browser's visits are left out (set from the Stats page). */
export function statsOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

/** Whether this browser was ever switched on or off on the Stats page. */
export function statsChoiceMade(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) !== null;
  } catch {
    return true;
  }
}

export function setStatsOptedOut(out: boolean) {
  try {
    localStorage.setItem(OPT_OUT_KEY, out ? '1' : '0');
  } catch {
    // Not remembered: it applies until the page is reloaded at most.
  }
}

function recording(): boolean {
  if (!supabase || import.meta.env.DEV) return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.webdriver || nav.globalPrivacyControl === true || nav.doNotTrack === '1') return false;
  return !statsOptedOut();
}

// Used when storage is unavailable, so this page load still counts once.
let fallbackVisitor: string | null = null;

function visitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return (fallbackVisitor ??= crypto.randomUUID());
  }
}

let fallbackVisit: { id: string; last: number } | null = null;

/** This visit's id, and whether it starts now. */
function visit(): { id: string; isNew: boolean } {
  const now = Date.now();
  let current: { id: string; last: number } | null = fallbackVisit;
  try {
    const saved = localStorage.getItem(VISIT_KEY);
    current = saved ? (JSON.parse(saved) as { id: string; last: number }) : null;
  } catch {
    // Unreadable: start a new one.
  }
  const isNew = !current || typeof current.id !== 'string' || now - current.last > VISIT_GAP_MS;
  const next = { id: isNew ? crypto.randomUUID() : current!.id, last: now };
  fallbackVisit = next;
  try {
    localStorage.setItem(VISIT_KEY, JSON.stringify(next));
  } catch {
    // Kept in memory instead.
  }
  return { id: next.id, isNew };
}

function deviceOf(ua: string): 'mobile' | 'tablet' | 'desktop' {
  // iPads report themselves as Macs, but with a touch screen.
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'tablet';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'mobile' : 'tablet';
  if (/Mobi|iPhone|iPod/i.test(ua)) return 'mobile';
  return 'desktop';
}

function browserOf(ua: string): string {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/CriOS|Chrome/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}

function osOf(ua: string): string {
  if (/Windows/.test(ua)) return 'Windows';
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Other';
}

/** The site a visit came from (its host, without www.), or null for a direct visit or one from this site. */
function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    const host = new URL(document.referrer).hostname.replace(/^www\./, '');
    return host && host !== window.location.hostname.replace(/^www\./, '') ? host.slice(0, 200) : null;
  } catch {
    return null;
  }
}

function timeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone?.slice(0, 60) || null;
  } catch {
    return null;
  }
}

// Whether the person was signed in at their last page view, for the actions in between.
let signedIn = false;

function record(name: string, path: string, extra: { publicSongId?: string | null } = {}) {
  if (!recording()) return;
  const ua = navigator.userAgent;
  const { id: sessionId, isNew } = visit();
  const utm = isNew ? new URLSearchParams(window.location.search).get('utm_source')?.slice(0, 100) || null : null;
  void supabase!
    .from('site_events')
    .insert({
      visitor_id: visitorId(),
      session_id: sessionId,
      name,
      path: path.slice(0, 100),
      public_song_id: extra.publicSongId ?? null,
      referrer: isNew ? referrerHost() : null,
      utm_source: utm,
      device: deviceOf(ua),
      browser: browserOf(ua),
      os: osOf(ua),
      language: (navigator.language || '').slice(0, 20) || null,
      time_zone: timeZone(),
      signed_in: signedIn,
    })
    .then(
      () => {},
      () => {},
    );
}

/** A screen was shown. `path` has no ids in it ('/songs/:id'); a public song's id goes separately. */
export function trackPageView(path: string, options: { signedIn: boolean; publicSongId?: string | null }) {
  signedIn = options.signedIn;
  record('page_view', path, { publicSongId: options.publicSongId });
}

export type TrackedAction = 'download' | 'print' | 'present_slides' | 'sign_up';

/** Something worth counting was done: `detail` says what (a download's file type, say). */
export function trackAction(action: TrackedAction, detail = '') {
  record(action, detail.toLowerCase().replace(/[^a-z0-9.+-]/g, ''));
}
