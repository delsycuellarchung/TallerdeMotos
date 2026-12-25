'use strict';

// GET  /api/usuarios -> cuentas de Neon Auth (nombre, correo, rol, sesiones activas)
// POST /api/usuarios { nombre, email, clave } -> crea una cuenta nueva en Neon Auth
// Ambos requieren sesión iniciada.

const { sql, enviar, leerCuerpo } = require('./_lib/auth-core');
const { exigirSesion } = require('./_lib/auth-guard');

const ROLES_VALIDOS = ['admin', 'empleado'];

async function listar() {
    const q = sql();
    const filas = await q`
        SELECT u.id, u.name, u.email, u.role, u."createdAt" AS creado,
               (SELECT count(*)::int FROM neon_auth.session s WHERE s."userId" = u.id AND s."expiresAt" > now()) AS sesiones
        FROM neon_auth."user" u
        ORDER BY u."createdAt"
    `;
    return filas.map(f => ({
        id: f.id,
        nombre: f.name || '',
        email: f.email,
        rol: ROLES_VALIDOS.includes(f.role) ? f.role : 'admin',
        creado: f.creado,
        sesiones: Number(f.sesiones) || 0
    }));
}

async function rolDe(email) {
    if (!email) return 'admin';
    const filas = await sql()`SELECT role FROM neon_auth."user" WHERE lower(email) = lower(${email}) LIMIT 1`;
    const r = filas[0] && filas[0].role;
    return ROLES_VALIDOS.includes(r) ? r : 'admin';
}

async function cambiarRol(cuerpo) {
    const id = String(cuerpo.id || '');
    const rol = String(cuerpo.rol || '');
    if (!id || !ROLES_VALIDOS.includes(rol)) return { status: 400, error: 'Rol inválido.' };
    await sql()`UPDATE neon_auth."user" SET role = ${rol} WHERE id = ${id}`;
    return { status: 200, ok: true };
}

async function crear(cuerpo) {
    const nombre = String(cuerpo.nombre || '').trim();
    const email = String(cuerpo.email || '').trim();
    const clave = String(cuerpo.clave || '');
    if (!nombre) return { status: 400, error: 'Ingresá el nombre.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 400, error: 'Correo inválido.' };
    if (clave.length < 8) return { status: 400, error: 'La contraseña debe tener al menos 8 caracteres.' };

    const base = String(process.env.NEON_AUTH_BASE_URL || '').replace(/\/+$/, '');
    const r = await fetch(base + '/sign-up/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin },
        body: JSON.stringify({ email, password: clave, name: nombre })
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) {
        const msg = String((datos && datos.message) || 'No se pudo crear el usuario.');
        return { status: r.status === 422 || r.status === 400 ? 400 : 500, error: msg };
    }
    return { status: 201, usuario: { email, nombre } };
}

module.exports = async function handler(req, res) {
    const usuario = await exigirSesion(req, res);
    if (!usuario) return;

    if (req.method === 'GET') {
        try {
            return enviar(res, 200, { usuarios: await listar(), rolActual: await rolDe(usuario.email) });
        } catch (e) {
            return enviar(res, 500, { error: 'No se pudo leer los usuarios.' });
        }
    }
    if (req.method === 'POST') {
        try {
            const cuerpo = await leerCuerpo(req);
            if (cuerpo && cuerpo.action === 'rol') {
                const r = await cambiarRol(cuerpo);
                if (r.error) return enviar(res, r.status || 400, { error: r.error });
                return enviar(res, 200, { ok: true });
            }
            const r = await crear(cuerpo);
            if (r.error) return enviar(res, r.status || 400, { error: r.error });
            return enviar(res, 201, r.usuario);
        } catch (e) {
            return enviar(res, 500, { error: 'No se pudo crear el usuario.' });
        }
    }
    return enviar(res, 405, { error: 'Método no permitido' });
};
