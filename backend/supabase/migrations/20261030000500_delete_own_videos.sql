-- Creators can delete their own videos. Ratings, views, flags and saves go with them
-- (on delete cascade); the app removes the file from Storage, which the
-- "delete own videos" storage policy already allows.
create policy "delete own videos" on public.videos for delete to authenticated
  using (exists (select 1 from public.creators c where c.id = videos.creator_id and c.user_id = auth.uid()));
