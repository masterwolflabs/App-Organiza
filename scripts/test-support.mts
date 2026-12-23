// Soporte de la app: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-support.mts
import assert from 'node:assert/strict';
import { APP } from '@/app.config';
import { isThisApp, supportContext, supportText, supportUnread, ticketCode } from '@/utils/support';

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; console.log('✓', name); };

ok('el ticket dice de qué app vino', () => {
  const c = supportContext({ feature: 'Chat de IA', error: 'Falló' });
  assert.equal(c.app, APP.slug);
  assert.equal(c.feature, `${APP.name} · Chat de IA`);
  assert.equal(c.error, 'Falló');
  assert.equal(supportContext().feature, APP.name);
  assert.ok(!('error' in supportContext()));
});
ok('los tickets de Finanzas o de otra app no se mezclan', () => {
  assert.ok(isThisApp({ context: supportContext() }));
  assert.ok(!isThisApp({ context: null }));
  assert.ok(!isThisApp({ context: { app: 'finanzas' } }));
  assert.ok(!isThisApp({}));
});
const auto = { sender_role: 'support', sender_id: null, text: '¡Hola! Recibimos tu solicitud (#MF-000101). Nuestro asistente te responde en unos segundos y…', created_at: '2026-12-23T10:00:00Z' };
const human = { sender_role: 'support', sender_id: 'u1', text: 'Hola, lo vemos.', created_at: '2026-12-23T11:00:00+00:00' };
const mine = { sender_role: 'user', sender_id: 'yo', text: '¡Hola! Recibimos tu solicitud', created_at: '2026-12-23T12:00:00Z' };
ok('el saludo no promete un asistente que no existe', () => {
  const t = supportText(auto, ticketCode(101));
  assert.ok(!/asistente|segundos/.test(t) && t.includes('#MF-000101'));
  assert.equal(supportText(human, 'x'), human.text);
  assert.equal(supportText(mine, 'x'), mine.text);
});
ok('sin leer cuenta solo respuestas de personas', () => {
  assert.equal(supportUnread([auto, mine]), 0);
  assert.equal(supportUnread([auto, human, mine]), 1);
  assert.equal(supportUnread([auto, human], '2026-12-23T11:00:00Z'), 0);
  assert.equal(supportUnread([auto, human], '2026-12-23T10:30:00Z'), 1);
});
console.log(`${n} pruebas OK`);
