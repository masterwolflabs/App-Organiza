-- Migration 58 (2026-11-29): una persona no se repite en la misma cuenta (salía «Hermiyandis» dos veces
-- al crearla con doble clic). Solo entre las no archivadas; mismo nombre sin importar mayúsculas/espacios.
create unique index if not exists mc_people_unique_name on public.mc_people (owner_scope, lower(trim(name))) where archived_at is null;
