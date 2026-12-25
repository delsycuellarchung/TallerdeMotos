'use strict';

// POST /api/foto  { data: "data:image/jpeg;base64,..." }
// Sube la imagen al bucket "fotos" de Neon Object Storage y devuelve la URL pública.
// Requiere sesión de Neon Auth (igual que /api/estado).

const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { enviar, leerCuerpo } = require('./_lib/auth-core');
const { exigirSesion } = require('./_lib/auth-guard');

const BUCKET = 'fotos';
const MAX_BYTES = 4 * 1024 * 1024;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

function cliente() {
    return new S3Client({ forcePathStyle: true, region: process.env.AWS_REGION });
}

module.exports = async function handler(req, res) {
    if (req.method !== 'POST') return enviar(res, 405, { error: 'Método no permitido' });
    const usuario = await exigirSesion(req, res);
    if (!usuario) return;

    try {
        const cuerpo = await leerCuerpo(req);
        const dataUrl = String(cuerpo.data || '');
        const m = dataUrl.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
        if (!m) return enviar(res, 400, { error: 'La imagen no es válida.' });

        const tipo = m[1].toLowerCase();
        const ext = EXT[tipo];
        if (!ext) return enviar(res, 400, { error: 'Formato de imagen no permitido (jpg, png, webp o gif).' });

        const bytes = Buffer.from(m[2], 'base64');
        if (bytes.length > MAX_BYTES) return enviar(res, 413, { error: 'La imagen supera los 4 MB.' });

        const key = 'productos/' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
        await cliente().send(new PutObjectCommand({
            Bucket: BUCKET,
            Key: key,
            Body: bytes,
            ContentType: tipo,
            CacheControl: 'public, max-age=31536000, immutable'
        }));

        const base = String(process.env.AWS_ENDPOINT_URL_S3 || '').replace(/\/+$/, '');
        return enviar(res, 200, { url: base + '/' + BUCKET + '/' + key });
    } catch (e) {
        return enviar(res, 500, { error: 'No se pudo subir la imagen.' });
    }
};
