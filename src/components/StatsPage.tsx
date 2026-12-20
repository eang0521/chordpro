import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchSiteStats, StatsNotSetUpError, type DayCount, type PeriodTotals, type SiteStats, type Trait } from '../lib/siteStats';
import { setStatsOptedOut, statsChoiceMade, statsOptedOut } from '../lib/analytics';

interface Props {
  client: SupabaseClient;
}

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];

const RANGE_KEY = 'r4e-stats-range';

function loadRange(): number {
  try {
    const saved = Number(localStorage.getItem(RANGE_KEY));
    return RANGES.some((r) => r.days === saved) ? saved : 30;
  } catch {
    return 30;
  }
}

const number = new Intl.NumberFormat();

function formatSeconds(total: number): string {
  const s = Math.round(total);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;

function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const shortDay = (day: string) => parseDay(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const longDay = (day: string) => parseDay(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** The site's screens, as the tracker records them (see analyticsPath in App.tsx). */
const PAGE_LABELS: Record<string, string> = {
  '/': 'Home (introduction)',
  '/write': 'Song editor (signed out)',
  '/songs': 'My songs',
  '/songs/:id': 'A song’s page',
  '/songs/:id/edit': 'Song editor',
  '/sets': 'Sets',
  '/sets/:id': 'A set',
  '/public': 'Public songs',
  '/public/:id': 'A public song',
  '/set/:token': 'Shared set link',
  '/set/:token/lyrics': 'Shared set, lyrics (QR code)',
  '/set/:token/charts': 'Shared set, charts (QR code)',
  '/stats': 'Stats',
};

function actionLabel(name: string, detail: string): string {
  switch (name) {
    case 'download':
      if (detail === 'pdf') return 'Downloaded a PDF';
      if (detail === 'docx') return 'Downloaded a Word file';
      if (detail === 'cho' || detail === 'chordpro' || detail === 'pro') return 'Downloaded ChordPro';
      if (detail === 'zip') return 'Downloaded a zip';
      return detail ? `Downloaded a .${detail} file` : 'Downloaded a file';
    case 'print':
      return 'Printed a PDF';
    case 'present_slides':
      return 'Presented slides';
    case 'sign_up':
      return 'Created an account';
    default:
      return detail ? `${name} (${detail})` : name;
  }
}

let languageNames: Intl.DisplayNames | null = null;
try {
  languageNames = new Intl.DisplayNames(undefined, { type: 'language' });
} catch {
  // Shown as codes.
}

function traitLabel(trait: string, label: string): string {
  if (!label) return 'Unknown';
  if (trait === 'device') return label[0].toUpperCase() + label.slice(1);
  if (trait === 'language') {
    try {
      return languageNames?.of(label) ?? label;
    } catch {
      return label;
    }
  }
  if (trait === 'timeZone') return label.replace(/_/g, ' ').replace('/', ' · ');
  return label;
}

/** The change from the period before, as a small up/down note. */
function Delta({ now, before, lowerIsBetter = false, points = false, days }: { now: number; before: number; lowerIsBetter?: boolean; points?: boolean; days: number }) {
  const span = `vs prior ${days}d`;
  if (before === 0 && now === 0) return <span className="stats-delta">No change {span}</span>;
  if (!points && before === 0) return <span className="stats-delta">New {span}</span>;
  const change = points ? (now - before) * 100 : ((now - before) / before) * 100;
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return <span className="stats-delta">No change {span}</span>;
  const up = rounded > 0;
  const good = up !== lowerIsBetter;
  return (
    <span className={`stats-delta ${good ? 'stats-delta-good' : 'stats-delta-bad'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="visually-hidden">{up ? 'Up' : 'Down'}</span> {Math.abs(rounded)}
      {points ? ' pts' : '%'} {span}
    </span>
  );
}

interface TileSpec {
  label: string;
  value: string;
  now: number;
  before: number;
  lowerIsBetter?: boolean;
  points?: boolean;
  help: string;
}

function tiles(cur: PeriodTotals, prev: PeriodTotals): TileSpec[] {
  return [
    { label: 'Visitors', value: number.format(cur.visitors), now: cur.visitors, before: prev.visitors, help: 'Different browsers that opened the site.' },
    { label: 'New visitors', value: number.format(cur.newVisitors), now: cur.newVisitors, before: prev.newVisitors, help: 'Browsers seen for the first time ever.' },
    { label: 'Page views', value: number.format(cur.pageViews), now: cur.pageViews, before: prev.pageViews, help: 'Screens shown, counting every one.' },
    { label: 'Visits', value: number.format(cur.visits), now: cur.visits, before: prev.visits, help: 'Sittings: a visit ends after 30 minutes without activity.' },
    {
      label: 'Pages per visit',
      value: cur.pagesPerVisit.toFixed(1),
      now: cur.pagesPerVisit,
      before: prev.pagesPerVisit,
      help: 'How many screens a visit sees on average.',
    },
    {
      label: 'Bounce rate',
      value: percent(cur.bounceRate),
      now: cur.bounceRate,
      before: prev.bounceRate,
      lowerIsBetter: true,
      points: true,
      help: 'Visits that saw one screen and did nothing else.',
    },
    {
      label: 'Avg. visit length',
      value: formatSeconds(cur.avgVisitSeconds),
      now: cur.avgVisitSeconds,
      before: prev.avgVisitSeconds,
      help: 'From a visit’s first page view or action to its last (a one-screen visit counts as 0s).',
    },
    { label: 'New accounts', value: number.format(cur.newAccounts), now: cur.newAccounts, before: prev.newAccounts, help: 'Accounts created on the site.' },
  ];
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** A round step for the y-axis: 1, 2 or 5 times a power of ten, giving about four gridlines. */
function niceStep(max: number): number {
  const rough = Math.max(1, max) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  return Math.max(1, step);
}

/** A bar rounded only at its top end. */
function topRoundedBar(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** Visitors each day, new ones stacked on returning ones, with a tooltip per day. */
function DailyChart({ daily }: { daily: DayCount[] }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 240;
  const margin = { top: 12, right: 8, bottom: 28, left: 40 };
  const plotW = Math.max(0, width - margin.left - margin.right);
  const plotH = height - margin.top - margin.bottom;
  const max = Math.max(1, ...daily.map((d) => d.visitors));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const y = (v: number) => margin.top + plotH - (v / top) * plotH;
  const band = daily.length > 0 ? plotW / daily.length : 0;
  const barW = Math.max(2, Math.min(28, band * 0.7));
  // About six date labels, whatever the range.
  const labelEvery = Math.max(1, Math.ceil(daily.length / 6));
  const shown = hover !== null ? daily[hover] : null;

  return (
    <div className="stats-chart" ref={wrapRef}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Visitors per day, new and returning">
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'stats-axis' : 'stats-gridline'} x1={margin.left} x2={width - margin.right} y1={y(t)} y2={y(t)} />
              <text className="stats-tick" x={margin.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
                {number.format(t)}
              </text>
            </g>
          ))}
          {daily.map((d, i) => {
            const x = margin.left + i * band + (band - barW) / 2;
            const returning = d.visitors - d.newVisitors;
            const retH = (returning / top) * plotH;
            const newH = (d.newVisitors / top) * plotH;
            // A 2px gap of the surface between the two parts of a bar.
            const gap = retH > 0 && newH > 0 ? 2 : 0;
            const base = margin.top + plotH;
            return (
              <g key={d.day} className={hover !== null && hover !== i ? 'stats-bar-dim' : undefined}>
                {retH > 0 && (
                  <path className="stats-bar-returning" d={newH > 0 ? `M${x},${base}h${barW}v${-retH}h${-barW}Z` : topRoundedBar(x, base - retH, barW, retH, 4)} />
                )}
                {newH > 0 && <path className="stats-bar-new" d={topRoundedBar(x, base - retH - gap - newH, barW, newH, 4)} />}
                {i % labelEvery === 0 && (
                  <text className="stats-tick" x={margin.left + i * band + band / 2} y={height - 8} textAnchor="middle">
                    {shortDay(d.day)}
                  </text>
                )}
                {/* The whole day's column is the hover target, bigger than the bar. */}
                <rect
                  x={margin.left + i * band}
                  y={margin.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {shown && hover !== null && (
        <div
          className="stats-tooltip"
          role="status"
          style={{
            left: Math.min(Math.max(margin.left + hover * band + band / 2, 90), width - 90),
            top: Math.max(0, y(shown.visitors) - 8),
          }}
        >
          <strong>{longDay(shown.day)}</strong>
          <span>
            <i className="stats-swatch stats-swatch-new" aria-hidden="true" /> New {number.format(shown.newVisitors)}
          </span>
          <span>
            <i className="stats-swatch stats-swatch-returning" aria-hidden="true" /> Returning {number.format(shown.visitors - shown.newVisitors)}
          </span>
          <span className="stats-tooltip-dim">{number.format(shown.pageViews)} page views</span>
        </div>
      )}
    </div>
  );
}

interface RankRow {
  key: string;
  label: string;
  value: number;
  note?: string;
}

/** A top-N list, each row with a bar showing its share of the largest. */
function RankTable({ title, unit, rows, empty }: { title: string; unit: string; rows: RankRow[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="panel stats-card">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <table className="stats-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">{title}</span>
              </th>
              <th scope="col" className="stats-num">
                {unit}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  <div className="stats-row-label">
                    <span className="stats-row-bar" style={{ width: `${(r.value / max) * 100}%` }} aria-hidden="true" />
                    <span className="stats-row-text" title={r.label}>
                      {r.label}
                    </span>
                    {r.note && <span className="stats-row-note">{r.note}</span>}
                  </div>
                </td>
                <td className="stats-num">{number.format(r.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const traitRows = (trait: string, list: Trait[] | undefined): RankRow[] =>
  (list ?? []).map((t) => ({ key: t.label || '(unknown)', label: traitLabel(trait, t.label), value: t.visitors }));

/** The site's own traffic numbers, for the people on the stats_viewers list. */
export function StatsPage({ client }: Props) {
  const [days, setDays] = useState(loadRange);
  const [stats, setStats] = useState<SiteStats | null>(null);
  const [error, setError] = useState<'setup' | 'denied' | 'failed' | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [counted, setCounted] = useState(() => {
    // The site's owner looking at their own site would only skew the numbers, so this browser is
    // left out from its first visit here, unless they choose otherwise below.
    if (!statsChoiceMade()) setStatsOptedOut(true);
    return !statsOptedOut();
  });

  const load = useCallback(
    async (range: number) => {
      setLoading(true);
      try {
        const next = await fetchSiteStats(client, range);
        setStats(next);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        if (err instanceof StatsNotSetUpError) setError('setup');
        else if ((err as { code?: string }).code === '42501') setError('denied');
        else setError('failed');
      } finally {
        setLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    // Fetches from the database (an external system) whenever the period changes.
    // oxlint-disable-next-line react/set-state-in-effect
    void load(days);
  }, [days, load]);

  function chooseRange(range: number) {
    setDays(range);
    try {
      localStorage.setItem(RANGE_KEY, String(range));
    } catch {
      // Not remembered.
    }
  }

  const cur = stats?.current;
  const prev = stats?.previous;
  const noData = stats && !stats.firstEventAt;
  const countingSince = stats?.firstEventAt && new Date(stats.firstEventAt) > new Date(stats.since) ? new Date(stats.firstEventAt) : null;

  return (
    <div className="stats-page">
      <div className="stats-header">
        <h2>Site stats</h2>
        <div className="stats-range" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.days} className={r.days === days ? 'active' : 'secondary'} aria-pressed={r.days === days} onClick={() => chooseRange(r.days)}>
              {r.label}
            </button>
          ))}
        </div>
        <button className="secondary" onClick={() => void load(days)} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error === 'setup' && (
        <p className="hint library-error">
          Site stats aren&rsquo;t set up yet. Run <code>supabase/migrations/0008_site_stats.sql</code> in the Supabase SQL editor (see
          step 11 of <code>supabase/README.md</code>).
        </p>
      )}
      {error === 'denied' && <p className="hint library-error">This account isn&rsquo;t on the stats viewers list.</p>}
      {error === 'failed' && <p className="hint library-error">Couldn&rsquo;t load the stats. Check your connection and try again.</p>}

      {stats && cur && prev && (
        <>
          <p className="hint stats-subhead">
            <span className={`stats-live ${stats.liveVisitors > 0 ? 'stats-live-on' : ''}`} aria-hidden="true" />
            {number.format(stats.liveVisitors)} {stats.liveVisitors === 1 ? 'visitor' : 'visitors'} in the last 30 minutes
            {' · '}
            {number.format(stats.signedInVisitors)} of this period&rsquo;s visitors were signed in
            {updatedAt && ` · Updated ${updatedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`}
          </p>

          {noData && (
            <p className="hint stats-notice">
              No visits recorded yet. Visits are counted from when this version of the site went live (and never on the dev server),
              so check back once people have used it.
            </p>
          )}
          {countingSince && (
            <p className="hint stats-notice">
              Counting since {countingSince.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}, so the
              earlier days of this period, and the comparison with the period before, show less than really happened.
            </p>
          )}

          <div className="stats-tiles">
            {tiles(cur, prev).map((t) => (
              <section key={t.label} className="panel stats-tile" title={t.help}>
                <h3>{t.label}</h3>
                <p className="stats-value">{t.value}</p>
                <Delta now={t.now} before={t.before} lowerIsBetter={t.lowerIsBetter} points={t.points} days={stats.days} />
              </section>
            ))}
          </div>

          <section className="panel stats-card stats-chart-card">
            <div className="stats-chart-head">
              <h3>Visitors per day</h3>
              <ul className="stats-legend">
                <li>
                  <i className="stats-swatch stats-swatch-new" aria-hidden="true" /> New
                </li>
                <li>
                  <i className="stats-swatch stats-swatch-returning" aria-hidden="true" /> Returning
                </li>
              </ul>
            </div>
            <DailyChart daily={stats.daily} />
            <details className="stats-table-view">
              <summary>Show as a table</summary>
              <table className="stats-table">
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col" className="stats-num">
                      Visitors
                    </th>
                    <th scope="col" className="stats-num">
                      New
                    </th>
                    <th scope="col" className="stats-num">
                      Returning
                    </th>
                    <th scope="col" className="stats-num">
                      Page views
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...stats.daily].reverse().map((d) => (
                    <tr key={d.day}>
                      <td>{longDay(d.day)}</td>
                      <td className="stats-num">{number.format(d.visitors)}</td>
                      <td className="stats-num">{number.format(d.newVisitors)}</td>
                      <td className="stats-num">{number.format(d.visitors - d.newVisitors)}</td>
                      <td className="stats-num">{number.format(d.pageViews)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <div className="stats-grid">
            <RankTable
              title="Top pages"
              unit="Views"
              empty="No page views in this period."
              rows={stats.pages.map((p) => ({
                key: p.label,
                label: PAGE_LABELS[p.label] ?? p.label,
                value: p.views,
                note: `${number.format(p.visitors)} ${p.visitors === 1 ? 'visitor' : 'visitors'}`,
              }))}
            />
            <RankTable
              title="Where visits come from"
              unit="Visits"
              empty="No visits in this period."
              rows={stats.sources.map((s) => ({ key: s.label || '(direct)', label: s.label || 'Direct, bookmark or app', value: s.visits }))}
            />
            <RankTable
              title="What people did"
              unit="Times"
              empty="No downloads, printing or slides in this period."
              rows={stats.actions.map((a) => ({
                key: `${a.name}:${a.detail}`,
                label: actionLabel(a.name, a.detail),
                value: a.times,
                note: `${number.format(a.visitors)} ${a.visitors === 1 ? 'visitor' : 'visitors'}`,
              }))}
            />
            <RankTable
              title="Most viewed public songs"
              unit="Views"
              empty="No public songs opened in this period."
              rows={stats.publicSongs.map((s) => ({ key: s.id, label: s.title.trim() || 'Untitled (since removed?)', value: s.views }))}
            />
            <RankTable title="Devices" unit="Visitors" empty="No visitors in this period." rows={traitRows('device', stats.traits.device)} />
            <RankTable title="Browsers" unit="Visitors" empty="No visitors in this period." rows={traitRows('browser', stats.traits.browser)} />
            <RankTable title="Operating systems" unit="Visitors" empty="No visitors in this period." rows={traitRows('os', stats.traits.os)} />
            <RankTable title="Languages" unit="Visitors" empty="No visitors in this period." rows={traitRows('language', stats.traits.language)} />
            <RankTable
              title="Time zones (roughly where)"
              unit="Visitors"
              empty="No visitors in this period."
              rows={traitRows('timeZone', stats.traits.timeZone)}
            />
            <section className="panel stats-card">
              <h3>The library</h3>
              <dl className="stats-facts">
                <dt>Accounts</dt>
                <dd>{number.format(stats.app.accounts)}</dd>
                <dt>Accounts that edited something this period</dt>
                <dd>{number.format(stats.app.activeAccounts)}</dd>
                <dt>Songs in libraries</dt>
                <dd>{number.format(stats.app.songs)}</dd>
                <dt>Songs edited this period</dt>
                <dd>{number.format(stats.app.songsEdited)}</dd>
                <dt>Sets</dt>
                <dd>{number.format(stats.app.sets)}</dd>
                <dt>Sets shared by link</dt>
                <dd>{number.format(stats.app.sharedSets)}</dd>
                <dt>Public songs</dt>
                <dd>{number.format(stats.app.publicSongs)}</dd>
              </dl>
            </section>
          </div>

          <p className="hint stats-footnote">
            Days are counted in {stats.timeZone.replace(/_/g, ' ')}. Visitors are browsers: someone on a phone and a laptop counts twice, and
            clearing site data makes a returning visitor new. Browsers that ask not to be tracked aren&rsquo;t counted. What visitors are
            told: <a href="#/privacy">Privacy</a>.
          </p>
        </>
      )}

      <label className="stats-optout">
        <input
          type="checkbox"
          checked={counted}
          onChange={(e) => {
            setStatsOptedOut(!e.target.checked);
            setCounted(e.target.checked);
          }}
        />
        Count my own visits from this browser
      </label>
    </div>
  );
}
