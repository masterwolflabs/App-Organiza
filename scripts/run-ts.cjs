// Para probar un motor que importa pantallas (.tsx): node scripts/run-ts.cjs scripts/<prueba>
const path = require('path');
const { createJiti } = require('jiti');
const jiti = createJiti(__filename, { alias: { '@': path.join(__dirname, '..') }, jsx: true });
jiti.import(path.resolve(process.argv[2])).catch((e) => { console.error(e); process.exit(1); });
