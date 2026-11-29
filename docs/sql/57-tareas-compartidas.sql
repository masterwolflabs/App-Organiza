-- Migration 57 (2026-11-29): 🔄 Tareas compartidas. Quien aceptó una invitación ve en SU Daily las tareas
-- donde es ejecutor en la Daily de quien lo invitó (my_assigned_tasks) y puede cambiarles el ESTADO;
-- el cambio queda en la Daily del dueño (con quién y cuándo). El resto de la tarea lo edita solo el dueño.
create or replace function public.set_assigned_task_status(p_owner text, p_task text, p_status text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); my_name text; n int;
begin
  if me is null or p_status not in ('sin_empezar', 'en_curso', 'esperando', 'en_revision', 'por_aprobar', 'listo') then return false; end if;
  -- Solo si soy una persona conectada de ese dueño y estoy de ejecutor en esa tarea.
  select mp.name into my_name
    from table_views v, jsonb_array_elements(coalesce(v.data -> 'tasks', '[]'::jsonb)) t, mc_people mp
   where v.owner_scope = p_owner and v.table_key = 'daily' and t ->> 'id' = p_task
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
   where v.owner_scope = p_owner and v.table_key = 'daily';
  get diagnostics n = row_count;
  return n > 0;
end $$;
grant execute on function public.set_assigned_task_status(text, text, text) to authenticated;
revoke execute on function public.set_assigned_task_status(text, text, text) from anon;
