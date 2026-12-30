'use strict';
// Verifica en Chrome headless el formulario de producto: campos e importe.
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3994;
const DBG = 9497;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

function crearHarness() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script src="vendor\/neon-auth\.bundle\.js"><\/script>\s*/i, '')
        .replace(/<script src="login\/auth-config\.js"><\/script>\s*/i, '')
        .replace(/(src|href)="(app\.js|style\.css|vendor\/|favicon)/g, '$1="../$2');
    fs.writeFileSync(path.join(__dirname, 'producto-form-test.html'), src);
}

(async () => {
    crearHarness();
    const srv = spawn(process.execPath, [path.join(__dirname, 'srv.cjs')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT) } });
    await sleep(1500);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.TEMP + '/chrome-verif-prodform', 'about:blank'], { stdio: 'ignore' });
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
    await send('Page.navigate', { url: `http://localhost:${PORT}/_e2e/producto-form-test.html` });
    await sleep(3000);
    await ev('(() => { document.querySelectorAll(".swal2-container").forEach(n => n.remove()); irA("inventario"); cambiarTab("productos"); return 1; })()');
    await sleep(400);
    await ev('(() => { document.getElementById("nombreRepuesto").value = "Bujía de prueba"; document.getElementById("cantidadActual").value = "4"; document.getElementById("precioCompra").value = "10"; document.getElementById("precioVenta").value = "25"; document.getElementById("marcaRepuesto").value = "NGK"; document.getElementById("codigoInternoRepuesto").value = "REP-1"; document.getElementById("ubicacionRepuesto").value = "Estante A"; calcMargenForm(); return 1; })()');
    await sleep(300);
    const info = await ev('(()=>({ margen: document.getElementById("margenForm").textContent, costo: document.getElementById("importeCosto").value, descuento: document.getElementById("descuentoProducto").value, importe: document.getElementById("importeVenta").value }))()');
    console.log('formulario producto:', JSON.stringify(info));
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(__dirname, '../.freepi/screenshots'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/producto-form.png'), Buffer.from(r.data, 'base64'));
    console.log('consola:', consola.length ? consola.join(' | ') : '(sin errores)');
    ws.close(); chrome.kill(); srv.kill();
})();
