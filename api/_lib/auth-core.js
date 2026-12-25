'use strict';

// Utilidades compartidas por las funciones de /api:
// conexión SQL a Neon, lectura del cuerpo de la petición y respuesta JSON.

const { neon } = require('@neondatabase/serverless');

function sql() {
    const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
    if (!url) throw new Error('DATABASE_URL no está configurada');
    return neon(url);
}

async function leerCuerpo(req) {
    if (req.body !== undefined && req.body !== null) {
        if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
        if (typeof req.body === 'object') return req.body;
        try { return JSON.parse(String(req.body)); } catch { return {}; }
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return {};
    try { return JSON.parse(raw); } catch { return {}; }
}

function enviar(res, status, datos, headers = {}) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.end(JSON.stringify(datos));
}

module.exports = { sql, leerCuerpo, enviar };
