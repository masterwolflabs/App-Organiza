-- Migration 54 (2026-11-29): dirección nueva de Master Planner → masterplanner-app.vercel.app
-- (master-planner / masterplanner .vercel.app son de terceros). La vieja app-organiza-six sigue funcionando.
update public.hub_apps
set url = 'https://masterplanner-app.vercel.app',
    icon = 'https://masterplanner-app.vercel.app/icon-192.png'
where slug = 'organiza';
