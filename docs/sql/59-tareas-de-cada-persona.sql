-- Migration 59 (2026-11-29): coherencia Daily ↔ Master Cloud.
-- 1) Las Dailies de todas las cuentas (Labs = 'daily'; el resto 'organiza-daily-<espacio>') sirven para
--    compartir tareas (antes solo la de Labs).
-- 2) mw_people_task_counts: cuántas tareas abiertas tiene cada persona en la Daily de su cuenta (tarjetas de Master Cloud).
create or replace function public.mw_is_daily_key(k text) returns boolean
language sql immutable as $$ select k = 'daily' or k like 'organiza-daily-%' $$;

create or replace function public.mw_daily_tasks_for(p_owner text, p_name text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select t from table_views v, jsonb_array_elements(coalesce(v.data -> 'tasks', '[]'::jsonb)) t
  where v.owner_scope = p_owner and mw_is_daily_key(v.table_key)
    and coalesce((t ->> 'archived')::boolean, false) = false
    and exists (select 1 from jsonb_array_elements_text(coalesce(t -> 'executors', '[]'::jsonb)) e
                where lower(trim(e)) = lower(trim(p_name)))
$$;
revoke all on function public.mw_daily_tasks_for(text, text) from public, anon, authenticated;

create or replace function public.set_assigned_task_status(p_owner text, p_task text, p_status text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_name text; v_key text; n int;
begin
  if me is null or p_status not in ('sin_empezar', 'en_curso', 'esperando', 'en_revision', 'por_aprobar', 'listo') then return false; end if;
  select mp.name, v.table_key into my_name, v_key
    from table_views v, jsonb_array_elements(coalesce(v.data -> 'tasks', '[]'::jsonb)) t, mc_people mp
   where v.owner_scope = p_owner and mw_is_daily_key(v.table_key) and t ->> 'id' = p_task
     and mp.owner_scope = p_owner and mp.user_id = me and mp.archived_at is null
     and exists (select 1 from jsonb_array_elements_text(coalesce(t -> 'executors', '[]'::jsonb)) e where lower(trim(e)) = lower(trim(mp.name)))
   limit 1;
  if my_name is null then return false; end if;
  update table_views v
     set data = jsonb_set(v.data, '{tasks}', (
           select jsonb_agg(case when x.t ->> 'id' = p_task
                                 then x.t || jsonb_build_object('status', p_status, 'by', my_name, 'byAt', now())
                                 else x.t end order by x.ord)
             from jsonb_array_elements(v.data -> 'tasks') with ordinality x(t, ord))),
         updated_at = now()
   where v.owner_scope = p_owner and v.table_key = v_key;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.mw_people_task_counts(ids uuid[])
returns table (person_id uuid, open int, total int)
language sql stable security definer set search_path = public as $$
  select mp.id,
         count(t) filter (where t ->> 'status' is distinct from 'listo')::int,
         count(t)::int
  from mc_people mp
  left join lateral mw_daily_tasks_for(mp.owner_scope, mp.name) t on true
  where auth.uid() is not null and mp.id = any(ids)
    and (mp.owner_scope = auth.uid()::text or (mp.owner_scope = 'mw' and is_mw_member()))
  group by mp.id
$$;
grant execute on function public.mw_people_task_counts(uuid[]) to authenticated;
revoke execute on function public.mw_people_task_counts(uuid[]) from anon;
