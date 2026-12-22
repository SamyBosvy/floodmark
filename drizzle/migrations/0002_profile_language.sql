alter table public.profiles add column locale text not null default 'en';
grant update(locale) on public.profiles to authenticated;
create policy "Users save their own language" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create function public.validate_profile_locale() returns trigger language plpgsql set search_path=public as $$
begin
  if new.locale not in ('en','fr') then raise exception 'invalid_locale'; end if;
  return new;
end $$;
create trigger profiles_valid_locale before insert or update of locale on public.profiles
  for each row execute function public.validate_profile_locale();
