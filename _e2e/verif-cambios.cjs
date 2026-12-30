'use strict';
// Verifica en Chrome headless: trabajos (sin reparto ni venta vinculada),
// carrito con descuento por producto (un ítem) y proforma con descuento por fila.
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3997;
const DBG = 9494;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((res, rej) => http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

function crearHarness() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
        .replace(/<script src="vendor\/neon-auth\.bundle\.js"><\/script>\s*/i, '')
        .replace(/<script src="login\/auth-config\.js"><\/script>\s*/i, '')
        .replace(/(src|href)="(app\.js|style\.css|vendor\/|favicon)/g, '$1="../$2');
    fs.writeFileSync(path.join(__dirname, 'cambios-test.html'), src);
}

(async () => {
    crearHarness();
    const srv = spawn(process.execPath, [path.join(__dirname, 'srv.cjs')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT) } });
    await sleep(1500);
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.TEMP + '/chrome-verif-cambios', 'about:blank'], { stdio: 'ignore' });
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
    await send('Page.navigate', { url: `http://localhost:${PORT}/_e2e/cambios-test.html` });
    await sleep(3000);
    await ev(`(()=>{ document.querySelectorAll('.swal2-container').forEach(n=>n.remove()); return 1; })()`);
    await ev(`(()=>{
        inventario = [
          {id:'P1',nombre:'Bujía NGK CR8E',cantidadActual:12,unidad:'PZA',precioCompra:18,precioVenta:30,categoria:'Mecánica',ubicacion:'Estante A1',codigo:'7591234567890',marca:'NGK',foto:''},
          {id:'P2',nombre:'Aceite Yamalube 20W50',cantidadActual:4,unidad:'Litros',precioCompra:30,precioVenta:45,categoria:'Mecánica',ubicacion:'Caja B',codigo:'2064426091095',marca:'Yamaha',foto:''}
        ];
        servicios = [{id:'SERV-1',nombre:'Cambio de aceite',precio:40}];
        trabajadores = [{id:'EMP-1',nombre:'Luis'},{id:'EMP-2',nombre:'Ana'}];
        trabajos = [{id:'JOB-1',fecha:new Date().toISOString(),empleado:'Luis',descripcion:'Rectificado',costo:100,estado:'Adelanto',pctTrabajador:30}];
        render(); irA('trabajos'); return 1; })()`);
    await sleep(400);
    const trabajosInfo = await ev(`(()=>({
        reparto: !!document.querySelector('.reparto'),
        ventaSel: !!document.getElementById('trabVenta'),
        empleados: [...document.querySelectorAll('#trabEmpleado option')].map(o=>o.textContent),
        estados: [...document.querySelectorAll('#trabEstado option')].map(o=>o.value)
    }))()`);
    console.log('trabajos:', JSON.stringify(trabajosInfo));

    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    let r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.join(__dirname, '../.freepi/screenshots'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/trabajos-form.png'), Buffer.from(r.data, 'base64'));

    // Ventas: un producto en el carrito, con descuento exacto en su fila.
    await ev(`(()=>{ irA('ventas'); agregarProductoACarrito(inventario[0]); cambiarDescuentoLineaVenta(0, 5); return 1; })()`);
    await sleep(400);
    const ventasInfo = await ev(`(()=>({
        descFila: !!document.querySelector('#tablaLineasVenta .cart-desc'),
        descTotalVisible: document.getElementById('carritoDescWrap').style.display !== 'none',
        total: document.getElementById('carritoTotal').textContent,
        estado: document.getElementById('scanEstado').textContent
    }))()`);
    console.log('ventas 1 ítem:', JSON.stringify(ventasInfo));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/ventas-desc-1.png'), Buffer.from(r.data, 'base64'));

    await ev(`(()=>{ agregarProductoACarrito(inventario[1]); document.getElementById('carritoDescuento').value = 10; renderLineasVenta(); return 1; })()`);
    await sleep(300);
    const ventasInfo2 = await ev(`(()=>({
        descFila: !!document.querySelector('#tablaLineasVenta .cart-desc'),
        descTotalVisible: document.getElementById('carritoDescWrap').style.display !== 'none',
        total: document.getElementById('carritoTotal').textContent
    }))()`);
    console.log('ventas 2 ítems:', JSON.stringify(ventasInfo2));

    // Proformas: un producto con descuento en la fila.
    await ev(`(()=>{ irA('proformas'); agregarProductoAProforma(inventario[0]); cambiarDescuentoLineaProforma(0, 5); return 1; })()`);
    await sleep(400);
    const pfInfo = await ev(`(()=>({
        descFila: !!document.querySelector('#tablaLineasProforma .pf-desc'),
        total: document.getElementById('pfTotal').textContent,
        estado: document.getElementById('pfScanEstado').textContent
    }))()`);
    console.log('proforma 1 ítem:', JSON.stringify(pfInfo));
    r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, '../.freepi/screenshots/proforma-desc-1.png'), Buffer.from(r.data, 'base64'));

    console.log('consola:', consola.length ? consola.join(' | ') : '(sin errores)');
    ws.close(); chrome.kill(); srv.kill();
})();
