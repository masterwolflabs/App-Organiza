-- Migration 55 (2026-11-29): 👤 Personas conectadas a su cuenta real + ✓ Verificado (todo el ecosistema).
-- Puente = el correo de la persona en Recursos humanos (mc_people.email). Quien entra con ese correo
-- ve «X te asignó N tareas — ¿eres tú?» y acepta UNA vez → mc_people.user_id queda con su cuenta.
-- ✓ Verificado = conectado + su perfil tiene nombre, teléfono y correo. Buscar cuentas: solo por correo exacto.
-- Idempotente.

alter table public.mc_people add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.mc_people add column if not exists linked_at timestamptz;
alter table public.mc_people add column if not exists link_declined_at timestamptz;
create index if not exists mc_people_user_id_idx on public.mc_people (user_id);
create index if not exists mc_people_email_lower_idx on public.mc_people (lower(trim(email)));

-- Nadie puede «conectar» a otro a mano: user_id solo lo pone la propia persona al aceptar (accept_person_invite).
-- Si cambia el correo, la conexión y el «no soy yo» se borran (ya no es la misma persona).
create or replace function public.mc_people_guard_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('mw.linking', true), '') <> 'on' then
      new.user_id := null; new.linked_at := null;
    end if;
    return new;
  end if;
  if lower(trim(coalesce(new.email, ''))) is distinct from lower(trim(coalesce(old.email, ''))) then
    new.user_id := null; new.linked_at := null; new.link_declined_at := null;
  elsif coalesce(current_setting('mw.linking', true), '') <> 'on' then
    new.user_id := old.user_id; new.linked_at := old.linked_at; new.link_declined_at := old.link_declined_at;
  end if;
  return new;
end $$;
drop trigger if exists mc_people_guard_link on public.mc_people;
create trigger mc_people_guard_link before insert or update on public.mc_people
  for each row execute function public.mc_people_guard_link();

-- ✓ Verificado: nombre + teléfono + correo en su perfil.
create or replace function public.mw_verified_users(uids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p
  where auth.uid() is not null and p.id = any(uids)
    and nullif(trim(coalesce(p."displayName", '')), '') is not null
    and nullif(trim(coalesce(p.phone, '')), '') is not null
    and nullif(trim(coalesce(p.email, (select u.email from auth.users u where u.id = p.id), '')), '') is not null
$$;

-- Buscar una cuenta real: solo con el correo exacto (registro abierto → nunca listar a todos).
create or replace function public.find_account_by_email(p_email text)
returns table (id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(trim(p."displayName"), ''), split_part(u.email, '@', 1)), p."avatarUrl"
  from auth.users u left join profiles p on p.id = u.id
  where auth.uid() is not null and length(trim(coalesce(p_email, ''))) > 5
    and lower(u.email) = lower(trim(p_email))
  limit 1
$$;

-- Tareas de la Daily de un dueño asignadas a un nombre (sin archivadas).
create or replace function public.mw_daily_tasks_for(p_owner text, p_name text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select t from table_views v, jsonb_array_elements(coalesce(v.data -> 'tasks', '[]'::jsonb)) t
  where v.owner_scope = p_owner and v.table_key = 'daily'
    and coalesce((t ->> 'archived')::boolean, false) = false
    and exists (select 1 from jsonb_array_elements_text(coalesce(t -> 'executors', '[]'::jsonb)) e
                where lower(trim(e)) = lower(trim(p_name)))
$$;
revoke all on function public.mw_daily_tasks_for(text, text) from public, anon, authenticated;

-- «¿Eres tú?»: personas con MI correo que aún no acepto ni rechacé.
create or replace function public.my_person_invites()
returns table (person_id uuid, person_name text, owner_scope text, owner_name text, owner_avatar text, tasks int)
language sql stable security definer set search_path = public as $$
  select mp.id, mp.name, mp.owner_scope,
         case when mp.owner_scope = 'mw' then 'Master Wolf' else coalesce(op."displayName", 'Alguien') end,
         case when mp.owner_scope = 'mw' then null else op."avatarUrl" end,
         (select count(*)::int from mw_daily_tasks_for(mp.owner_scope, mp.name))
  from mc_people mp
  left join profiles op on mp.owner_scope <> 'mw' and op.id::text = mp.owner_scope
  where auth.uid() is not null and mp.archived_at is null and mp.user_id is null and mp.link_declined_at is null
    and mp.email is not null and mp.owner_scope <> auth.uid()::text
    and lower(trim(mp.email)) = (select lower(u.email) from auth.users u where u.id = auth.uid())
$$;

create or replace function public.accept_person_invite(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_email text;
begin
  if me is null then return false; end if;
  select lower(email) into my_email from auth.users where id = me;
  perform set_config('mw.linking', 'on', true);
  update mc_people mp
     set user_id = me, linked_at = now(), link_declined_at = null,
         avatar_url = coalesce(mp.avatar_url, (select "avatarUrl" from profiles where id = me))
   where mp.id = p_id and mp.archived_at is null and lower(trim(mp.email)) = my_email;
  perform set_config('mw.linking', 'off', true);
  return found;
end $$;

create or replace function public.decline_person_invite(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare my_email text;
begin
  if auth.uid() is null then return false; end if;
  select lower(email) into my_email from auth.users where id = auth.uid();
  perform set_config('mw.linking', 'on', true);
  update mc_people set link_declined_at = now() where id = p_id and user_id is null and lower(trim(email)) = my_email;
  perform set_config('mw.linking', 'off', true);
  return found;
end $$;

-- Lo que otros me asignaron (ya conectado): solo lectura, de cada Daily donde soy una persona conectada.
create or replace function public.my_assigned_tasks()
returns table (owner_scope text, owner_name text, owner_avatar text, person_name text, task jsonb)
language sql stable security definer set search_path = public as $$
  select mp.owner_scope,
         case when mp.owner_scope = 'mw' then 'Master Wolf' else coalesce(op."displayName", 'Alguien') end,
         case when mp.owner_scope = 'mw' then null else op."avatarUrl" end,
         mp.name, t
  from mc_people mp
  left join profiles op on mp.owner_scope <> 'mw' and op.id::text = mp.owner_scope
  cross join lateral mw_daily_tasks_for(mp.owner_scope, mp.name) t
  where auth.uid() is not null and mp.user_id = auth.uid() and mp.archived_at is null
    and mp.owner_scope <> auth.uid()::text
$$;

grant execute on function public.mw_verified_users(uuid[]), public.find_account_by_email(text), public.my_person_invites(),
  public.accept_person_invite(uuid), public.decline_person_invite(uuid), public.my_assigned_tasks() to authenticated;
revoke execute on function public.mw_verified_users(uuid[]), public.find_account_by_email(text), public.my_person_invites(),
  public.accept_person_invite(uuid), public.decline_person_invite(uuid), public.my_assigned_tasks() from anon;
