import type { SupabaseClient } from '@supabase/supabase-js';

/** One period's totals, from get_site_stats (supabase/migrations/0008_site_stats.sql). */
export interface PeriodTotals {
  visitors: number;
  newVisitors: number;
  pageViews: number;
  visits: number;
  pagesPerVisit: number;
  /** 0–1: the share of visits that saw one page and did nothing else. */
  bounceRate: number;
  avgVisitSeconds: number;
  newAccounts: number;
}

export interface DayCount {
  /** yyyy-mm-dd, in the time zone asked for. */
  day: string;
  visitors: number;
  newVisitors: number;
  pageViews: number;
}

export interface Trait {
  label: string;
  visitors: number;
}

export interface SiteStats {
  days: number;
  timeZone: string;
  since: string;
  /** When the first visit was ever recorded; null when none has been. */
  firstEventAt: string | null;
  /** Browsers seen in the last 30 minutes. */
  liveVisitors: number;
  signedInVisitors: number;
  current: PeriodTotals;
  /** The same length of time just before. */
  previous: PeriodTotals;
  daily: DayCount[];
  pages: { label: string; views: number; visitors: number }[];
  /** Where visits came from: a site's host, a utm_source, or '' for direct. */
  sources: { label: string; visits: number }[];
  publicSongs: { id: string; title: string; views: number; visitors: number }[];
  actions: { name: string; detail: string; times: number; visitors: number }[];
  traits: Partial<Record<'device' | 'browser' | 'os' | 'language' | 'timeZone', Trait[]>>;
  app: {
    accounts: number;
    /** Accounts that edited a song or a set in the period. */
    activeAccounts: number;
    songs: number;
    songsEdited: number;
    sets: number;
    sharedSets: number;
    publicSongs: number;
  };
}

export class StatsNotSetUpError extends Error {
  constructor() {
    super('Site stats aren’t set up yet.');
  }
}

/** Whether the signed-in user may see the stats (false until the migration has been run). */
export async function isStatsViewer(client: SupabaseClient): Promise<boolean> {
  const { data, error } = await client.rpc('is_stats_viewer');
  if (error) return false;
  return data === true;
}

export async function fetchSiteStats(client: SupabaseClient, days: number): Promise<SiteStats> {
  let tz = 'UTC';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    // Days are counted in UTC.
  }
  const { data, error } = await client.rpc('get_site_stats', { days, tz });
  if (error) {
    // PGRST202: no such function, so the migration hasn't been run.
    if (error.code === 'PGRST202' || error.code === '42883') throw new StatsNotSetUpError();
    throw error;
  }
  return data as SiteStats;
}
