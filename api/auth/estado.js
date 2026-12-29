'use strict';

// GET /api/auth/estado -> cuántas cuentas hay en Neon Auth.
// Lo usa la pantalla de login para mostrar "Crear administrador" mientras
// no se llegue al máximo de cuentas (ver MAX_CUENTAS en login/login.js).

const { sql, enviar } = require('../_lib/auth-core');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') return enviar(res, 405, { error: 'Método no permitido' });
    try {
        const filas = await sql()`SELECT count(*)::int AS n FROM neon_auth."user"`;
        const total = Number(filas[0] && filas[0].n) || 0;
        return enviar(res, 200, { hayUsuarios: total > 0, total });
    } catch (e) {
        const msg = String((e && (e.message || e.code)) || '');
        // Si el esquema de Neon Auth todavía no existe, no hay ninguna cuenta.
        if (/does not exist/i.test(msg) || /42P01/.test(msg)) {
            return enviar(res, 200, { hayUsuarios: false, total: 0 });
        }
        return enviar(res, 500, { error: 'No se pudo consultar la base de datos.' });
    }
};
