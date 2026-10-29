-- Trigger functions don't need to be callable through the API; triggers still fire.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.apply_rating()    from public, anon, authenticated;
revoke execute on function public.apply_flag()      from public, anon, authenticated;
