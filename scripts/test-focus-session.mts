// Entreno a medias que pasa la medianoche o quedó de otro día.
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-focus-session.mts
import { park, resumeKind } from '../components/organiza/focusSession.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };

const at = (s: string) => new Date(`${s}:00`).getTime();
const min = 60_000;
const s = (day: string, start: string, touched: string | null, done = true) => ({ routineId: 'A', day, startedAt: at(start), pausedMs: 0, pausedAt: null, ...(touched && { touchedAt: at(touched) }), sets: { e: [{ done }, { done: false }] }, rest: { until: 1 } });
const night = s('2026-12-21', '2026-12-21T23:30', '2026-12-21T23:55');
eq('23:30 → 00:10 se retoma', resumeKind(night, 'A', '2026-12-22', at('2026-12-22T00:10')), 'retomar');
eq('guardado antes del cambio, 23:30 → 00:10', resumeKind(s('2026-12-21', '2026-12-21T23:30', null), 'A', '2026-12-22', at('2026-12-22T00:10')), 'retomar');
eq('mismo día, muchas horas después', resumeKind(s('2026-12-21', '2026-12-21T08:00', '2026-12-21T08:20'), 'A', '2026-12-21', at('2026-12-21T20:00')), 'retomar');
eq('de ayer con series: pregunta', resumeKind(night, 'A', '2026-12-22', at('2026-12-22T19:00')), 'preguntar');
eq('de ayer sin series: parte de cero', resumeKind(s('2026-12-21', '2026-12-21T18:00', null, false), 'A', '2026-12-22', at('2026-12-22T19:00')), 'nuevo');
eq('otra rutina', resumeKind(night, 'B', '2026-12-21', at('2026-12-21T23:56')), 'nuevo');
eq('nada guardado', resumeKind(null, 'A', '2026-12-21', 0), 'nuevo');
const p = park(night, 60);
eq('los minutos no suman la noche', [(p.pausedAt! - p.startedAt) / min, p.rest], [25, null]);
eq('sin último cambio usa lo que dura la rutina', (park(s('2026-12-21', '2026-12-21T18:00', null), 60).pausedAt! - at('2026-12-21T18:00')) / min, 60);
eq('en pausa se respeta', park({ ...night, pausedAt: 5 }, 60).pausedAt, 5);
