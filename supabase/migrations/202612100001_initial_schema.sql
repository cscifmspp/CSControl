create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  email text not null unique,
  role text not null default 'member' check (role in ('admin', 'member')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  description text,
  category text,
  brand text,
  model text,
  serial_number text,
  location text,
  status text not null default 'available' check (status in ('available', 'maintenance', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.usage_sessions (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  start_notes text,
  end_notes text,
  created_at timestamptz not null default now(),
  constraint usage_sessions_end_after_start check (ended_at is null or ended_at >= started_at)
);

create unique index usage_sessions_one_active_per_equipment
  on public.usage_sessions (equipment_id) where ended_at is null;
create index usage_sessions_user_started_idx on public.usage_sessions (user_id, started_at desc);
create index usage_sessions_equipment_started_idx on public.usage_sessions (equipment_id, started_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_at_idx on public.audit_logs (created_at desc);

create or replace function public.is_active_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active and p.role = 'admin'
  );
$$;

create or replace function public.handle_equipment_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and exists (
    select 1 from public.usage_sessions s
    where s.equipment_id = old.id and s.ended_at is null
  ) then
    raise exception 'Finalize a utilização ativa antes de alterar o status do equipamento.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger equipment_updated_at before update on public.equipment
for each row execute function public.handle_equipment_updated_at();

create or replace function public.audit_equipment_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (
    (select auth.uid()),
    lower(tg_op),
    'equipment',
    coalesce(new.id, old.id),
    jsonb_build_object('code', coalesce(new.code, old.code), 'name', coalesce(new.name, old.name))
  );
  return null;
end;
$$;
create trigger equipment_audit after insert or update on public.equipment
for each row execute function public.audit_equipment_change();

create or replace view public.equipment_overview as
select
  e.id, e.code, e.name, e.description, e.category, e.brand, e.model, e.serial_number,
  e.location, e.status, e.created_at, e.updated_at,
  case
    when e.status <> 'available' then e.status
    when active_session.id is not null then 'in_use'
    else 'available'
  end as current_status,
  active_session.id as current_session_id,
  active_session.user_id as current_user_id,
  current_profile.full_name as current_user_name,
  last_session_profile.full_name as last_user_name,
  last_session.started_at as last_used_at,
  coalesce(session_count.total, 0)::bigint as usage_count
from public.equipment e
left join lateral (
  select s.id, s.user_id
  from public.usage_sessions s
  where s.equipment_id = e.id and s.ended_at is null
  limit 1
) active_session on true
left join public.profiles current_profile on current_profile.id = active_session.user_id
left join lateral (
  select s.user_id, s.started_at
  from public.usage_sessions s
  where s.equipment_id = e.id
  order by s.started_at desc, s.created_at desc
  limit 1
) last_session on true
left join public.profiles last_session_profile on last_session_profile.id = last_session.user_id
left join lateral (
  select count(*) as total from public.usage_sessions s where s.equipment_id = e.id
) session_count on true;

create or replace function public.start_usage_session(p_equipment_id uuid, p_start_notes text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  equipment_status text;
  active_id uuid;
  new_session_id uuid;
begin
  if actor_id is null or not public.is_active_member() then
    raise exception 'Acesso não autorizado.';
  end if;

  select e.status into equipment_status
  from public.equipment e where e.id = p_equipment_id for update;
  if not found then raise exception 'Equipamento não encontrado.'; end if;
  if equipment_status <> 'available' then
    raise exception 'Este equipamento não está disponível para utilização.';
  end if;

  select s.id into active_id from public.usage_sessions s
  where s.equipment_id = p_equipment_id and s.ended_at is null;
  if active_id is not null then
    if exists (select 1 from public.usage_sessions s where s.id = active_id and s.user_id = actor_id) then
      return active_id;
    end if;
    raise exception 'Este equipamento já está em utilização.';
  end if;

  insert into public.usage_sessions (equipment_id, user_id, start_notes)
  values (p_equipment_id, actor_id, nullif(trim(p_start_notes), ''))
  returning id into new_session_id;
  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (actor_id, 'start', 'usage_session', new_session_id, jsonb_build_object('equipment_id', p_equipment_id));
  return new_session_id;
end;
$$;

create or replace function public.end_usage_session(p_session_id uuid, p_end_notes text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  session_row public.usage_sessions%rowtype;
begin
  if actor_id is null or not public.is_active_member() then
    raise exception 'Acesso não autorizado.';
  end if;
  select * into session_row from public.usage_sessions where id = p_session_id for update;
  if not found then raise exception 'Sessão não encontrada.'; end if;
  if session_row.user_id <> actor_id then raise exception 'Somente o responsável pode finalizar esta sessão.'; end if;
  if session_row.ended_at is not null then return session_row.id; end if;

  update public.usage_sessions
  set ended_at = now(), end_notes = nullif(trim(p_end_notes), '')
  where id = p_session_id;
  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (actor_id, 'end', 'usage_session', p_session_id, jsonb_build_object('equipment_id', session_row.equipment_id));
  return p_session_id;
end;
$$;

create or replace function public.admin_end_usage_session(p_session_id uuid, p_justification text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  session_row public.usage_sessions%rowtype;
  reason text := nullif(trim(p_justification), '');
begin
  if actor_id is null or not public.is_admin() then raise exception 'Ação exclusiva para administradores.'; end if;
  if reason is null then raise exception 'A justificativa é obrigatória.'; end if;
  select * into session_row from public.usage_sessions where id = p_session_id for update;
  if not found then raise exception 'Sessão não encontrada.'; end if;
  if session_row.ended_at is not null then return session_row.id; end if;

  update public.usage_sessions set ended_at = now(), end_notes = reason where id = p_session_id;
  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (actor_id, 'admin_end', 'usage_session', p_session_id,
    jsonb_build_object('equipment_id', session_row.equipment_id, 'session_user_id', session_row.user_id, 'justification', reason));
  return p_session_id;
end;
$$;

create or replace function public.set_member_active(p_member_id uuid, p_active boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  member_role text;
begin
  if actor_id is null or not public.is_admin() then raise exception 'Ação exclusiva para administradores.'; end if;
  if p_member_id = actor_id and not p_active then raise exception 'Não é possível desativar sua própria conta.'; end if;
  select role into member_role from public.profiles where id = p_member_id for update;
  if not found then raise exception 'Membro não encontrado.'; end if;
  if member_role = 'admin' and not p_active and (select count(*) from public.profiles where role = 'admin' and active) <= 1 then
    raise exception 'O laboratório precisa manter ao menos um administrador ativo.';
  end if;
  update public.profiles set active = p_active where id = p_member_id;
  insert into public.audit_logs (user_id, action, entity_type, entity_id, details)
  values (actor_id, case when p_active then 'activate' else 'deactivate' end, 'profile', p_member_id, '{}'::jsonb);
end;
$$;

alter table public.profiles enable row level security;
alter table public.equipment enable row level security;
alter table public.usage_sessions enable row level security;
alter table public.audit_logs enable row level security;

create policy "Profiles readable by self and admins" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
create policy "Members can update their own name" on public.profiles
  for update to authenticated using (id = (select auth.uid()) and active)
  with check (id = (select auth.uid()) and active);

create policy "Active members can view equipment" on public.equipment
  for select to authenticated using ((select public.is_active_member()));
create policy "Admins can add equipment" on public.equipment
  for insert to authenticated with check ((select public.is_admin()));
create policy "Admins can update equipment" on public.equipment
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Members can read own sessions and admins all sessions" on public.usage_sessions
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Admins can read audit logs" on public.audit_logs
  for select to authenticated using ((select public.is_admin()));

revoke all on public.profiles, public.equipment, public.usage_sessions, public.audit_logs from anon, authenticated;
grant select on public.profiles, public.equipment, public.usage_sessions, public.audit_logs to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant insert, update on public.equipment to authenticated;
grant select on public.equipment_overview to authenticated;

revoke all on function public.start_usage_session(uuid, text) from public, anon;
revoke all on function public.end_usage_session(uuid, text) from public, anon;
revoke all on function public.admin_end_usage_session(uuid, text) from public, anon;
revoke all on function public.set_member_active(uuid, boolean) from public, anon;
revoke all on function public.is_active_member() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.start_usage_session(uuid, text) to authenticated;
grant execute on function public.end_usage_session(uuid, text) to authenticated;
grant execute on function public.admin_end_usage_session(uuid, text) to authenticated;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

comment on view public.equipment_overview is
  'Safe authenticated summary; status is derived from active sessions and last use is independent of current status.';
