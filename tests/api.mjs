// Pruebas de las funciones de /api levantando el servidor local.
// Uso: npm run test:api

import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3411;
const BASE = `http://localhost:${PORT}`;

const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });

async function esperarServidor() {
    for (let i = 0; i < 40; i++) {
        try {
            const r = await fetch(BASE + '/api/config');
            if (r.ok) return;
        } catch { /* todavía no está */ }
        await new Promise(r => setTimeout(r, 250));
    }
    throw new Error('El servidor no arrancó');
}

let ok = 0;
async function prueba(nombre, fn) {
    try { await fn(); ok++; console.log('ok -', nombre); }
    catch (e) { console.error('FAIL -', nombre); console.error(e); process.exitCode = 1; throw e; }
}

try {
    await esperarServidor();

    await prueba('api/config responde la URL de Neon Auth', async () => {
        const r = await fetch(BASE + '/api/config');
        assert.equal(r.status, 200);
        const d = await r.json();
        assert.ok(typeof d.authUrl === 'string' && d.authUrl.startsWith('https://'), 'authUrl válida');
    });

    await prueba('api/estado exige sesión (GET y POST sin token -> 401)', async () => {
        const g = await fetch(BASE + '/api/estado');
        assert.equal(g.status, 401);
        const p = await fetch(BASE + '/api/estado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        assert.equal(p.status, 401);
    });

    await prueba('api/estado rechaza un token falso', async () => {
        const r = await fetch(BASE + '/api/estado', { headers: { Authorization: 'Bearer token.falso.aqui' } });
        assert.equal(r.status, 401);
    });

    await prueba('api/foto exige sesión y método POST', async () => {
        const sinToken = await fetch(BASE + '/api/foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        assert.equal(sinToken.status, 401);
        const get = await fetch(BASE + '/api/foto');
        assert.equal(get.status, 405);
    });

    await prueba('api/usuarios exige sesión', async () => {
        const r = await fetch(BASE + '/api/usuarios');
        assert.equal(r.status, 401);
    });

    await prueba('api/auth/estado responde si hay cuentas', async () => {
        const r = await fetch(BASE + '/api/auth/estado');
        assert.equal(r.status, 200);
        const d = await r.json();
        assert.equal(typeof d.hayUsuarios, 'boolean');
    });

    console.log(`\n${ok} prueba(s) de API pasaron.`);
} finally {
    server.kill();
}
