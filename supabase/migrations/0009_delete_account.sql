-- Deleting your own account, from the site (Privacy page → Delete my account). Removing the
-- auth.users row takes the account's songs and sets with it (their owner columns cascade, see
-- 0001_songs.sql and 0003_sets.sql). Songs it published stay in the public songs with no
-- publisher, as 0002_public_songs.sql intends; they can be removed first from their own pages.
-- The site's visit counter (0008_site_stats.sql) never stored account ids, so there's nothing of
-- it to remove.

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in to delete your account.' using errcode = '42501';
  end if;
  -- Gone from the lists by email too, so a new account with the same address starts without them.
  delete from public.publishers p where p.email = lower(coalesce(auth.jwt() ->> 'email', ''));
  delete from public.stats_viewers v where v.email = lower(coalesce(auth.jwt() ->> 'email', ''));
  delete from auth.users u where u.id = me;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
