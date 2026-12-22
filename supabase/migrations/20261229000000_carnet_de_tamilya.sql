-- BTM AI — Carnet de Tamilya : ce qu'elle n'a pas su faire.
-- Quand Tamilya n'arrive pas à aider quelqu'un (information qu'elle n'a pas,
-- fonction qui n'existe pas, outil qui n'a pas répondu), elle le note en silence
-- à la fin de sa réponse (« <<manque: sujet | détail>> ») et le serveur l'ajoute ici.
-- Les manques identiques sont regroupés par sujet. Pas de page d'administration :
-- c'est Tamilya qui en parle à son administrateur. Quand il lui dit qu'un manque
-- est réglé, elle le marque elle-même (« <<regle: sujet>> », admin seulement).

create table public.awa_gaps (
  id uuid primary key default gen_random_uuid(),
  -- Sujet court et stable (« horaires des barges », « payer en plusieurs fois »).
  topic text not null check (char_length(topic) between 2 and 80),
  -- Ce qu'on lui a demandé, en général (sans nom ni numéro), dernier en date.
  detail text check (detail is null or char_length(detail) <= 300),
  source text not null default 'chat' check (source in ('chat', 'voix')),
  occurrences integer not null default 1 check (occurrences >= 1),
  status text not null default 'pending' check (status in ('pending', 'done')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  done_at timestamptz
);

create unique index awa_gaps_topic_idx on public.awa_gaps (lower(topic));
create index awa_gaps_pending_idx on public.awa_gaps (status, last_seen_at desc);

alter table public.awa_gaps enable row level security;

create policy "awa_gaps_admin_all" on public.awa_gaps
  for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- Signalement depuis le chat (clé secrète) : ajoute le manque ou compte un retour de plus.
-- Un manque déjà réglé qui revient repart en attente : il n'était pas vraiment réglé.
create function public.report_tamilya_gap(p_topic text, p_detail text, p_source text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.awa_gaps (topic, detail, source)
  values (left(p_topic, 80), left(p_detail, 300), p_source)
  on conflict (lower(topic)) do update
    set occurrences = case when public.awa_gaps.status = 'done' then 1 else public.awa_gaps.occurrences + 1 end,
        detail = coalesce(excluded.detail, public.awa_gaps.detail),
        status = 'pending',
        done_at = null,
        last_seen_at = now();
$$;

-- L'administrateur a dit à Tamilya que c'est réglé (clé secrète, admin vérifié par le serveur).
create function public.resolve_tamilya_gap(p_topic text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.awa_gaps
    set status = 'done', done_at = now()
  where lower(topic) = lower(p_topic) and status = 'pending';
$$;

revoke execute on function public.report_tamilya_gap(text, text, text) from public, anon, authenticated;
revoke execute on function public.resolve_tamilya_gap(text) from public, anon, authenticated;
