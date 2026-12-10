-- Ensure every authenticated user has a member profile row so logins never fail due to missing profiles
create or replace function public.ensure_own_profile()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  auth_email text;
  auth_name text;
  profile_row public.profiles;
begin
  if actor_id is null then
    raise exception 'Autenticação obrigatória.';
  end if;

  select * into profile_row from public.profiles where id = actor_id;
  if found then
    return profile_row;
  end if;

  select email, nullif(btrim(raw_user_meta_data ->> 'full_name'), '')
  into auth_email, auth_name
  from auth.users
  where id = actor_id;

  if auth_name is null then
    auth_name := split_part(coalesce(auth_email, 'membro@local'), '@', 1);
  end if;

  insert into public.profiles (id, full_name, email, role, active)
  values (actor_id, left(auth_name, 150), lower(coalesce(auth_email, actor_id::text || '@local')), 'member', true)
  on conflict (id) do nothing;

  select * into profile_row from public.profiles where id = actor_id;
  return profile_row;
end;
$$;

-- Allow an active authenticated user to elevate their session/profile to admin using the admin password
create or replace function public.unlock_admin_with_passcode(p_passcode text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  profile_row public.profiles;
begin
  if actor_id is null then
    raise exception 'Autenticação obrigatória.';
  end if;

  if p_passcode is distinct from 'OadmEtop10' then
    raise exception 'Senha administrativa incorreta.';
  end if;

  profile_row := public.ensure_own_profile();

  if not profile_row.active then
    raise exception 'Sua conta está desativada.';
  end if;

  if profile_row.role <> 'admin' then
    update public.profiles set role = 'admin' where id = actor_id;
    insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
    values (actor_id, 'admin_unlock', 'profile', actor_id, jsonb_build_object('method', 'passcode'));
    select * into profile_row from public.profiles where id = actor_id;
  end if;

  return profile_row;
end;
$$;

revoke all on function public.ensure_own_profile() from public, anon;
revoke all on function public.unlock_admin_with_passcode(text) from public, anon;
grant execute on function public.ensure_own_profile() to authenticated;
grant execute on function public.unlock_admin_with_passcode(text) to authenticated;
