// Compras repone sobre el mínimo y las metas sin datos parten desde el primero.
// Correr: node scripts/run-ts.cjs scripts/test-compras-metas.mts
import { restock } from '../components/organiza/pantryStock.ts';
import { firstValue, progressOf, type Goal } from '../components/organiza/goalsData.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };
eq('mínimo 2, hay 0 → queda sobre el mínimo', restock({ stock: 0, min: 2, buy_qty: null }), 3);
eq('mínimo 2, hay 1', restock({ stock: 1, min: 2, buy_qty: null }), 3);
eq('sin mínimo → uno', restock({ stock: 0, min: 0, buy_qty: null }), 1);
eq('con cantidad indicada, manda esa', restock({ stock: 1, min: 2, buy_qty: 6 }), 7);
const goal = (metric: any, target: number): Goal => ({ metric, target, baseline: null, started_at: '2026-12-01', status: 'activo' }) as unknown as Goal;
const W = (day: string, weight: number) => ({ id: day, day, minutes: 40, exercises: [{ name: 'Press banca', muscles: ['pecho'], key: true, sets: [{ weight, reps: 5, done: true }] }] }) as any;
const press = goal({ kind: 'exercise_weight', exercise: 'press banca', direction: 'up' }, 80);
eq('sin datos sigue sin partida', firstValue(press, [], []), null);
eq('press: parte del primero, no del último', firstValue(press, [W('2026-12-10', 70), W('2026-12-03', 60)], []), 60);
eq('y el avance se mide', progressOf({ ...press, baseline: 60 }, 70).pct, 50);
const body = [{ day: '2026-12-20', weight: 78 }, { day: '2026-12-05', weight: 80 }] as any[];
eq('peso corporal: primer registro', firstValue(goal({ kind: 'body', body: 'weight', direction: 'down' }, 76), [], body), 80);
