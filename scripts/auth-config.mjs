// Genera login/auth-config.js con la URL pública de Neon Auth (NEON_AUTH_BASE_URL).
// Se ejecuta en el build (Vercel) y al iniciar en local (npm start), así el navegador
// no necesita pedir la configuración a /api/config.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function leerEnvLocal() {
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

leerEnvLocal();
const url = process.env.NEON_AUTH_BASE_URL || '';
const destino = path.join(ROOT, 'login', 'auth-config.js');
fs.writeFileSync(destino, `window.NEON_AUTH_URL = ${JSON.stringify(url)};\n`);
console.log(`login/auth-config.js -> ${url ? 'URL de Neon Auth' : '(vacío)'}`);
