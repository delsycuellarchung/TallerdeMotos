'use strict';
// Verifica en Chrome headless que la foto del producto se guarda y se muestra.
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3993;
const DBG = 9498;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

function crearHarness() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script src="vendor\/neon-auth\.bundle\.js"><\/script>\s*/i, '')
        .replace(/<script src="login\/auth-config\.js"><\/script>\s*/i, '')
        .replace(/(src|href)="(app\.js|style\.css|vendor\/|favicon)/g, '$1="../$2');
    fs.writeFileSync(path.join(__dirname, 'foto-producto-test.html'), src);
}

(async () => {
    crearHarness();
    const srv = spawn(process.execPath, [path.join(__dirname, 'srv.cjs')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT) } });
    await sleep(1500);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.TEMP + '/chrome-verif-foto', 'about:blank'], { stdio: 'ignore' });
    let wsUrl = null;
    for (let i = 0; i < 40 && !wsUrl; i++) {
        await sleep(500);
        try { const l = await getJSON(`http://127.0.0.1:${DBG}/json/list`); const pg = l.find(x => x.type === 'page'); if (pg) wsUrl = pg.webSocketDebuggerUrl; } catch {}
    }
    const ws = new WebSocket(wsUrl);
    let id = 0; const pend = new Map(); const consola = [];
    ws.addEventListener('message', e => {
        const m = JSON.parse(e.data);
        if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
        if (m.method === 'Runtime.exceptionThrown') consola.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    });
    await new Promise(r => ws.addEventListener('open', r));
    const send = (method, params = {}) => new Promise(res => { const mid = ++id; pend.set(mid, m => res(m.result ?? m)); ws.send(JSON.stringify({ id: mid, method, params })); });
    const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { error: r.exceptionDetails.exception?.description }; return { value: r.result?.value }; };

    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.navigate', { url: `http://localhost:${PORT}/_e2e/foto-producto-test.html` });
    await sleep(3000);
    await ev('(() => { document.querySelectorAll(".swal2-container").forEach(n => n.remove()); irA("inventario"); cambiarTab("productos"); return 1; })()');
    await sleep(400);

    // Simula elegir una imagen (PNG 60x60 azul) en el input de foto.
    const paso1 = await ev(`(async () => {
        const c = document.createElement('canvas'); c.width = 60; c.height = 60;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#2f7ae5'; ctx.fillRect(0, 0, 60, 60);
        const blob = await new Promise(res => c.toBlob(res, 'image/png'));
        const file = new File([blob], 'foto.png', { type: 'image/png' });
        const dt = new DataTransfer(); dt.items.add(file);
        const inp = document.getElementById('fotoRepuesto');
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(res => setTimeout(res, 1200));
        return { fotoTempLargo: fotoTemp ? fotoTemp.length : 0, preview: document.getElementById('fotoPreview').style.backgroundImage.slice(0, 40) };
    })()`);
    console.log('tras elegir foto:', JSON.stringify(paso1));

    await ev(`(() => {
        document.getElementById('nombreRepuesto').value = 'Producto con foto';
        document.getElementById('cantidadActual').value = '3';
        document.getElementById('unidadRepuesto').value = 'PZA';
        document.getElementById('precioCompra').value = '10';
        document.getElementById('precioVenta').value = '25';
        document.getElementById('ubicacionRepuesto').value = 'Estante A';
        document.getElementById('codigoRepuesto').value = '7800000000999';
        document.querySelector('#btnGuardarProducto').click();
        return 1; })()`);
    await sleep(2000);

    const paso2 = await ev(`(() => {
        const p = inventario[0] || {};
        const f = String(p.foto || '');
        const card = document.querySelector('#listaInventario .item-card');
        const thumb = card ? card.querySelector('.item-thumb') : null;
        return { producto: p.nombre || null, fotoLargo: f.length, fotoInicio: f.slice(0, 40),
                 tieneHasFoto: card ? card.querySelector('.item-thumb').classList.contains('has-foto') : null,
                 imgSrc: card && card.querySelector('.item-thumb img') ? card.querySelector('.item-thumb img').getAttribute('src').slice(0, 40) : null,
                 imgCargando: card && card.querySelector('.item-thumb img') ? card.querySelector('.item-thumb img').naturalWidth : null };
    })()`);
    console.log('producto guardado:', JSON.stringify(paso2));
    await ev('(() => { const c = document.querySelector("#listaInventario .item-card"); if (c) c.scrollIntoView(); return 1; })()');
    await sleep(400);

    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(__dirname, '../.freepi/screenshots'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/foto-producto.png'), Buffer.from(r.data, 'base64'));

    console.log('consola:', consola.length ? consola.join(' | ') : '(sin errores)');
    ws.close(); chrome.kill(); srv.kill();
})();
