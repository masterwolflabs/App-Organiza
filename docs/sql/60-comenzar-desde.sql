-- Migration 60 (2026-12-22): «Comenzar desde» también en la cuenta, para que los avisos de la madrugada
-- cuenten como el día anterior. Idempotente y sin tocar datos. PENDIENTE DE CORRER (turno de noche).
--   organiza_prefs.day_start  'h:HH:MM' (una hora) o 'a:<acción>' (ej. Levantarse); null = aún no elegido
--   organiza_prefs.night_end  hasta qué minuto dura la madrugada (0 = el día parte a las 00:00; tope 360 = 06:00)
alter table public.organiza_prefs add column if not exists day_start text;
alter table public.organiza_prefs add column if not exists night_end smallint not null default 0;
