'use strict';

// GET /api/config -> datos públicos que el navegador necesita.
// Solo expone la URL base de Neon Auth (no es un secreto: es la que usa el SDK de cliente).

const { enviar } = require('./_lib/auth-core');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') return enviar(res, 405, { error: 'Método no permitido' });
    return enviar(res, 200, { authUrl: process.env.NEON_AUTH_BASE_URL || '' });
};
