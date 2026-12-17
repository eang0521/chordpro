-- Edited slides: a song in a set can have its slides edited for that set, kept as reflow text
-- ({ "songId": "...", "key": "D", "slides": "[Verse 1]\nLINE\nLINE\n\nLINE" }). The entries column
-- already holds it; this passes it along to a shared set too. Otherwise the same as
-- get_shared_set in 0006_set_arrangements.sql.

create or replace function public.get_shared_set(token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', s.name,
    'songs', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'key', e.entry ->> 'key',
            'capo', e.entry -> 'capo',
            'arrangement', e.entry -> 'arrangement',
            'chorusOnce', e.entry -> 'chorusOnce',
            'slides', e.entry -> 'slides',
            'document', so.document
          )
          order by e.position
        )
        from jsonb_array_elements(s.entries) with ordinality as e (entry, position)
        join public.songs so on so.id = (e.entry ->> 'songId')::uuid and so.owner = s.owner
      ),
      '[]'::jsonb
    )
  )
  from public.sets s
  where s.share_token = token;
$$;
