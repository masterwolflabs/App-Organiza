-- Migration 61 (2026-12-23): el reloj que dispara los avisos al teléfono de Master Planner.
-- Corrida el 2026-12-23. Idempotente y sin tocar datos. Gratis (pg_cron y pg_net vienen con Supabase).
-- Para que empiece a llamar: guardar la misma clave CRON_SECRET de Vercel en Supabase → Vault, con el nombre
--   planner_cron_secret   (https://supabase.com/dashboard/project/uxozatzegnoczgiilvvc/integrations/vault/secrets)
-- La clave nunca se escribe en este archivo: el repo es público. Sin ella, el reloj no llama a nadie.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Cada minuto: alarmas del horario y recordatorios del calendario.
select cron.schedule('planner-avisos', '* * * * *', $$
  select net.http_post(
    url := 'https://app-organiza-six.vercel.app/api/push/tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
  from vault.decrypted_secrets s where s.name = 'planner_cron_secret'
$$);

-- Cada 15 minutos: Google Calendar.
select cron.schedule('planner-google', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://app-organiza-six.vercel.app/api/google/sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  from vault.decrypted_secrets s where s.name = 'planner_cron_secret'
$$);

-- Cada noche: el registro del propio reloj de más de 2 días (si no, crece 1.440 filas al día).
select cron.schedule('planner-limpiar-registro', '15 7 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '2 days'
$$);

-- Revisar: select jobname, schedule, active from cron.job;
--          select status_code, content from net._http_response order by created desc limit 5;  (200 = bien, 401 = clave distinta, 503 = faltan llaves en Vercel)
-- Apagar:  select cron.unschedule('planner-avisos');
