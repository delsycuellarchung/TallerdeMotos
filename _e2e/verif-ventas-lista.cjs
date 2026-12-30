'use strict';
// Verifica en Chrome headless la lista de productos en Ventas (5 por página + paginador).
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3996;
const DBG = 9495;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

function crearHarness() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script src="vendor\/neon-auth\.bundle\.js"><\/script>\s*/i, '')
        .replace(/<script src="login\/auth-config\.js"><\/script>\s*/i, '')
        .replace(/(src|href)="(app\.js|style\.css|vendor\/|favicon)/g, '$1="../$2');
    fs.writeFileSync(path.join(__dirname, 'ventas-lista-test.html'), src);
}

(async () => {
    crearHarness();
    const srv = spawn(process.execPath, [path.join(__dirname, 'srv.cjs')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT) } });
    await sleep(1500);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.TEMP + '/chrome-verif-ventas', 'about:blank'], { stdio: 'ignore' });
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
    await send('Page.navigate', { url: `http://localhost:${PORT}/_e2e/ventas-lista-test.html` });
    await sleep(3000);
    await ev(`(()=>{ document.querySelectorAll('.swal2-container').forEach(n=>n.remove()); return 1; })()`);
    await ev(`(()=>{
        inventario = Array.from({length:12}, (_,i)=>({
          id:'P'+(i+1), nombre:'Producto '+(i+1), cantidadActual: 10 - i, unidad:'PZA',
          precioCompra: 10, precioVenta: 20 + i, categoria:'Mecánica', ubicacion:'Estante '+(i+1),
          codigo:'78000000000'+(10+i), marca:'NGK', descuento: 2, foto:''
        }));
        render(); irA('ventas'); return 1; })()`);
    await sleep(400);

    const info = await ev(`(()=>({
        items: document.querySelectorAll('#listaProductosVenta .venta-item').length,
        pager: document.querySelector('.pager-count') ? document.querySelector('.pager-count').textContent : '',
        haySelect: !!document.getElementById('selectRepuestoOrden')
    }))()`);
    console.log('ventas:', JSON.stringify(info));
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(__dirname, '../.freepi/screenshots'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/ventas-lista-1.png'), Buffer.from(r.data, 'base64'));

    // Tocar el primer producto y pasar de página.
    await ev(`(()=>{ document.querySelector('#listaProductosVenta .venta-item').click(); return 1; })()`);
    await sleep(300);
    let r2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/ventas-carrito.png'), Buffer.from(r2.data, 'base64'));
    await ev(`(()=>{ cambiarPaginaVenta(2); return 1; })()`);
    await sleep(300);
    const info2 = await ev(`(()=>({
        carrito: [...document.querySelectorAll('#tablaLineasVenta tr')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim()),
        pager: document.querySelector('.pager-count') ? document.querySelector('.pager-count').textContent : '',
        primero: (document.querySelector('#listaProductosVenta .venta-item b')||{}).textContent,
        total: document.getElementById('carritoTotal').textContent
    }))()`);
    console.log('tras toque y página 2:', JSON.stringify(info2));

    // Ventas recientes con los mismos campos.
    await ev(`(()=>{
        ventas = [{ id:'V1', fecha:new Date().toISOString(), tipo:'producto', itemId:'P1', nombre:'Producto 1', unidad:'PZA', cantidad:2, precioUnit:20, descuentoMonto:5, descuentoPct:0, descuentoTipo:'monto', costoUnit:10, total:35, costoTotal:20, cliente:'Juan' }];
        render(); irA('ventas'); return 1; })()`);
    await sleep(400);
    const recientes = await ev(`(()=>{ const t=document.querySelector('#tablaVentas tr'); return t ? [...t.children].slice(0,9).map(td=>td.innerText.trim()) : []; })()`);
    console.log('ventas recientes:', JSON.stringify(recientes));
    const r3 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/ventas-recientes.png'), Buffer.from(r3.data, 'base64'));

    console.log('consola:', consola.length ? consola.join(' | ') : '(sin errores)');
    ws.close(); chrome.kill(); srv.kill();
})();
