-- Upload pipeline: topics list, creator accounts, video files in Storage.

-- ---------- Topics ----------
-- A fixed list keeps the feed's topic diversity meaningful (no "Coding" vs "coding" vs "programming").
create table public.topics (
  slug   text primary key,
  label  text not null
);

insert into public.topics (slug, label) values
  ('cooking', 'Cooking'), ('fitness', 'Fitness'), ('coding', 'Coding'),
  ('nature', 'Nature'), ('comedy', 'Comedy'), ('news', 'News'),
  ('travel', 'Travel'), ('music', 'Music'), ('learning', 'Learning'),
  ('art', 'Art'), ('faith', 'Faith'), ('sports', 'Sports');

alter table public.topics enable row level security;
create policy "read topics" on public.topics for select to authenticated using (true);

alter table public.videos
  add constraint videos_topic_fkey foreign key (topic) references public.topics(slug);

-- ---------- Creators belong to user accounts ----------
alter table public.creators
  add column user_id uuid unique references auth.users(id) on delete cascade;

-- ---------- Video metadata ----------
alter table public.videos
  add column description  text   not null default '',
  add column sources      text[] not null default '{}',   -- links backing factual claims
  add column storage_path text   unique;                  -- object path in the "videos" bucket

-- ---------- Storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 104857600,   -- 100 MB
        array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

-- Each user uploads only into their own folder: videos/<user id>/<file>
create policy "upload own videos" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "read own uploads" on storage.objects for select to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "delete own videos" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Onboarding: pick topics -> starting interest profile ----------
alter table public.profiles add column chosen_topics text[] not null default '{}';

-- Interest = average embedding of well-rated videos in the chosen topics.
-- Adjacent = the 2 unchosen topics whose videos sit closest to that interest.
create function public.set_interests(p_topics text[])
returns void
language plpgsql security invoker set search_path = public, extensions as $$
declare v_interest extensions.vector(384);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if coalesce(array_length(p_topics, 1), 0) = 0 then raise exception 'pick at least one topic'; end if;

  select avg(embedding) into v_interest
    from (select embedding from videos
           where topic = any(p_topics)
           order by (wellbeing_avg * rating_count + 0.6 * 10) / (rating_count + 10) desc
           limit 200) top;

  update profiles
     set chosen_topics = p_topics,
         interest_embedding = v_interest,   -- stays null if no videos yet: cold start handles it
         adjacent_topics = coalesce((
           select array_agg(topic) from (
             select topic from videos
              where v_interest is not null and not (topic = any(p_topics))
              group by topic
              order by avg(embedding) <=> v_interest
              limit 2) t), '{}')
   where id = auth.uid();
end $$;

revoke execute on function public.set_interests(text[]) from public, anon;
grant  execute on function public.set_interests(text[]) to authenticated;

-- Cold start now favours the topics picked at onboarding
create or replace function public.feed_candidates(
  p_interest        int  default 140,
  p_adjacent        int  default 40,
  p_wildcard        int  default 20,
  p_min_credibility real default 0.3
)
returns table (
  id uuid, creator_id uuid, title text, url text, topic text, tone text,
  wellbeing_avg real, rating_count int, credibility real, published_at timestamptz,
  creator_quality real, relevance real, source text
)
language sql stable security invoker set search_path = public, extensions as $$
  with me as (
    select coalesce(adjacent_topics, '{}') as adjacent_topics, chosen_topics, interest_embedding
      from profiles where id = auth.uid()
  ),
  eligible as (
    select v.*
      from videos v
     where v.credibility >= p_min_credibility
       and not exists (select 1 from views s where s.user_id = auth.uid() and s.video_id = v.id)
  ),
  interest as (
    select e.id, 'interest'::text as source,
           greatest(0, 1 - (e.embedding <=> me.interest_embedding))::real as relevance
      from eligible e, me
     where me.interest_embedding is not null
     order by e.embedding <=> me.interest_embedding
     limit p_interest
  ),
  adjacent as (
    select e.id, 'adjacent'::text as source,
           coalesce(greatest(0, 1 - (e.embedding <=> me.interest_embedding)), 0)::real as relevance
      from eligible e, me
     where e.topic = any(me.adjacent_topics)
       and e.id not in (select id from interest)
     order by (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) desc
     limit p_adjacent
  ),
  wildcard as (
    -- Highly rated videos from anywhere. random() is fine at small scale;
    -- swap for TABLESAMPLE or a precomputed pool once the catalog is large.
    select e.id, 'wildcard'::text as source,
           coalesce(greatest(0, 1 - (e.embedding <=> me.interest_embedding)), 0)::real as relevance
      from eligible e, me
     where (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) >= 0.7
       and e.id not in (select id from interest)
       and e.id not in (select id from adjacent)
     order by random()
     limit p_wildcard
  ),
  -- Cold start: no interests yet -> top-rated videos, chosen topics first
  cold_start as (
    select e.id, 'wildcard'::text as source, 0::real as relevance
      from eligible e, me
     where me.interest_embedding is null
     order by (e.topic = any(me.chosen_topics)) desc,
              (e.wellbeing_avg * e.rating_count + 0.6 * 10) / (e.rating_count + 10) desc
     limit p_interest
  ),
  pool as (
    select * from interest union all select * from adjacent
    union all select * from wildcard union all select * from cold_start
  )
  select v.id, v.creator_id, v.title, v.url, v.topic, v.tone,
         v.wellbeing_avg, v.rating_count, v.credibility, v.published_at,
         c.quality as creator_quality, p.relevance, p.source
    from pool p
    join videos v on v.id = p.id
    join creators c on c.id = v.creator_id;
$$;
