// Servidor local de desarrollo: sirve los archivos estáticos del proyecto
// y ejecuta las mismas funciones de /api/* que se usan en Vercel.
// Uso: npm start  (http://localhost:3000)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

// Carga de .env.local (DATABASE_URL, etc.)
function cargarEnv(archivo) {
    try {
        const txt = fs.readFileSync(path.join(ROOT, archivo), 'utf8');
        for (const linea of txt.split(/\r?\n/)) {
            const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
            if (!m) continue;
            let valor = m[2].trim();
            if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
                valor = valor.slice(1, -1);
            }
            if (process.env[m[1]] === undefined) process.env[m[1]] = valor;
        }
    } catch { /* sin archivo */ }
}
cargarEnv('.env.local');
cargarEnv('.env');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.map': 'application/json'
};

function rutaApi(pathname) {
    const rel = pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
    if (!/^[a-z0-9/_-]+$/i.test(rel)) return null;
    const archivo = path.join(ROOT, 'api', rel + '.js');
    if (!archivo.startsWith(path.join(ROOT, 'api')) || !fs.existsSync(archivo)) return null;
    return archivo;
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/api/')) {
        const archivo = rutaApi(pathname);
        if (!archivo) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.end(JSON.stringify({ error: 'Ruta no encontrada' }));
        }
        try {
            const mod = require(archivo);
            const handler = mod && (mod.default || mod);
            if (typeof handler !== 'function') throw new Error('handler inválido');
            await handler(req, res);
        } catch (e) {
            if (!res.writableEnded) {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ error: 'Error interno', detalle: String(e && e.message || e) }));
            }
        }
        return;
    }

    let rel = pathname === '/' ? '/index.html' : pathname;
    let archivo = path.join(ROOT, rel);
    if (!archivo.startsWith(ROOT)) {
        res.statusCode = 403;
        return res.end('Prohibido');
    }
    if (fs.existsSync(archivo) && fs.statSync(archivo).isDirectory()) {
        archivo = path.join(archivo, 'index.html');
    }
    if (!fs.existsSync(archivo)) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end('No encontrado');
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[path.extname(archivo).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(archivo).pipe(res);
});

server.listen(PORT, () => {
    console.log(`Taller de Motos en http://localhost:${PORT}`);
    console.log(`Login: http://localhost:${PORT}/login/`);
});
