// Fotos del perfil físico: ninguna se borra si el cambio no quedó guardado.
// Correr: node --experimental-strip-types --import ./scripts/ts-ext.mjs scripts/test-body-photos.mts
import { mergePhotos, unusedPhotos } from '../components/organiza/bodyPhotos.ts';
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✅' : '❌', name, ok ? '' : `→ got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); if (!ok) process.exitCode = 1; };

const prev = { frontal: 'f1', lateral: 'l1' };
eq('la nueva no subió: queda la anterior', mergePhotos(prev, { frontal: 'fallo' }), { photos: prev, replaced: [], added: [], failed: 1 });
eq('cambiar una foto', mergePhotos(prev, { frontal: { path: 'f2' } }), { photos: { lateral: 'l1', frontal: 'f2' }, replaced: ['f1'], added: ['f2'], failed: 0 });
eq('quitar una foto', mergePhotos(prev, { lateral: null }), { photos: { frontal: 'f1' }, replaced: ['l1'], added: [], failed: 0 });
eq('no se guardó: se limpia la nueva, no la anterior', unusedPhotos(['f1', 'f2'], { photos: prev }), ['f2']);
eq('sí se guardó aunque dio error: se limpia la anterior', unusedPhotos(['f1', 'f2'], { photos: { frontal: 'f2' } }), ['f1']);
eq('no se pudo leer: no se borra nada', unusedPhotos(['f1', 'f2'], undefined), []);
