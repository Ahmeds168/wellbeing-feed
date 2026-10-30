-- Credit for videos posted with the original creator's permission.
alter table public.videos
  add column credit_name text check (char_length(credit_name) between 1 and 80),
  add column credit_url  text check (credit_url ~ '^https?://');
