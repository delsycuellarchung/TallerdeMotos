// Empaqueta el cliente de Neon Auth (@neon/auth) para el navegador.
// Se usa la API de esbuild desde Node para evitar problemas de comillas en el shell.

import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
    entryPoints: [path.join(ROOT, 'build', 'neon-auth-entry.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    outfile: path.join(ROOT, 'vendor', 'neon-auth.bundle.js'),
    logLevel: 'info'
});
