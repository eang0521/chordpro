-- Site stats: the site's own visit counter, kept here rather than with an analytics company.
-- Each browser records its page views and a few actions (downloads, printing, presenting
-- slides, signing up) straight into site_events; nothing can read them back except
-- get_site_stats, and only for someone on the stats_viewers list.
--
-- No cookies, IP addresses or account ids are stored. A browser is known only by a random id it
-- keeps in its own storage (src/lib/analytics.ts), so "new visitors" means new browsers.

create table public.site_events (
  id bigint generated always as identity primary key,
  -- Stamped by the database; the browser isn't allowed to write this column (see the grants).
  created_at timestamptz not null default now(),
  -- A random id the browser keeps for good, and one it keeps for a visit (30 minutes idle ends it).
  visitor_id uuid not null,
  session_id uuid not null,
  -- 'page_view', or an action: 'download', 'print', 'present_slides', 'sign_up'.
  name text not null check (name ~ '^[a-z_]{1,40}$'),
  -- For a page view, the screen with any ids taken out ('/songs/:id'), so a shared set's secret
  -- link is never stored. For an action, what it was about (a download's file type).
  path text not null default '' check (length(path) <= 100),
  -- The public song a page view was of (public songs' ids are public anyway).
  public_song_id uuid,
  -- Only on a visit's first page view: the site it came from (just its host) and any utm_source.
  referrer text check (length(referrer) <= 200),
  utm_source text check (length(utm_source) <= 100),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  browser text check (length(browser) <= 30),
  os text check (length(os) <= 30),
  language text check (length(language) <= 20),
  -- The browser's time zone, a rough stand-in for where visitors are.
  time_zone text check (length(time_zone) <= 60),
  signed_in boolean not null default false
);

create index site_events_created_idx on public.site_events (created_at);
create index site_events_visitor_idx on public.site_events (visitor_id, created_at);

alter table public.site_events enable row level security;

-- Anyone may add an event, and nobody may read, change or delete one from the site.
revoke all on public.site_events from anon, authenticated;
grant insert (visitor_id, session_id, name, path, public_song_id, referrer, utm_source, device, browser, os, language, time_zone, signed_in)
  on public.site_events to anon, authenticated;

create policy "Anyone records a visit" on public.site_events
  for insert to anon, authenticated with check (true);

-- Who may see the stats. Managed by hand in the Supabase dashboard, like publishers: with RLS on
-- and no policies, the site can neither read nor change this list.
create table public.stats_viewers (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

alter table public.stats_viewers enable row level security;

-- Whether the signed-in user may see the stats. The email comes from the verified sign-in token.
create function public.is_stats_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.stats_viewers v
    where v.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke execute on function public.is_stats_viewer() from public;
grant execute on function public.is_stats_viewer() to anon, authenticated;

-- Everything the Stats page shows, for the last `days` days (today included, counted in the time
-- zone `tz`), each total beside the same length of time just before it. Runs with its owner's
-- rights so it can read the events and count accounts, songs and sets; refuses anyone not on
-- the stats_viewers list.
create function public.get_site_stats(days integer default 30, tz text default 'UTC') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  span_days integer := greatest(1, least(coalesce(days, 30), 366));
  today date;
  since timestamptz;
  prev_since timestamptz;
  result jsonb;
begin
  if not public.is_stats_viewer() then
    raise exception 'Only the site''s owner can see its stats.' using errcode = '42501';
  end if;

  begin
    today := (now() at time zone tz)::date;
  exception when others then
    -- An unknown time zone name: count days in UTC instead.
    tz := 'UTC';
    today := (now() at time zone tz)::date;
  end;

  since := (today - (span_days - 1))::timestamp at time zone tz;
  -- The period before is exactly as long as this one has been so far, so a part-day today is
  -- compared with a part-day then.
  prev_since := since - (now() - since);

  with
  tagged as (
    select e.*, (e.created_at >= since) as cur
    from public.site_events e
    where e.created_at >= prev_since
  ),
  first_seen as (
    select e.visitor_id, min(e.created_at) as first_at
    from public.site_events e
    where e.visitor_id in (select t.visitor_id from tagged t)
    group by e.visitor_id
  ),
  visits as (
    select t.cur, t.session_id,
      count(*) filter (where t.name = 'page_view') as views,
      count(*) as events,
      extract(epoch from max(t.created_at) - min(t.created_at)) as seconds,
      max(coalesce(t.utm_source, t.referrer)) as source
    from tagged t
    group by t.cur, t.session_id
  ),
  periods (cur) as (values (true), (false)),
  visitor_totals as (
    select t.cur,
      count(distinct t.visitor_id) as visitors,
      count(distinct t.visitor_id) filter (where f.first_at >= case when t.cur then since else prev_since end) as new_visitors,
      count(*) filter (where t.name = 'page_view') as page_views
    from tagged t join first_seen f on f.visitor_id = t.visitor_id
    group by t.cur
  ),
  visit_totals as (
    select v.cur, count(*) as visits, avg(v.views) as pages_per_visit,
      -- A bounce: a visit that saw one page and did nothing else there.
      avg((v.events = 1)::int) as bounce_rate,
      avg(v.seconds) as avg_seconds
    from visits v
    group by v.cur
  ),
  period_json as (
    select p.cur, jsonb_build_object(
      'visitors', coalesce(vt.visitors, 0),
      'newVisitors', coalesce(vt.new_visitors, 0),
      'pageViews', coalesce(vt.page_views, 0),
      'visits', coalesce(st.visits, 0),
      'pagesPerVisit', round(coalesce(st.pages_per_visit, 0), 2),
      'bounceRate', round(coalesce(st.bounce_rate, 0), 3),
      'avgVisitSeconds', round(coalesce(st.avg_seconds, 0)),
      'newAccounts', (
        select count(*) from auth.users u
        where u.created_at >= case when p.cur then since else prev_since end
          and (p.cur or u.created_at < since)
      )
    ) as j
    from periods p
    left join visitor_totals vt on vt.cur = p.cur
    left join visit_totals st on st.cur = p.cur
  ),
  day_list as (
    select today - g as day from generate_series(0, span_days - 1) g
  ),
  daily as (
    select (t.created_at at time zone tz)::date as day,
      count(distinct t.visitor_id) as visitors,
      count(distinct t.visitor_id) filter (
        where (f.first_at at time zone tz)::date = (t.created_at at time zone tz)::date
      ) as new_visitors,
      count(*) filter (where t.name = 'page_view') as page_views
    from tagged t join first_seen f on f.visitor_id = t.visitor_id
    where t.cur
    group by 1
  ),
  pages as (
    select t.path as label, count(*) as views, count(distinct t.visitor_id) as visitors
    from tagged t where t.cur and t.name = 'page_view'
    group by t.path order by views desc limit 15
  ),
  sources as (
    select coalesce(v.source, '') as label, count(*) as visits
    from visits v where v.cur
    group by 1 order by visits desc limit 15
  ),
  songs as (
    select t.public_song_id as id, coalesce(ps.title, '') as title, count(*) as views, count(distinct t.visitor_id) as visitors
    from tagged t left join public.public_songs ps on ps.id = t.public_song_id
    where t.cur and t.name = 'page_view' and t.public_song_id is not null
    group by 1, 2 order by views desc limit 10
  ),
  actions as (
    select t.name, t.path as detail, count(*) as times, count(distinct t.visitor_id) as visitors
    from tagged t where t.cur and t.name <> 'page_view'
    group by 1, 2 order by times desc
  ),
  -- Visitors by one of their traits (device, browser, ...), most first.
  traits as (
    select k.trait, k.label, count(distinct k.visitor_id) as visitors
    from tagged t
    cross join lateral (values
      ('device', t.device, t.visitor_id),
      ('browser', t.browser, t.visitor_id),
      ('os', t.os, t.visitor_id),
      ('language', t.language, t.visitor_id),
      ('timeZone', t.time_zone, t.visitor_id)
    ) as k (trait, label, visitor_id)
    where t.cur
    group by 1, 2
  ),
  ranked_traits as (
    select r.*, row_number() over (partition by r.trait order by r.visitors desc) as place
    from traits r
  )
  select jsonb_build_object(
    'days', span_days,
    'timeZone', tz,
    'since', since,
    'firstEventAt', (select min(e.created_at) from public.site_events e),
    'liveVisitors', (select count(distinct e.visitor_id) from public.site_events e where e.created_at >= now() - interval '30 minutes'),
    'signedInVisitors', (select count(distinct t.visitor_id) from tagged t where t.cur and t.signed_in),
    'current', (select pj.j from period_json pj where pj.cur),
    'previous', (select pj.j from period_json pj where not pj.cur),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', d.day,
        'visitors', coalesce(x.visitors, 0),
        'newVisitors', coalesce(x.new_visitors, 0),
        'pageViews', coalesce(x.page_views, 0)
      ) order by d.day), '[]'::jsonb)
      from day_list d left join daily x on x.day = d.day
    ),
    'pages', (select coalesce(jsonb_agg(to_jsonb(p) order by p.views desc), '[]'::jsonb) from pages p),
    'sources', (select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb) from sources s),
    'publicSongs', (select coalesce(jsonb_agg(to_jsonb(s) order by s.views desc), '[]'::jsonb) from songs s),
    'actions', (select coalesce(jsonb_agg(to_jsonb(a) order by a.times desc), '[]'::jsonb) from actions a),
    'traits', (
      select coalesce(jsonb_object_agg(g.trait, g.rows), '{}'::jsonb)
      from (
        select r.trait, jsonb_agg(jsonb_build_object('label', coalesce(r.label, ''), 'visitors', r.visitors) order by r.visitors desc) as rows
        from ranked_traits r where r.place <= 10
        group by r.trait
      ) g
    ),
    'app', jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'activeAccounts', (
        select count(distinct a.owner) from (
          select s.owner from public.songs s where s.updated_at >= since
          union all
          select st.owner from public.sets st where st.updated_at >= since
        ) a
      ),
      'songs', (select count(*) from public.songs),
      'songsEdited', (select count(*) from public.songs s where s.updated_at >= since),
      'sets', (select count(*) from public.sets),
      'sharedSets', (select count(*) from public.sets s where s.share_token is not null),
      'publicSongs', (select count(*) from public.public_songs)
    )
  ) into result;

  return result;
end;
$$;

revoke execute on function public.get_site_stats(integer, text) from public, anon;
grant execute on function public.get_site_stats(integer, text) to authenticated;
