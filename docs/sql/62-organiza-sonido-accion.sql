-- 62 · Sonido propio por acción (Emanuel, 2026-12-23). Ya corrido en Supabase el 23 dic.
-- null = usa el sonido general de Ajustes. Volver atrás: alter table public.organiza_items drop column sound;
alter table public.organiza_items add column if not exists sound text;
notify pgrst, 'reload schema';
