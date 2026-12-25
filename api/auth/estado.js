'use strict';

// GET /api/auth/estado -> ¿ya existe alguna cuenta en Neon Auth?
// Lo usa la pantalla de login para mostrar "Crear administrador" solo la primera vez.

const { sql, enviar } = require('../_lib/auth-core');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') return enviar(res, 405, { error: 'Método no permitido' });
    try {
        const filas = await sql()`SELECT count(*)::int AS n FROM neon_auth."user"`;
        return enviar(res, 200, { hayUsuarios: Number(filas[0].n) > 0 });
    } catch (e) {
        return enviar(res, 500, { error: 'No se pudo consultar la base de datos.' });
    }
};
