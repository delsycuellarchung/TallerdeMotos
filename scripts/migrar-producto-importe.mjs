// Migración: campos del producto que se guardan en la base.
// Agrega descuento por defecto, costo total e importe (valor de venta).
// Solo AGREGA columnas con valor por defecto. No borra ni pisa datos.
// Uso: node scripts/migrar-producto-importe.mjs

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
    ['descuento por defecto', () => q`ALTER TABLE productos ADD COLUMN IF NOT EXISTS descuento NUMERIC(12,2) NOT NULL DEFAULT 0`],
    ['costo total', () => q`ALTER TABLE productos ADD COLUMN IF NOT EXISTS costo_total NUMERIC(14,2) NOT NULL DEFAULT 0`],
    ['importe (venta)', () => q`ALTER TABLE productos ADD COLUMN IF NOT EXISTS importe NUMERIC(14,2) NOT NULL DEFAULT 0`]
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

// Completa costo_total e importe de los productos que ya existían (sin borrar nada).
try {
    const r = await q`UPDATE productos
        SET costo_total = ROUND(cantidad_actual * precio_compra, 2),
            importe = GREATEST(0, ROUND(cantidad_actual * precio_venta - descuento, 2))
        WHERE costo_total = 0 AND importe = 0 AND cantidad_actual > 0 AND (precio_compra > 0 OR precio_venta > 0)`;
    console.log('productos actualizados con su importe:', r.length);
} catch (e) {
    console.error('No se pudieron recalcular los importes:', e && e.message);
}

const cols = await q`SELECT column_name, data_type, column_default FROM information_schema.columns
                     WHERE table_name = 'productos' AND column_name IN ('descuento', 'costo_total', 'importe')`;
console.log('columnas:', JSON.stringify(cols));
