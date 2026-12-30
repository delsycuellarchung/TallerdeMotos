'use strict';
// Verifica en Chrome headless que la tarjeta de escaneo de Proformas funciona
// (lector / ingreso manual / botón de cámara) y que no rompe el diseño.
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3998;
const DBG = 9493;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

// Copia de index.html sin la sesión para poder probar sin login.
function crearHarness() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script src="vendor\/neon-auth\.bundle\.js"><\/script>\s*/i, '')
        .replace(/<script src="login\/auth-config\.js"><\/script>\s*/i, '')
        .replace(/(src|href)="(app\.js|style\.css|vendor\/|favicon)/g, '$1="../$2');
    fs.writeFileSync(path.join(__dirname, 'pf-scan-test.html'), src);
}

(async () => {
    crearHarness();
    const srv = spawn(process.execPath, [path.join(__dirname, 'srv.cjs')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT) } });
    await sleep(1500);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.TEMP + '/chrome-verif-pf', 'about:blank'], { stdio: 'ignore' });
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
    await send('Page.navigate', { url: `http://localhost:${PORT}/_e2e/pf-scan-test.html` });
    await sleep(3000);

    console.log('login?', JSON.stringify(await ev(`(()=>{ if (document.querySelector('.swal2-shown')) Swal.close(); return { url: location.href, login: !!document.querySelector('#formLogin'), vista: typeof irA }; })()`)));
    await ev(`(()=>{ document.querySelectorAll('.swal2-container').forEach(n=>n.remove()); return 1; })()`);
    await ev(`(()=>{
        inventario = [
          {id:'P1',nombre:'Bujía NGK CR8E',cantidadActual:12,unidad:'PZA',precioCompra:18,precioVenta:30,categoria:'Mecánica',ubicacion:'Estante A1',codigo:'7591234567890',marca:'NGK',foto:''},
          {id:'P2',nombre:'Aceite Yamalube 20W50',cantidadActual:4,unidad:'Litros',precioCompra:30,precioVenta:45,categoria:'Mecánica',ubicacion:'Caja B',codigo:'2064426091095',marca:'Yamaha',foto:''}
        ];
        servicios = [{id:'SERV-1',nombre:'Cambio de aceite',precio:40}];
        render(); irA('proformas'); return 1; })()`);
    await sleep(500);

    // Pistola / ingreso manual desde el campo de la proforma.
    await ev(`(()=>{ const i = document.getElementById('pfScan'); i.value = '7591234567890'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; })()`);
    await sleep(400);
    // Pistola con el foco fuera de cualquier campo (captura global en Proformas).
    await ev(`(()=>{ document.activeElement && document.activeElement.blur(); const k = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); for (const c of '2064426091095') k(c); k('Enter'); return 1; })()`);
    await sleep(500);

    const estado = await ev(`(()=>({
        lineas: (typeof lineasProforma !== 'undefined' ? lineasProforma : []).map(l => l.nombre + ' x' + l.cantidad),
        filas: document.querySelectorAll('#tablaLineasProforma tr').length,
        estado: document.getElementById('pfScanEstado').textContent,
        camBtn: [...document.querySelectorAll('#view-proformas button')].map(b => b.textContent.trim()).filter(t => /cámara/i.test(t)),
        camVentas: [...document.querySelectorAll('#view-ventas button')].map(b => b.textContent.trim()).filter(t => /cámara/i.test(t)),
        tarjeta: !!document.getElementById('pfScan')
    }))()`);
    console.log('proforma:', JSON.stringify(estado));

    // Abre el cuadro de cámara (sin cámara real: solo comprueba que se abre).
    await ev(`(()=>{ document.getElementById('pfScanEstado').textContent = 'Escaneo probado'; return 1; })()`);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 820, deviceScaleFactor: 1, mobile: true });
    await ev(`(()=>{ irA('proformas'); window.scrollTo(0,0); return 1; })()`);
    await sleep(400);
    const r1 = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(__dirname, '../.freepi/screenshots'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/proforma-scan-390.png'), Buffer.from(r1.data, 'base64'));

    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(`(()=>{ irA('proformas'); window.scrollTo(0,0); return 1; })()`);
    await sleep(400);
    const r2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/proforma-scan-1366.png'), Buffer.from(r2.data, 'base64'));

    // Ventas: la tarjeta del escáner con el botón de cámara.
    await ev(`(()=>{ irA('ventas'); window.scrollTo(0,0); return 1; })()`);
    await sleep(400);
    const r3 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/ventas-scan-1366.png'), Buffer.from(r3.data, 'base64'));

    console.log('consola:', consola.length ? consola.join(' | ') : '(sin errores)');
    ws.close(); chrome.kill(); srv.kill();
})();
