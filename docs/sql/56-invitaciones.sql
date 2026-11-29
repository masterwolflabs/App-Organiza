-- Migration 56 (2026-11-29): ✉️ Invitaciones por link (colaboradores y clientes).
-- «Invitar usuario» crea un link (token) → quien lo abre se registra, completa sus datos y elige
-- Aceptar / Ver más tarde / Rechazar. Al aceptar queda conectado (mc_people.user_id o mc_clients.user_id).
-- Después elige si acepta solo las próximas invitaciones de esa cuenta (mw_invite_prefs). Idempotente.

-- Conectar con un link puede poner el correo de la cuenta en la persona sin desconectarla.
create or replace function public.mc_people_guard_link() returns trigger
language plpgsql set search_path = public as $$
declare linking boolean := coalesce(current_setting('mw.linking', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not linking then new.user_id := null; new.linked_at := null; end if;
    return new;
  end if;
  if linking then return new; end if;
  if lower(trim(coalesce(new.email, ''))) is distinct from lower(trim(coalesce(old.email, ''))) then
    new.user_id := null; new.linked_at := null; new.link_declined_at := null;
  else
    new.user_id := old.user_id; new.linked_at := old.linked_at; new.link_declined_at := old.link_declined_at;
  end if;
  return new;
end $$;

-- Clientes: misma conexión (qué ven, se define después).
alter table public.mc_clients add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.mc_clients add column if not exists linked_at timestamptz;
create index if not exists mc_clients_user_id_idx on public.mc_clients (user_id);
create or replace function public.mc_clients_guard_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('mw.linking', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then new.user_id := null; new.linked_at := null;
  else new.user_id := old.user_id; new.linked_at := old.linked_at; end if;
  return new;
end $$;
drop trigger if exists mc_clients_guard_link on public.mc_clients;
create trigger mc_clients_guard_link before insert or update on public.mc_clients
  for each row execute function public.mc_clients_guard_link();

create table if not exists public.mw_invites (
  token uuid primary key default gen_random_uuid(),
  owner_scope text not null,
  kind text not null check (kind in ('colaborador', 'cliente')),
  person_id uuid references public.mc_people(id) on delete cascade,
  client_id uuid references public.mc_clients(id) on delete cascade,
  app text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  declined_at timestamptz
);
alter table public.mw_invites enable row level security; -- sin políticas: solo por las funciones de abajo.

-- «¿Aceptar solo las próximas invitaciones de X?»
create table if not exists public.mw_invite_prefs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  owner_scope text not null,
  auto boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, owner_scope)
);
alter table public.mw_invite_prefs enable row level security;
drop policy if exists mw_invite_prefs_own on public.mw_invite_prefs;
create policy mw_invite_prefs_own on public.mw_invite_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.mw_owner_name(p_owner text) returns text
language sql stable security definer set search_path = public as $$
  select case when p_owner = 'mw' then 'Master Wolf Labs'
              else coalesce((select nullif(trim("displayName"), '') from profiles where id::text = p_owner), 'Alguien') end
$$;
revoke all on function public.mw_owner_name(text) from public, anon, authenticated;

-- Crear (o reusar) el link de una persona / cliente que es mío. p_ref = id o nombre (la Daily guarda nombres).
create or replace function public.create_invite(p_kind text, p_ref text, p_app text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := auth.uid()::text; v_owner text; v_id uuid; v_tok uuid;
begin
  if me is null or p_kind not in ('colaborador', 'cliente') then return null; end if;
  if p_kind = 'colaborador' then
    select id, owner_scope into v_id, v_owner from mc_people
     where archived_at is null and (owner_scope = me or (owner_scope = 'mw' and is_mw_member()))
       and (id::text = p_ref or lower(trim(name)) = lower(trim(p_ref)))
     order by (id::text = p_ref) desc, (owner_scope = me) desc limit 1;
  else
    select id, owner_scope into v_id, v_owner from mc_clients
     where archived_at is null and (owner_scope = me or (owner_scope = 'mw' and is_mw_member()))
       and (id::text = p_ref or lower(trim(name)) = lower(trim(p_ref)))
     order by (id::text = p_ref) desc, (owner_scope = me) desc limit 1;
  end if;
  if v_id is null then return null; end if;
  select token into v_tok from mw_invites
   where used_at is null and declined_at is null and (person_id = v_id or client_id = v_id) limit 1;
  if v_tok is null then
    insert into mw_invites (owner_scope, kind, person_id, client_id, app)
    values (v_owner, p_kind, case when p_kind = 'colaborador' then v_id end, case when p_kind = 'cliente' then v_id end, p_app)
    returning token into v_tok;
  end if;
  return v_tok;
end $$;

-- Lo que ve quien abre el link (aun sin cuenta): quién invita, a quién y para qué.
create or replace function public.invite_info(p_token uuid)
returns table (kind text, person_name text, owner_scope text, owner_name text, owner_avatar text, app text, tasks int, status text)
language sql stable security definer set search_path = public as $$
  select i.kind, coalesce(mp.name, mc.name), i.owner_scope, mw_owner_name(i.owner_scope),
         case when i.owner_scope = 'mw' then null else (select "avatarUrl" from profiles where id::text = i.owner_scope) end,
         i.app,
         case when mp.id is null then 0 else (select count(*)::int from mw_daily_tasks_for(i.owner_scope, mp.name)) end,
         case when i.used_at is not null then 'usada' when i.declined_at is not null then 'rechazada' else 'abierta' end
  from mw_invites i
  left join mc_people mp on mp.id = i.person_id
  left join mc_clients mc on mc.id = i.client_id
  where i.token = p_token
$$;

create or replace function public.accept_invite_token(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_email text; inv mw_invites%rowtype; n int := 0;
begin
  if me is null then return false; end if;
  select * into inv from mw_invites where token = p_token and declined_at is null and (used_at is null or used_by = me);
  if not found then return false; end if;
  select lower(email) into my_email from auth.users where id = me;
  perform set_config('mw.linking', 'on', true);
  if inv.person_id is not null then
    update mc_people mp set user_id = me, linked_at = now(), link_declined_at = null,
           email = coalesce(nullif(trim(mp.email), ''), my_email),
           avatar_url = coalesce(mp.avatar_url, (select "avatarUrl" from profiles where id = me))
     where mp.id = inv.person_id and (mp.user_id is null or mp.user_id = me);
    get diagnostics n = row_count;
  else
    update mc_clients mc set user_id = me, linked_at = now(), email = coalesce(nullif(trim(mc.email), ''), my_email),
           avatar_url = coalesce(mc.avatar_url, (select "avatarUrl" from profiles where id = me))
     where mc.id = inv.client_id and (mc.user_id is null or mc.user_id = me);
    get diagnostics n = row_count;
  end if;
  perform set_config('mw.linking', 'off', true);
  if n = 0 then return false; end if;
  update mw_invites set used_by = me, used_at = now() where token = p_token;
  return true;
end $$;

create or replace function public.decline_invite_token(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  update mw_invites set declined_at = now() where token = p_token and used_at is null;
  return found;
end $$;

-- (arreglo) «found» se pisaba con el perform de después: ahora cuenta las filas de verdad.
create or replace function public.accept_person_invite(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_email text; n int;
begin
  if me is null then return false; end if;
  select lower(email) into my_email from auth.users where id = me;
  perform set_config('mw.linking', 'on', true);
  update mc_people mp
     set user_id = me, linked_at = now(), link_declined_at = null,
         avatar_url = coalesce(mp.avatar_url, (select "avatarUrl" from profiles where id = me))
   where mp.id = p_id and mp.archived_at is null and lower(trim(mp.email)) = my_email;
  get diagnostics n = row_count;
  perform set_config('mw.linking', 'off', true);
  return n > 0;
end $$;

create or replace function public.decline_person_invite(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare my_email text; n int;
begin
  if auth.uid() is null then return false; end if;
  select lower(email) into my_email from auth.users where id = auth.uid();
  perform set_config('mw.linking', 'on', true);
  update mc_people set link_declined_at = now() where id = p_id and user_id is null and lower(trim(email)) = my_email;
  get diagnostics n = row_count;
  perform set_config('mw.linking', 'off', true);
  return n > 0;
end $$;

-- «¿Eres tú?» por correo: ahora con el nombre de la cuenta como «Master Wolf Labs».
create or replace function public.my_person_invites()
returns table (person_id uuid, person_name text, owner_scope text, owner_name text, owner_avatar text, tasks int)
language sql stable security definer set search_path = public as $$
  select mp.id, mp.name, mp.owner_scope, mw_owner_name(mp.owner_scope),
         case when mp.owner_scope = 'mw' then null else op."avatarUrl" end,
         (select count(*)::int from mw_daily_tasks_for(mp.owner_scope, mp.name))
  from mc_people mp
  left join profiles op on mp.owner_scope <> 'mw' and op.id::text = mp.owner_scope
  where auth.uid() is not null and mp.archived_at is null and mp.user_id is null and mp.link_declined_at is null
    and mp.email is not null and mp.owner_scope <> auth.uid()::text
    and lower(trim(mp.email)) = (select lower(u.email) from auth.users u where u.id = auth.uid())
$$;

grant execute on function public.create_invite(text, text, text), public.accept_invite_token(uuid), public.decline_invite_token(uuid), public.my_person_invites() to authenticated;
revoke execute on function public.create_invite(text, text, text), public.accept_invite_token(uuid), public.decline_invite_token(uuid), public.my_person_invites() from anon;
grant execute on function public.invite_info(uuid) to anon, authenticated;
