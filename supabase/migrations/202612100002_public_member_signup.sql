create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
begin
  profile_name := nullif(btrim(new.raw_user_meta_data ->> 'full_name'), '');
  if profile_name is null then
    profile_name := split_part(coalesce(new.email, 'membro@local'), '@', 1);
  end if;

  insert into public.profiles (id, full_name, email, role, active)
  values (new.id, left(profile_name, 150), lower(new.email), 'member', true)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();
