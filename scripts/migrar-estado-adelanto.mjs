// Migración: permite el estado "Adelanto" en los trabajos.
// Solo habilita el valor en la restricción de la tabla. No borra ni pisa datos.
// Uso: node scripts/migrar-estado-adelanto.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { neon } = require('@neondatabase/serverless');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function cargarEnv() {
    try {
        const txt = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
        for (const linea of txt.split(/\r?\n/)) {
            const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
            if (!m) continue;
            let v = m[2].trim();
            if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
            if (process.env[m[1]] === undefined) process.env[m[1]] = v;
        }
    } catch { /* sin .env.local */ }
}
cargarEnv();

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) { console.error('Falta DATABASE_URL'); process.exit(1); }
const q = neon(url);

const PASOS = [
    ['quitar restricción vieja', () => q`ALTER TABLE trabajos DROP CONSTRAINT IF EXISTS trabajos_estado_check`],
    ['permitir Adelanto', () => q`ALTER TABLE trabajos ADD CONSTRAINT trabajos_estado_check
                                    CHECK (estado IN ('Pendiente', 'Adelanto', 'Pagado', 'Cancelado'))`]
];

for (const [i, [nombre, ejecutar]] of PASOS.entries()) {
    try {
        await ejecutar();
        console.log(`ok ${i + 1}/${PASOS.length} - ${nombre}`);
    } catch (e) {
        console.error(`ERROR ${i + 1}/${PASOS.length} (${nombre}): ${e && e.message}`);
        process.exit(1);
    }
}
const c = await q`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'trabajos_estado_check'`;
console.log('restricción:', JSON.stringify(c));
