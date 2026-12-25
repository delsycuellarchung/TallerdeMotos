'use strict';

// Verifica el JWT que emite Neon Auth (Managed Better Auth) en la cabecera
// Authorization: Bearer <jwt>. Si no hay sesión válida responde 401.

const { enviar } = require('./auth-core');

let josePromesa = null;
let jwksCache = null;

// jose v6 es ESM: se carga con import() dinámico desde CommonJS.
async function cargarJose() {
    if (!josePromesa) josePromesa = await import('jose');
    return josePromesa;
}

async function obtenerJwks() {
    if (!jwksCache) {
        const { createRemoteJWKSet } = await cargarJose();
        jwksCache = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL));
    }
    return jwksCache;
}

function emisor() {
    const base = process.env.NEON_AUTH_BASE_URL || '';
    try { return new URL(base).origin; } catch { return ''; }
}

function leerCredencial(req) {
    const h = String((req.headers && req.headers.authorization) || '').trim();
    const partes = h.split(/\s+/);
    if (partes.length !== 2) return '';
    if (partes[0].toLowerCase() !== 'bearer') return '';
    return partes[1];
}

async function exigirSesion(req, res) {
    const credencial = leerCredencial(req);
    if (!credencial) {
        enviar(res, 401, { error: 'Sesión requerida.' });
        return null;
    }
    try {
        const { jwtVerify } = await cargarJose();
        const opciones = {};
        const iss = emisor();
        if (iss) { opciones.issuer = iss; opciones.audience = iss; }
        const { payload } = await jwtVerify(credencial, await obtenerJwks(), opciones);
        return payload;
    } catch (e) {
        enviar(res, 401, { error: 'Sesión inválida o expirada.' });
        return null;
    }
}

module.exports = { exigirSesion };
