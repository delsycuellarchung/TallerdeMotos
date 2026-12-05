'use strict';

/* =====================================================
   SISTEMA DE GESTIÓN INTEGRAL - TALLER DE MOTOS
   ===================================================== */

// ---------- Claves de almacenamiento ----------
const K = {
    inv: 'inventarioMotos',
    serv: 'serviciosMotos',
    ventas: 'ventasMotos',
    gastos: 'gastosMotos',
    trab: 'trabajosEmpleados',
    trabajadores: 'trabajadoresMotos',
    hist: 'historialMotosV2',
    prof: 'proformasMotos',
    cfg: 'configMotos'
};

// ---------- Utilidades ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
const bs = n => 'Bs ' + (Number(n) || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Las ventas viejas se guardaron con new Date().toLocaleString(), que en español
// genera algo como "2/12/2026, 1:09:30 p. m." y new Date() NO lo puede interpretar.
// parseFecha() lee ese formato a mano (día/mes/año + hora 12h) y evita "Invalid Date".
function parseFecha(val) {
    if (val instanceof Date) return isNaN(val) ? null : val;
    if (typeof val === 'number') { const d = new Date(val); return isNaN(d) ? null : d; }
    if (typeof val !== 'string') return null;
    const s = val.trim();
    if (!s || /^invalid date$/i.test(s)) return null;
    // Fecha sin hora (YYYY-MM-DD): interpretarla como fecha LOCAL, no UTC,
    // para que no se corra un día en zonas horarias negativas como Bolivia.
    const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymd) {
        const y = +ymd[1], mo = +ymd[2], da = +ymd[3];
        const d = new Date(y, mo - 1, da);
        return (d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === da) ? d : null;
    }
    const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?)?$/i);
    if (m) {
        const dd = +m[1], mm = +m[2];
        let yy = +m[3]; if (yy < 100) yy += 2000;
        let h = +(m[4] || 0);
        if (m[7]) { const pm = m[7].toLowerCase() === 'p'; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
        const d = new Date(yy, mm - 1, dd, h, +(m[5] || 0), +(m[6] || 0));
        return (d.getFullYear() === yy && d.getMonth() === mm - 1 && d.getDate() === dd) ? d : null;
    }
    const d = new Date(s);
    return isNaN(d) ? null : d;
}
const fmtFecha = val => { const d = parseFecha(val); return d ? d.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }) : '—'; };
const fmtDia = val => { const d = parseFecha(val); return d ? d.toLocaleDateString('es-BO', { dateStyle: 'short' }) : '—'; };
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const pad = (n, l) => String(n).padStart(l, '0');
const ic = (n, c = '') => `<svg class="ic ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const sum = (arr, fn) => arr.reduce((t, x) => t + fn(x), 0);

function load(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? def; } catch { return def; }
}
function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); }
    catch {
        Swal.fire({ icon: 'error', title: 'Almacenamiento lleno', text: 'No se pudo guardar. Elimine fotos pesadas o exporte sus datos.' });
    }
}
function toast(icon, title) {
    Swal.fire({ icon, title, toast: true, position: 'top-end', timer: 1800, showConfirmButton: false, timerProgressBar: true });
}
async function confirmar(titulo, texto) {
    const r = await Swal.fire({ icon: 'warning', title: titulo, text: texto, showCancelButton: true, confirmButtonText: 'Sí, continuar', cancelButtonText: 'Cancelar', confirmButtonColor: '#0b1f3a' });
    return r.isConfirmed;
}

// ---------- Acceso del administrador (único usuario) ----------
// Credenciales FIJAS del administrador. Cambiá estos valores si querés otro usuario o clave.
// Ojo: al no haber servidor, estas credenciales quedan visibles en app.js; es una pantalla de bloqueo, no seguridad real.
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'admin123';
const AUTH_SESSION = 'motosAdminSession';

function initAuth() {
    if (localStorage.getItem(AUTH_SESSION) === 'ok') { unlockApp(); return; }
    const app = document.querySelector('.app');
    if (app) app.inert = true;
    $('loginError').textContent = '';
    $('loginUser').value = '';
    $('loginPass').value = '';
    $('loginScreen').hidden = false;
    setTimeout(() => $('loginUser').focus(), 60);
}
function intentarLogin(e) {
    e.preventDefault();
    const err = $('loginError');
    err.textContent = '';
    const user = $('loginUser').value.trim();
    const pass = $('loginPass').value;
    if (user === ADMIN_USER && pass === ADMIN_PASS) { unlockApp(); return; }
    err.textContent = 'Usuario o contraseña incorrectos.';
    $('loginPass').value = '';
    $('loginPass').focus();
}
function unlockApp() {
    localStorage.setItem(AUTH_SESSION, 'ok');
    const app = document.querySelector('.app');
    if (app) app.inert = false;
    $('loginScreen').hidden = true;
    render();
}
async function cerrarSesion() {
    if (!await confirmar('¿Cerrar sesión?', 'Se volverá a pedir usuario y contraseña para entrar.')) return;
    localStorage.removeItem(AUTH_SESSION);
    location.reload();
}

// ---------- Estado ----------
let inventario = load(K.inv, []).map(p => ({
    ...p,
    precioCompra: p.precioCompra ?? p.precio ?? 0,
    precioVenta: p.precioVenta ?? p.precio ?? 0,
    codigo: p.codigo || '',
    foto: p.foto || '',
    ubicacion: p.ubicacion || 'Sin asignar',
    categoria: p.categoria || 'Mecánica',
    unidad: p.unidad || 'u.'
}));
let servicios = load(K.serv, []);
let ventas = load(K.ventas, []);
let gastos = load(K.gastos, []);
let trabajos = load(K.trab, []);
let trabajadores = load(K.trabajadores, []);
let historial = load(K.hist, []);
let proformas = load(K.prof, []);
let cfg = Object.assign({ nombre: 'Taller de Motos', direccion: '', telefono: '', nit: '', proformaN: 0 }, load(K.cfg, {}));

// Lista maestra de empleados. Si no existe todavía, se arma con los nombres
// que ya aparecen en los trabajos cargados (datos de versiones anteriores).
trabajadores = (Array.isArray(trabajadores) ? trabajadores : [])
    .map(t => ({ id: t.id || uid('EMP'), nombre: String(t.nombre || '').trim() }))
    .filter(t => t.nombre);
{
    const vistos = new Set(trabajadores.map(t => t.nombre.toLowerCase()));
    let cambio = false;
    trabajos.forEach(j => {
        const n = String(j.empleado || '').trim();
        if (n && !vistos.has(n.toLowerCase())) {
            vistos.add(n.toLowerCase());
            trabajadores.push({ id: uid('EMP'), nombre: n });
            cambio = true;
        }
    });
    if (cambio || !load(K.trabajadores, null)) save(K.trabajadores, trabajadores);
}

let vistaActual = 'panel';
let tabActual = 'productos';
let verSoloFaltantes = false;
let fotoTemp = '';
let editandoId = null;
let lineasProforma = [];
let scanner = null;
let escaneoBloqueado = false;

const TITULOS = {
    panel: 'Panel general', inventario: 'Inventario y catálogo', ventas: 'Ventas',
    gastos: 'Control de gastos', trabajos: 'Trabajos de empleados', proformas: 'Proformas', historial: 'Historial de movimientos'
};
const STOCK_BAJO = 3;
const ICONO_CAT = { 'Mecánica': 'settings', 'Pintura': 'paint', 'Rectificado': 'ruler' };

// ---------- Inicio ----------
document.addEventListener('DOMContentLoaded', () => {
    $('gastoFecha').value = hoyISO();
    $('fechaHoy').textContent = new Date().toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    cargarDatosTaller();
    $('inputBarra').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); enviarCodigoManual(); } });
    $('loginForm').addEventListener('submit', intentarLogin);
    initAuth();
});

function irA(vista) {
    vistaActual = vista;
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + vista));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === vista));
    $('tituloVista').textContent = TITULOS[vista];
    if (vista !== 'ventas') detenerCamara();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (vista === 'ventas') setTimeout(() => $('inputBarra').focus(), 150);
}

function persistir() {
    save(K.inv, inventario); save(K.serv, servicios); save(K.ventas, ventas); save(K.gastos, gastos);
    save(K.trab, trabajos); save(K.trabajadores, trabajadores); save(K.hist, historial); save(K.prof, proformas); save(K.cfg, cfg);
}

function mov(tipo, detalle, monto = null) {
    historial.unshift({ id: uid('H'), fecha: new Date().toISOString(), tipo, detalle, monto });
    if (historial.length > 600) historial.length = 600;
}

function render() {
    $('brandNombre').textContent = cfg.nombre;
    renderPanel();
    renderGraficoSemana();
    renderInventario();
    renderSelectores();
    renderVentas();
    renderGastos();
    renderTrabajos();
    renderLineasProforma();
    renderProformas();
    renderHistorial();
}

// =====================================================
// PANEL GENERAL
// =====================================================
function renderPanel() {
    const valorCompra = sum(inventario, p => p.cantidadActual * p.precioCompra);
    const valorVenta = sum(inventario, p => p.cantidadActual * p.precioVenta);
    const ganancia = valorVenta - valorCompra;
    const margen = valorVenta > 0 ? (ganancia / valorVenta) * 100 : 0;

    const totalGastos = sum(gastos, g => g.monto);
    const ventasProd = sum(ventas, v => v.total);
    const costoVendido = sum(ventas, v => v.costoTotal);
    const manoObra = sum(trabajos.filter(t => t.estado === 'Pagado'), t => t.costo);
    const ingresos = ventasProd + manoObra;
    const utilidad = ingresos - costoVendido - totalGastos;

    const hayInv = inventario.length > 0;
    const hayIngresos = ventas.length > 0 || trabajos.some(t => t.estado === 'Pagado');
    const hayGastos = gastos.length > 0;
    const hayOps = hayIngresos || hayGastos;
    const dash = '—';
    $('kpiCompra').textContent = hayInv ? bs(valorCompra) : dash;
    $('kpiVenta').textContent = hayInv ? bs(valorVenta) : dash;
    $('kpiGanancia').textContent = hayInv ? bs(ganancia) : dash;
    $('kpiMargen').textContent = hayInv ? `Margen sobre venta: ${margen.toFixed(1)}%` : '';
    $('kpiGastos').textContent = hayGastos ? bs(totalGastos) : dash;
    $('kpiGastosNota').textContent = hayGastos ? `${gastos.length} registro(s)` : '';
    $('kpiVentas').textContent = hayIngresos ? bs(ingresos) : dash;
    $('kpiVentasNota').textContent = hayIngresos ? `${ventas.length} venta(s) · mano de obra cobrada: ${bs(manoObra)}` : '';
    $('kpiUtilidad').textContent = hayOps ? bs(utilidad) : dash;
    $('kpiCosto').textContent = hayOps ? bs(costoVendido) : dash;
    $('heroIngresos').textContent = hayOps ? bs(ingresos) : dash;
    $('heroCard').classList.toggle('neg', utilidad < 0);

    const pCosto = valorVenta > 0 ? (valorCompra / valorVenta) * 100 : 0;
    const pGan = valorVenta > 0 ? 100 - pCosto : 0;
    const C = 2 * Math.PI * 54, gap = (pCosto > 0 && pGan > 0) ? 2 : 0;
    const lc = Math.max(0, (pCosto / 100) * C - gap), lg = Math.max(0, (pGan / 100) * C - gap);
    $('donutCosto').style.strokeDasharray = `${lc} ${C - lc}`;
    $('donutGan').style.strokeDasharray = `${lg} ${C - lg}`;
    $('donutGan').style.strokeDashoffset = -((pCosto / 100) * C);
    $('donutPct').textContent = valorVenta > 0 ? pGan.toFixed(0) + '%' : dash;
    $('barCostoLbl').textContent = valorVenta > 0 ? pCosto.toFixed(1) + '%' : dash;
    $('barGananciaLbl').textContent = valorVenta > 0 ? pGan.toFixed(1) + '%' : dash;

    const bajos = inventario.filter(p => p.cantidadActual <= STOCK_BAJO);
    $('statUnidades').textContent = hayInv ? sum(inventario, p => p.cantidadActual).toLocaleString('es-BO', { maximumFractionDigits: 2 }) : dash;
    $('statRefs').textContent = hayInv ? inventario.length : dash;
    $('statBajo').textContent = hayInv ? bajos.length : dash;
    $('statTrabPend').textContent = trabajos.length ? trabajos.filter(t => t.estado === 'Pendiente').length : dash;

    $('listaAlertas').innerHTML = bajos.length
        ? bajos.map(p => `<div class="plain-row"><span><b>${esc(p.nombre)}</b><br><small style="color:var(--muted)">${esc(p.categoria)} · ${esc(p.ubicacion)}</small></span><span class="badge ${p.cantidadActual === 0 ? 'b-cancelado' : 'b-pendiente'}">${p.cantidadActual} ${esc(p.unidad)}</span></div>`).join('')
        : `<div class="plain-empty">${ic('check', 'lg')}Todo el inventario tiene stock suficiente.</div>`;

    $('listaUltimos').innerHTML = historial.length
        ? historial.slice(0, 6).map(h => `<div class="plain-row"><span><span class="badge b-${h.tipo}">${esc(h.tipo)}</span> &nbsp;${esc(h.detalle)}</span><span class="date-cell">${fmtFecha(h.fecha)}</span></div>`).join('')
        : '<div class="plain-empty">Aún no hay movimientos.</div>';
}

// =====================================================
// INVENTARIO · PRODUCTOS
// =====================================================
// ---------- Gráfico: ventas de los últimos 7 días (valores siempre visibles) ----------
function renderGraficoSemana() {
    const cont = $('chartSemana');
    if (!ventas.length) {
        cont.innerHTML = `<div class="plain-empty">${ic('bars', 'lg')}El gráfico aparecerá cuando registre la primera venta.</div>`;
        return;
    }
    const dias = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
        dias.push({ d, key: d.toDateString(), total: 0, n: 0, hoy: i === 0 });
    }
    ventas.forEach(v => {
        const f = parseFecha(v.fecha);
        if (!f) return;
        const dia = dias.find(x => x.key === f.toDateString());
        if (dia) { dia.total += v.total; dia.n++; }
    });
    const max = Math.max(...dias.map(d => d.total));
    const base = max > 0 ? max : 100;

    const mag = Math.pow(10, Math.floor(Math.log10(base)));
    const yMax = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= base);
    const W = 560, H = 240, pl = 52, pr = 8, pt = 28, pb = 32;
    const iw = W - pl - pr, ih = H - pt - pb, col = iw / 7, bw = Math.min(34, col * 0.5);
    const y = v => pt + ih - (v / yMax) * ih;
    const fmtK = n => n >= 1000 ? (n / 1000).toLocaleString('es-BO', { maximumFractionDigits: 1 }) + ' mil' : String(n);
    const fmtV = n => n.toLocaleString('es-BO', { maximumFractionDigits: 0 });
    const barPath = (x, yy, w, h, r) => { r = Math.min(r, h, w / 2); return `M${x},${yy + h} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + w - r} Q${x + w},${yy} ${x + w},${yy + r} V${yy + h} Z`; };

    let g = '';
    [0, yMax / 2, yMax].forEach(t => {
        g += `<line class="grid-line" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-text" x="${pl - 8}" y="${y(t) + 4}" text-anchor="end">${fmtK(t)}</text>`;
    });
    dias.forEach((d, i) => {
        const cx = pl + col * i + col / 2, x = cx - bw / 2;
        const h = (d.total / yMax) * ih, top = y(d.total);
        const etiqueta = d.hoy ? 'Hoy' : d.d.toLocaleDateString('es-BO', { weekday: 'short', day: 'numeric' });
        g += h > 0
            ? `<path class="bar ${d.hoy ? 'bar-today' : ''}" d="${barPath(x, top, bw, h, 4)}"><title>${esc(etiqueta)}: ${bs(d.total)}</title></path>`
            : `<rect class="bar" x="${x}" y="${y(0) - 2}" width="${bw}" height="2" rx="1" style="opacity:.35"/>`;
        g += `<text class="val-text" x="${cx}" y="${top - 7}" text-anchor="middle">${fmtV(d.total)}</text>`;
        g += `<text class="axis-text" x="${cx}" y="${H - 10}" text-anchor="middle">${esc(etiqueta)}</text>`;
    });

    cont.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ventas de los últimos 7 días en bolivianos: ${dias.map(d => d.d.toLocaleDateString('es-BO') + ' ' + bs(d.total)).join(', ')}">${g}</svg>`;
}

function cambiarTab(tab) {
    tabActual = tab;
    $('tabRepuestos').classList.toggle('active', tab === 'productos');
    $('tabServicios').classList.toggle('active', tab === 'servicios');
    renderInventario();
}

function calcMargenForm() {
    const c = num($('precioCompra').value), v = num($('precioVenta').value);
    const el = $('margenForm');
    if (!v) { el.textContent = 'Margen de ganancia: —'; el.classList.remove('neg'); return; }
    const g = v - c, m = (g / v) * 100;
    el.textContent = `Ganancia por unidad: ${bs(g)} · Margen: ${m.toFixed(1)}%`;
    el.classList.toggle('neg', g < 0);
}

function generarCodigo() {
    let c;
    do { c = 'TM' + Date.now().toString().slice(-8) + Math.floor(Math.random() * 90 + 10); }
    while (inventario.some(p => p.codigo === c));
    return c;
}
function generarCodigoForm() { $('codigoRepuesto').value = generarCodigo(); }

function comprimirImagen(file, max = 360) {
    return new Promise(resolve => {
        const r = new FileReader();
        r.onload = e => {
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, max / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.72));
            };
            img.src = e.target.result;
        };
        r.readAsDataURL(file);
    });
}
async function cargarFoto(input) {
    const f = input.files[0]; if (!f) return;
    fotoTemp = await comprimirImagen(f);
    pintarFotoForm();
    input.value = '';
}
function quitarFoto() { fotoTemp = ''; pintarFotoForm(); }
function pintarFotoForm() {
    const box = $('fotoPreview');
    box.style.backgroundImage = fotoTemp ? `url(${fotoTemp})` : '';
    box.classList.toggle('has-img', !!fotoTemp);
}

function limpiarFormProducto() {
    ['nombreRepuesto', 'codigoRepuesto', 'cantidadActual', 'precioCompra', 'precioVenta', 'ubicacionRepuesto'].forEach(i => $(i).value = '');
    fotoTemp = ''; editandoId = null;
    pintarFotoForm(); calcMargenForm();
    $('tituloFormProducto').textContent = 'Nuevo producto';
    $('btnGuardarProducto').innerHTML = ic('check') + 'Guardar producto';
    $('btnCancelarEdicion').style.display = 'none';
}
function cancelarEdicion() { limpiarFormProducto(); }

function agregarRepuesto() {
    const nombre = $('nombreRepuesto').value.trim();
    const cantidad = parseFloat($('cantidadActual').value);
    const unidad = $('unidadRepuesto').value;
    const categoria = $('categoriaRepuesto').value;
    const precioCompra = Math.max(0, num($('precioCompra').value));
    const precioVenta = Math.max(0, num($('precioVenta').value));
    const ubicacion = $('ubicacionRepuesto').value.trim() || 'Sin asignar';
    const codigo = $('codigoRepuesto').value.trim();

    if (!nombre || isNaN(cantidad) || cantidad < 0 || (!editandoId && cantidad <= 0)) {
        Swal.fire({ icon: 'error', title: 'Datos incompletos', text: 'El nombre y la cantidad son obligatorios.' }); return;
    }
    if (precioVenta > 0 && precioVenta < precioCompra) {
        Swal.fire({ icon: 'info', title: 'Atención', text: 'El precio de venta es menor al de compra; se registrará con pérdida.', timer: 2500, showConfirmButton: false });
    }
    if (codigo && inventario.some(p => p.codigo.toLowerCase() === codigo.toLowerCase() && p.id !== editandoId)) {
        Swal.fire({ icon: 'error', title: 'Código duplicado', text: 'Ya existe otro producto con ese código de barras.' }); return;
    }

    if (editandoId) {
        const p = inventario.find(x => x.id === editandoId);
        Object.assign(p, { nombre, cantidadActual: cantidad, unidad, categoria, precioCompra, precioVenta, ubicacion, codigo, foto: fotoTemp });
        mov('stock', `Edición de producto "${nombre}" (stock: ${cantidad} ${unidad})`);
        toast('success', 'Producto actualizado');
    } else {
        const existente = inventario.find(r => r.nombre.toLowerCase() === nombre.toLowerCase());
        if (existente) {
            existente.cantidadActual += cantidad;
            existente.unidad = unidad;
            if (precioCompra > 0) existente.precioCompra = precioCompra;
            if (precioVenta > 0) existente.precioVenta = precioVenta;
            if (ubicacion !== 'Sin asignar') existente.ubicacion = ubicacion;
            if (codigo) existente.codigo = codigo;
            if (fotoTemp) existente.foto = fotoTemp;
            mov('stock', `Abastecimiento: +${cantidad} ${unidad} a "${existente.nombre}"`, cantidad * existente.precioCompra);
            toast('success', `${existente.nombre}: ${existente.cantidadActual} ${unidad}`);
        } else {
            inventario.push({ id: uid('PROD'), nombre, cantidadActual: cantidad, unidad, precioCompra, precioVenta, categoria, ubicacion, codigo: codigo || generarCodigo(), foto: fotoTemp });
            mov('stock', `Nuevo producto "${nombre}" · ${cantidad} ${unidad} · ${categoria}`, cantidad * precioCompra);
            toast('success', 'Producto registrado');
        }
    }
    persistir(); limpiarFormProducto(); render();
}

function editarProducto(id) {
    const p = inventario.find(x => x.id === id); if (!p) return;
    editandoId = id; fotoTemp = p.foto || '';
    $('nombreRepuesto').value = p.nombre; $('codigoRepuesto').value = p.codigo;
    $('cantidadActual').value = p.cantidadActual; $('unidadRepuesto').value = p.unidad;
    $('precioCompra').value = p.precioCompra; $('precioVenta').value = p.precioVenta;
    $('categoriaRepuesto').value = p.categoria; $('ubicacionRepuesto').value = p.ubicacion === 'Sin asignar' ? '' : p.ubicacion;
    pintarFotoForm(); calcMargenForm();
    $('tituloFormProducto').textContent = 'Editando producto';
    $('btnGuardarProducto').innerHTML = ic('check') + 'Actualizar producto';
    $('btnCancelarEdicion').style.display = '';
    $('cardProducto').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function eliminarRepuesto(id) {
    const p = inventario.find(x => x.id === id); if (!p) return;
    if (!await confirmar('¿Eliminar producto?', `Se eliminará "${p.nombre}" del inventario.`)) return;
    inventario = inventario.filter(x => x.id !== id);
    mov('stock', `Producto eliminado: "${p.nombre}"`);
    persistir(); render();
}

function toggleFaltantes() {
    verSoloFaltantes = !verSoloFaltantes;
    const b = $('btnFiltroFaltantes');
    b.innerHTML = (verSoloFaltantes ? ic('list') : ic('alert')) + (verSoloFaltantes ? ' Ver todos' : ' Faltantes');
    b.classList.toggle('on', verSoloFaltantes);
    renderInventario();
}

function miniaturaHTML(p) {
    return p.foto
        ? `<div class="item-thumb" style="background-image:url(${p.foto})"></div>`
        : `<div class="item-thumb">${ic(ICONO_CAT[p.categoria] || 'box')}</div>`;
}

function nivelStock(cantidad) {
    if (cantidad <= 0) return ['low', 'Agotado'];
    if (cantidad <= STOCK_BAJO) return ['low', 'Stock bajo'];
    if (cantidad <= 10) return ['mid', 'Reponer pronto'];
    return ['ok', 'En stock'];
}

function renderInventario() {
    const cont = $('listaInventario');
    const q = $('buscadorRepuestos').value.toLowerCase().trim();
    $('cardProducto').style.display = tabActual === 'productos' ? '' : 'none';
    $('cardServicio').style.display = tabActual === 'servicios' ? '' : 'none';
    $('btnFiltroFaltantes').style.display = tabActual === 'productos' ? '' : 'none';
    $('cntProd').textContent = inventario.length;
    $('cntServ').textContent = servicios.length;

    const vacio = `<div class="empty">${ic('search')}<div>No se encontraron resultados</div></div>`;

    if (tabActual === 'productos') {
        const lista = inventario.filter(p => {
            const t = [p.nombre, p.ubicacion, p.categoria, p.codigo].join(' ').toLowerCase().includes(q);
            return t && (!verSoloFaltantes || p.cantidadActual <= STOCK_BAJO);
        });
        if (!lista.length) { cont.innerHTML = vacio; return; }

        cont.innerHTML = lista.map(p => {
            const [cls, label] = nivelStock(p.cantidadActual);
            const porc = Math.min(100, Math.max(p.cantidadActual ? 6 : 0, Math.round(p.cantidadActual / 20 * 100)));
            const gan = p.precioVenta - p.precioCompra;
            const pct = p.precioCompra ? Math.round(gan / p.precioCompra * 100) : 0;
            return `
            <article class="item-card">
                ${miniaturaHTML(p)}
                <div class="item-body">
                    <div class="item-name">${esc(p.nombre)}<span class="tag-cat">${esc(p.categoria)}</span></div>
                    <div class="item-meta">
                        <span>${ic('barcode')}${esc(p.codigo || 'sin código')}</span>
                        <span>${ic('pin')}Ubicación ${esc(p.ubicacion || '—')}</span>
                        <span>Mín. ${STOCK_BAJO} ${esc(p.unidad)}</span>
                    </div>
                    <div class="item-prices">
                        <span class="price-flow"><span class="from">${bs(p.precioCompra)}</span><span class="arrow">${ic('arrow')}</span><span class="lbl">Venta</span><span class="to">${bs(p.precioVenta)}</span></span>
                        <span class="gain-pill">${ic('trend')}${gan >= 0 ? '+' : ''}${bs(gan)} · ${pct}%</span>
                    </div>
                </div>
                <div class="item-side">
                    <div class="stock-wrap ${cls}">
                        <div class="ring" style="--p:${porc}"><div><b>${p.cantidadActual}</b><small>${esc(p.unidad)}</small></div></div>
                        <span class="status">${label}</span>
                    </div>
                    <div class="item-actions">
                        <button class="btn btn-success btn-sm" ${p.cantidadActual <= 0 ? 'disabled' : ''} onclick="ventaRapidaPorId('${p.id}')">${ic('cart')}Vender</button>
                        <div class="row">
                            <button class="icon-btn" title="Etiqueta de código de barras" onclick="verEtiqueta('${p.id}')">${ic('barcode')}</button>
                            <button class="icon-btn" title="Editar" onclick="editarProducto('${p.id}')">${ic('edit')}</button>
                            <button class="icon-btn danger" title="Eliminar" onclick="eliminarRepuesto('${p.id}')">${ic('trash')}</button>
                        </div>
                    </div>
                </div>
            </article>`;
        }).join('');
    } else {
        const lista = servicios.filter(s => s.nombre.toLowerCase().includes(q));
        if (!lista.length) { cont.innerHTML = vacio; return; }
        cont.innerHTML = lista.map(s => `
            <article class="item-card service">
                <div class="item-thumb">${ic('wrench')}</div>
                <div class="item-body">
                    <div class="item-name">${esc(s.nombre)}<span class="tag-cat">Servicio</span></div>
                    <div class="item-meta"><span>${ic('wrench')}Servicio / mano de obra</span></div>
                    <div class="item-prices"><span class="price-flow"><span class="lbl">Precio</span><span class="to">${bs(s.precio)}</span></span></div>
                </div>
                <div class="item-side">
                    <div class="item-actions">
                        <button class="btn btn-success btn-sm" onclick="ventaRapidaPorId('${s.id}')">${ic('cart')}Cobrar</button>
                        <div class="row">
                            <button class="icon-btn danger" title="Eliminar" onclick="eliminarServicio('${s.id}')">${ic('trash')}</button>
                        </div>
                    </div>
                </div>
            </article>`).join('');
    }
}

// ---------- Servicios ----------
function agregarServicio() {
    const nombre = $('nombreServicio').value.trim();
    const precio = parseFloat($('precioServicio').value);
    if (!nombre || isNaN(precio) || precio <= 0) {
        Swal.fire({ icon: 'error', title: 'Datos inválidos', text: 'Ingrese el nombre del servicio y un precio de venta válido.' }); return;
    }
    servicios.push({ id: uid('SERV'), nombre, precio });
    mov('stock', `Servicio creado: "${nombre}" a ${bs(precio)}`, precio);
    persistir(); render(); toast('success', 'Servicio guardado');
    $('nombreServicio').value = ''; $('precioServicio').value = '';
}
async function eliminarServicio(id) {
    const s = servicios.find(x => x.id === id); if (!s) return;
    if (!await confirmar('¿Eliminar servicio?', `Se eliminará "${s.nombre}" del catálogo.`)) return;
    servicios = servicios.filter(x => x.id !== id);
    mov('stock', `Servicio eliminado: "${s.nombre}"`);
    persistir(); render();
}

// ---------- Etiqueta de barras ----------
function crearSVGBarras(codigo, alto = 70) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, codigo, { format: 'CODE128', height: alto, displayValue: true, fontSize: 16, margin: 8 });
    return svg.outerHTML;
}
function verEtiqueta(id) {
    const p = inventario.find(x => x.id === id);
    if (!p || !p.codigo) { toast('info', 'El producto no tiene código'); return; }
    const svg = crearSVGBarras(p.codigo);
    Swal.fire({
        title: esc(p.nombre),
        html: `<div style="background:#fff;padding:8px">${svg}</div><div style="color:#6b7a90;margin-top:6px">${bs(p.precioVenta)}</div>`,
        showCancelButton: true, confirmButtonText: ic('printer') + ' Imprimir etiqueta', cancelButtonText: 'Cerrar', confirmButtonColor: '#0b1f3a'
    }).then(r => {
        if (r.isConfirmed) {
            imprimirHTML(`<html><body style="font-family:Arial;text-align:center;margin:20px"><div style="display:inline-block;border:1px dashed #999;padding:10px 16px"><div style="font-weight:bold">${esc(p.nombre)}</div>${crearSVGBarras(p.codigo, 60)}<div style="font-weight:bold">${bs(p.precioVenta)}</div></div></body></html>`);
        }
    });
}

// =====================================================
// VENTAS
// =====================================================
function renderSelectores() {
    const sel = $('selectRepuestoOrden'), selPf = $('pfItem');
    const prevSel = sel.value, prevPf = selPf.value;
    const opts = inventario.map(p => `<option value="${p.id}">${esc(p.nombre)} — Stock: ${p.cantidadActual} ${esc(p.unidad)}</option>`).join('')
        + servicios.map(s => `<option value="${s.id}">[Servicio] ${esc(s.nombre)}</option>`).join('');
    sel.innerHTML = opts || '<option value="">(Sin productos registrados)</option>';
    selPf.innerHTML = opts || '<option value="">(Sin productos registrados)</option>';
    if (prevSel && [...sel.options].some(o => o.value === prevSel)) sel.value = prevSel;
    if (prevPf && [...selPf.options].some(o => o.value === prevPf)) selPf.value = prevPf;
    if (!$('precioVentaOrden').value) alCambiarItemVenta();
    if (!$('pfPrecio').value) alCambiarItemProforma();
}
function obtenerItem(id) {
    return inventario.find(p => p.id === id) || servicios.find(s => s.id === id) || null;
}
function precioDeItem(it) { return it ? (it.precioVenta ?? it.precio ?? 0) : 0; }

function alCambiarItemVenta() {
    const it = obtenerItem($('selectRepuestoOrden').value);
    $('precioVentaOrden').value = it ? precioDeItem(it) : '';
    calcTotalVenta();
}
function calcTotalVenta() {
    const bruto = num($('cantidadGastarOrden').value) * num($('precioVentaOrden').value);
    const desc = Math.min(100, Math.max(0, num($('descuentoVenta').value)));
    const total = bruto - bruto * desc / 100;
    $('totalVentaPrev').textContent = total > 0 ? bs(total) : '—';
}

function procesarVentaManual() {
    const id = $('selectRepuestoOrden').value;
    if (!id) { Swal.fire({ icon: 'warning', title: 'Seleccione un producto o servicio' }); return; }
    const ok = ejecutarVenta(
        id,
        num($('cantidadGastarOrden').value),
        num($('precioVentaOrden').value),
        $('clienteVenta').value.trim(),
        num($('descuentoVenta').value)
    );
    if (ok) {
        $('cantidadGastarOrden').value = 1;
        $('clienteVenta').value = '';
        $('descuentoVenta').value = 0;
        alCambiarItemVenta();
    }
}

function ejecutarVenta(id, cant, precio, cliente = '', descuento = 0) {
    const it = obtenerItem(id);
    if (!it) return false;
    if (!(cant > 0) || precio < 0) { Swal.fire({ icon: 'error', title: 'Datos inválidos', text: 'Verifique cantidad y precio.' }); return false; }

    const esServ = id.startsWith('SERV-');
    if (!esServ) {
        if (it.cantidadActual - cant < 0) {
            Swal.fire({ icon: 'error', title: 'Stock insuficiente', text: `Solo quedan ${it.cantidadActual} ${it.unidad} de ${it.nombre}.` }); return false;
        }
        it.cantidadActual = Math.round((it.cantidadActual - cant) * 1000) / 1000;
    }
    const descPct = Math.min(100, Math.max(0, Number(descuento) || 0));
    const bruto = cant * precio;
    const descuentoMonto = bruto * descPct / 100;
    const total = bruto - descuentoMonto;
    const costoUnit = esServ ? 0 : it.precioCompra;
    ventas.unshift({
        id: uid('V'), fecha: new Date().toISOString(), tipo: esServ ? 'servicio' : 'producto', itemId: id,
        nombre: it.nombre, unidad: esServ ? '' : it.unidad, cantidad: cant, precioUnit: precio,
        descuento: descPct, descuentoMonto, costoUnit, total, costoTotal: costoUnit * cant, cliente
    });
    mov('venta', `${esServ ? 'Servicio' : 'Venta'}: ${cant} × "${it.nombre}" a ${bs(precio)}${descPct ? ` (desc. ${descPct}%)` : ''}${cliente ? ' · Cliente: ' + cliente : ''}`, total);
    persistir(); render();
    toast('success', `Venta registrada: ${bs(total)}`);
    return true;
}

async function anularVenta(id) {
    const v = ventas.find(x => x.id === id); if (!v) return;
    if (!await confirmar('¿Anular venta?', `Se anulará la venta de "${v.nombre}" y se devolverá el stock.`)) return;
    if (v.tipo === 'producto') {
        const p = inventario.find(x => x.id === v.itemId);
        if (p) p.cantidadActual += v.cantidad;
    }
    ventas = ventas.filter(x => x.id !== id);
    mov('venta', `Venta anulada: ${v.cantidad} × "${v.nombre}"`, -v.total);
    persistir(); render();
}

function ventaRapidaPorId(id) {
    const it = obtenerItem(id); if (it) abrirVentaRapida(it);
}

async function abrirVentaRapida(item) {
    const esServ = String(item.id).startsWith('SERV-');
    const info = esServ
        ? `<div class="item-thumb">${ic('wrench')}</div><div><b>${esc(item.nombre)}</b><div style="color:#6b7a90;font-size:12px">Servicio / mano de obra</div></div>`
        : `${miniaturaHTML(item)}<div><b>${esc(item.nombre)}</b><div style="color:#6b7a90;font-size:12px">Código: ${esc(item.codigo || '—')}<br>Stock: ${item.cantidadActual} ${esc(item.unidad)}</div></div>`;

    const r = await Swal.fire({
        title: 'Registrar venta',
        html: `<div class="sw-prod">${info}</div>
               <label class="sw-label">Cantidad</label><input id="swCant" type="number" class="swal2-input" value="1" min="0.01" step="any">
               <label class="sw-label">Precio unitario (Bs)</label><input id="swPrecio" type="number" class="swal2-input" value="${precioDeItem(item)}" min="0" step="any">
               <label class="sw-label">Descuento (%)</label><input id="swDesc" type="number" class="swal2-input" value="0" min="0" max="100" step="any">
               <label class="sw-label">Cliente (opcional)</label><input id="swCli" type="text" class="swal2-input" placeholder="Nombre del cliente">`,
        showCancelButton: true, confirmButtonText: 'Confirmar venta', cancelButtonText: 'Cancelar',
        confirmButtonColor: '#12805c', focusConfirm: false,
        didOpen: () => { const c = document.getElementById('swCant'); c.focus(); c.select(); },
        preConfirm: () => {
            const cant = parseFloat(document.getElementById('swCant').value);
            const precio = parseFloat(document.getElementById('swPrecio').value);
            const desc = parseFloat(document.getElementById('swDesc').value) || 0;
            if (isNaN(cant) || cant <= 0) { Swal.showValidationMessage('Ingrese una cantidad válida'); return false; }
            if (isNaN(precio) || precio < 0) { Swal.showValidationMessage('Ingrese un precio válido'); return false; }
            if (desc < 0 || desc > 100) { Swal.showValidationMessage('El descuento debe estar entre 0 y 100%'); return false; }
            return { cant, precio, descuento: desc, cliente: document.getElementById('swCli').value.trim() };
        }
    });
    if (r.isConfirmed) ejecutarVenta(item.id, r.value.cant, r.value.precio, r.value.cliente, r.value.descuento);
}

function renderVentas() {
    const deHoy = ventas.filter(v => { const d = parseFecha(v.fecha); return !!d && d.toDateString() === new Date().toDateString(); });
    $('totalVentasHoy').textContent = 'Hoy: ' + bs(sum(deHoy, v => v.total));
    $('totalVentasHoy').style.display = ventas.length ? '' : 'none';
    $('tablaVentas').innerHTML = ventas.length
        ? ventas.slice(0, 25).map(v => `<tr>
            <td class="date-cell">${fmtFecha(v.fecha)}</td>
            <td><b>${esc(v.nombre)}</b>${v.cliente ? `<br><small style="color:var(--muted)">${esc(v.cliente)}</small>` : ''}</td>
            <td class="num">${v.cantidad} ${esc(v.unidad)}</td>
            <td class="num">${bs(v.precioUnit)}</td>
            <td class="num"><b>${bs(v.total)}</b>${v.descuento ? `<br><small style="color:var(--muted)">-${v.descuento}%</small>` : ''}</td>
            <td style="white-space:nowrap"><button class="icon-btn" title="Imprimir nota de venta" onclick="imprimirNotaVenta('${v.id}')">${ic('printer')}</button><button class="icon-btn" title="Anular venta" onclick="anularVenta('${v.id}')">${ic('undo')}</button></td></tr>`).join('')
        : '<tr><td colspan="6" class="empty">Aún no se registraron ventas.</td></tr>';
}

// =====================================================
// ESCÁNER DE CÓDIGO DE BARRAS
// =====================================================
function beep() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.value = 1100; g.gain.value = 0.05;
        o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12);
    } catch { /* sin audio */ }
}

async function toggleCamara() {
    if (scanner) { await detenerCamara(); return; }
    if (typeof Html5Qrcode === 'undefined') { Swal.fire({ icon: 'error', title: 'Escáner no disponible', text: 'No se cargó la librería. Revise su conexión.' }); return; }
    try {
        const F = Html5QrcodeSupportedFormats;
        scanner = new Html5Qrcode('reader', {
            verbose: false,
            formatsToSupport: [F.CODE_128, F.CODE_39, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF, F.CODABAR]
        });
        await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 280, height: 140 } }, txt => procesarCodigo(txt), () => {});
        $('btnCamara').innerHTML = ic('stop') + ' Detener cámara';
    } catch {
        scanner = null;
        Swal.fire({ icon: 'error', title: 'No se pudo abrir la cámara', text: 'Verifique los permisos del navegador.' });
    }
}
async function detenerCamara() {
    if (!scanner) return;
    try { await scanner.stop(); scanner.clear(); } catch { /* ya detenida */ }
    scanner = null;
    const b = $('btnCamara'); if (b) b.innerHTML = ic('camera') + ' Activar cámara';
}

function enviarCodigoManual() {
    const v = $('inputBarra').value.trim();
    if (!v) return;
    $('inputBarra').value = '';
    procesarCodigo(v);
}

async function procesarCodigo(raw) {
    const code = String(raw).trim();
    if (!code || escaneoBloqueado) return;
    escaneoBloqueado = true;
    beep();
    try {
        const prod = inventario.find(p => p.codigo && p.codigo.toLowerCase() === code.toLowerCase())
            || inventario.find(p => p.nombre.toLowerCase() === code.toLowerCase());
        if (prod) {
            if (vistaActual !== 'ventas') irA('ventas');
            if (prod.cantidadActual <= 0) {
                await Swal.fire({ icon: 'warning', title: 'Sin stock', text: `"${prod.nombre}" no tiene unidades disponibles.` });
            } else {
                await abrirVentaRapida(prod);
            }
        } else {
            const r = await Swal.fire({
                icon: 'question', title: 'Código no registrado',
                text: `El código ${code} no pertenece a ningún producto. ¿Desea registrarlo ahora?`,
                showCancelButton: true, confirmButtonText: 'Registrar producto', cancelButtonText: 'Cerrar', confirmButtonColor: '#0b1f3a'
            });
            if (r.isConfirmed) { irA('inventario'); cambiarTab('productos'); $('codigoRepuesto').value = code; $('nombreRepuesto').focus(); }
        }
    } finally {
        setTimeout(() => { escaneoBloqueado = false; if (vistaActual === 'ventas') $('inputBarra').focus(); }, 800);
    }
}

// =====================================================
// GASTOS
// =====================================================
function agregarGasto() {
    const concepto = $('gastoConcepto').value.trim();
    const monto = parseFloat($('gastoMonto').value);
    const categoria = $('gastoCategoria').value;
    const fecha = $('gastoFecha').value || hoyISO();
    const nota = $('gastoNota').value.trim();
    if (!concepto || isNaN(monto) || monto <= 0) {
        Swal.fire({ icon: 'error', title: 'Datos incompletos', text: 'Ingrese el concepto y un monto válido.' }); return;
    }
    gastos.unshift({ id: uid('G'), fecha, concepto, categoria, monto, nota });
    mov('gasto', `Gasto: ${concepto} (${categoria})`, monto);
    persistir(); render(); toast('success', 'Gasto registrado');
    $('gastoConcepto').value = ''; $('gastoMonto').value = ''; $('gastoNota').value = '';
}
async function eliminarGasto(id) {
    const g = gastos.find(x => x.id === id); if (!g) return;
    if (!await confirmar('¿Eliminar gasto?', `${g.concepto} — ${bs(g.monto)}`)) return;
    gastos = gastos.filter(x => x.id !== id);
    mov('gasto', `Gasto eliminado: ${g.concepto}`, -g.monto);
    persistir(); render();
}
function renderGastos() {
    const orden = [...gastos].sort((a, b) => {
        const da = parseFecha(a.fecha), db = parseFecha(b.fecha);
        return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
    });
    $('totalGastosChip').textContent = 'Total: ' + bs(sum(gastos, g => g.monto));
    $('totalGastosChip').style.display = gastos.length ? '' : 'none';
    $('tablaGastos').innerHTML = orden.length
        ? orden.map(g => `<tr>
            <td class="date-cell">${fmtDia(g.fecha)}</td>
            <td><b>${esc(g.concepto)}</b>${g.nota ? `<br><small style="color:var(--muted)">${esc(g.nota)}</small>` : ''}</td>
            <td>${esc(g.categoria)}</td><td class="num"><b>${bs(g.monto)}</b></td>
            <td><button class="icon-btn" title="Eliminar" onclick="eliminarGasto('${g.id}')">${ic('trash')}</button></td></tr>`).join('')
        : '<tr><td colspan="5" class="empty">No hay gastos registrados.</td></tr>';

    const porCat = {};
    gastos.forEach(g => porCat[g.categoria] = (porCat[g.categoria] || 0) + g.monto);
    const filas = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
    $('resumenGastos').innerHTML = filas.length
        ? filas.map(([c, m]) => `<div class="plain-row"><span>${esc(c)}</span><b>${bs(m)}</b></div>`).join('')
        : '<div class="plain-empty">Sin datos.</div>';
}

// =====================================================
// TRABAJOS DE EMPLEADOS
// =====================================================
function obtenerOCrearTrabajador(nombre) {
    const n = String(nombre || '').trim() || 'Sin nombre';
    let t = trabajadores.find(x => x.nombre.toLowerCase() === n.toLowerCase());
    if (!t) { t = { id: uid('EMP'), nombre: n }; trabajadores.push(t); }
    return t;
}

function registrarTrabajo() {
    const nombre = $('trabEmpleado').value.trim();
    const descripcion = $('trabDescripcion').value.trim();
    const costo = parseFloat($('trabCosto').value);
    const estado = $('trabEstado').value;
    if (!nombre || !descripcion || isNaN(costo) || costo < 0) {
        Swal.fire({ icon: 'warning', title: 'Registro incompleto', text: 'Ingrese empleado, trabajo y costo.' }); return;
    }
    const emp = obtenerOCrearTrabajador(nombre);
    trabajos.unshift({ id: uid('JOB'), fecha: new Date().toISOString(), empleado: emp.nombre, descripcion, costo, estado });
    mov('trabajo', `Trabajo de ${emp.nombre}: ${descripcion} [${estado}]`, costo);
    persistir(); render(); toast('success', 'Trabajo registrado');
    $('trabDescripcion').value = ''; $('trabCosto').value = '';
}
function cambiarEstadoTrabajo(id, estado) {
    const t = trabajos.find(x => x.id === id); if (!t) return;
    const antes = t.estado; t.estado = estado;
    mov('trabajo', `Estado de trabajo de ${t.empleado} ("${t.descripcion}"): ${antes} → ${estado}`, t.costo);
    persistir(); render();
}
async function eliminarTrabajo(id) {
    const t = trabajos.find(x => x.id === id); if (!t) return;
    if (!await confirmar('¿Eliminar trabajo?', `${t.empleado} — ${t.descripcion}`)) return;
    trabajos = trabajos.filter(x => x.id !== id);
    mov('trabajo', `Trabajo eliminado: ${t.empleado} - ${t.descripcion}`);
    persistir(); render();
}
const trabajadoresVista = {};

function inicialesTrabajador(nombre) {
    return (nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || '?';
}

function cambiarFiltroTrabajador(id, filtro) {
    const v = trabajadoresVista[id] || (trabajadoresVista[id] = {});
    v.filtro = filtro; v.expandido = false; renderTrabajadores();
}

function alternarVerTrabajosTrabajador(id) {
    const v = trabajadoresVista[id] || (trabajadoresVista[id] = {});
    v.expandido = !v.expandido; renderTrabajadores();
}

function agregarTrabajador() {
    const input = $('nuevoTrabajador');
    const nombre = input.value.trim();
    if (!nombre) {
        Swal.fire({ icon: 'warning', title: 'Falta el nombre', text: 'Ingresá el nombre del empleado.' }); return;
    }
    if (trabajadores.some(t => t.nombre.toLowerCase() === nombre.toLowerCase())) {
        Swal.fire({ icon: 'error', title: 'Empleado duplicado', text: `"${nombre}" ya está registrado.` }); return;
    }
    trabajadores.unshift({ id: uid('EMP'), nombre });
    input.value = '';
    persistir(); renderTrabajos(); toast('success', 'Empleado agregado');
}

async function renombrarTrabajador(id) {
    const t = trabajadores.find(x => x.id === id); if (!t) return;
    const r = await Swal.fire({
        title: 'Renombrar empleado', input: 'text', inputValue: t.nombre,
        showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
        inputValidator: v => (!v || !v.trim()) ? 'Ingresá un nombre' : undefined
    });
    if (!r.isConfirmed) return;
    const nuevo = r.value.trim();
    if (trabajadores.some(x => x.id !== id && x.nombre.toLowerCase() === nuevo.toLowerCase())) {
        Swal.fire({ icon: 'error', title: 'Nombre duplicado', text: `Ya existe un empleado "${nuevo}".` }); return;
    }
    const viejo = t.nombre;
    t.nombre = nuevo;
    trabajos.forEach(j => { if (j.empleado === viejo) j.empleado = nuevo; });
    persistir(); render(); toast('success', 'Empleado actualizado');
}

async function eliminarTrabajador(id) {
    const t = trabajadores.find(x => x.id === id); if (!t) return;
    const n = trabajos.filter(j => j.empleado === t.nombre).length;
    const ok = await confirmar('¿Eliminar empleado?', `Se eliminará "${t.nombre}"${n ? ` y su registro de ${n} trabajo(s)` : ''}.`);
    if (!ok) return;
    trabajadores = trabajadores.filter(x => x.id !== id);
    trabajos = trabajos.filter(j => j.empleado !== t.nombre);
    persistir(); render(); toast('success', 'Empleado eliminado');
}

function agregarTrabajoTrabajador(id) {
    const t = trabajadores.find(x => x.id === id); if (!t) return;
    const nota = $(`notaTrabajo-${id}`).value.trim();
    const costo = parseFloat($(`costoTrabajo-${id}`).value);
    if (!nota || isNaN(costo) || costo < 0) {
        Swal.fire({ icon: 'warning', title: 'Trabajo incompleto', text: 'Ingrese el trabajo y un costo válido.' }); return;
    }
    trabajos.unshift({ id: uid('JOB'), fecha: new Date().toISOString(), empleado: t.nombre, descripcion: nota, costo, estado: 'Pendiente' });
    mov('trabajo', `Trabajo de ${t.nombre}: ${nota} [Pendiente]`, costo);
    persistir(); renderTrabajos(); toast('success', 'Trabajo registrado');
}

function renderTrabajos() {
    $('listaEmpleados').innerHTML = trabajadores.map(t => `<option value="${esc(t.nombre)}">`).join('');
    const totalPor = e => { const l = trabajos.filter(t => t.estado === e); return l.length ? bs(sum(l, t => t.costo)) : '—'; };
    $('resPagado').textContent = totalPor('Pagado');
    $('resPendiente').textContent = totalPor('Pendiente');
    $('resCancelado').textContent = totalPor('Cancelado');
    renderTrabajadores();
}

function renderTrabajadores() {
    const cont = $('listaTrabajadores');
    if (!cont) return;
    $('cntTrabajadores').textContent = `${trabajadores.length} empleado${trabajadores.length === 1 ? '' : 's'}`;
    if (!trabajadores.length) {
        cont.innerHTML = '<div class="emp-empty">Todavía no hay empleados. Agregá el primero arriba.</div>';
        return;
    }
    const q = ($('filtroTrabajador')?.value || '').trim().toLowerCase();
    const lista = trabajadores.filter(emp => {
        if (!q) return true;
        const jobs = trabajos.filter(j => j.empleado === emp.nombre);
        return emp.nombre.toLowerCase().includes(q) || jobs.some(j => String(j.descripcion || '').toLowerCase().includes(q));
    });
    if (!lista.length) {
        cont.innerHTML = '<div class="emp-empty">No hay empleados que coincidan con la búsqueda.</div>';
        return;
    }
    cont.innerHTML = lista.map(emp => {
        const jobs = trabajos.filter(j => j.empleado === emp.nombre);
        const v = trabajadoresVista[emp.id] || {};
        const filtro = ['todos', 'Pendiente', 'Pagado', 'Cancelado'].includes(v.filtro) ? v.filtro : 'todos';
        const expandido = !!v.expandido;
        const cuenta = {
            todos: jobs.length,
            Pendiente: jobs.filter(j => j.estado === 'Pendiente').length,
            Pagado: jobs.filter(j => j.estado === 'Pagado').length,
            Cancelado: jobs.filter(j => j.estado === 'Cancelado').length
        };
        const filtrados = filtro === 'todos' ? jobs : jobs.filter(j => j.estado === filtro);
        const mostrados = expandido ? filtrados : filtrados.slice(0, 3);
        const total = sum(jobs, j => j.costo);
        const pend = cuenta.Pendiente;
        const jobsHtml = mostrados.length
            ? mostrados.map(j => {
                const est = j.estado || 'Pendiente';
                return `
                <div class="emp-job">
                    <span class="emp-dot ${est.toLowerCase()}"></span>
                    <div class="emp-job-main">
                        <strong>${esc(j.descripcion)}</strong>
                        <small>${fmtFecha(j.fecha)}</small>
                    </div>
                    <select class="emp-estado ${est.toLowerCase()}" onchange="cambiarEstadoTrabajo('${j.id}', this.value)">
                        ${['Pendiente', 'Pagado', 'Cancelado'].map(e => `<option value="${e}" ${est === e ? 'selected' : ''}>${e}</option>`).join('')}
                    </select>
                    <span class="emp-cost">${bs(j.costo)}</span>
                    <button class="icon-btn" title="Eliminar" onclick="eliminarTrabajo('${j.id}')">${ic('trash')}</button>
                </div>`;
            }).join('')
            : `<div class="emp-empty-jobs">${filtro === 'todos' ? 'Sin trabajos registrados.' : 'Sin trabajos en este filtro.'}</div>`;
        const verMas = filtrados.length > 3
            ? `<button type="button" class="emp-ver-mas" onclick="alternarVerTrabajosTrabajador('${emp.id}')">${expandido ? 'Ver menos' : `Ver todos (${filtrados.length})`}</button>`
            : '';
        const btn = (val, label) => `<button type="button" class="emp-filter ${filtro === val ? 'active' : ''}" onclick="cambiarFiltroTrabajador('${emp.id}', '${val}')">${label}<span>${cuenta[val]}</span></button>`;
        return `
        <div class="emp-card">
            <div class="emp-head">
                <div class="emp-avatar">${esc(inicialesTrabajador(emp.nombre))}</div>
                <div class="emp-info">
                    <strong>${esc(emp.nombre)}</strong>
                    <div class="emp-meta">
                        <span>${bs(total)} acumulado</span>
                        <span class="emp-pill">${jobs.length} trabajo${jobs.length === 1 ? '' : 's'}</span>
                        ${pend ? `<span class="emp-pill warn">${pend} pendiente${pend === 1 ? '' : 's'}</span>` : ''}
                    </div>
                </div>
                <div class="emp-actions">
                    <button class="icon-btn" title="Renombrar" onclick="renombrarTrabajador('${emp.id}')">${ic('edit')}</button>
                    <button class="icon-btn" title="Eliminar" onclick="eliminarTrabajador('${emp.id}')">${ic('trash')}</button>
                </div>
            </div>
            <div class="emp-jobs">
                <div class="emp-jobs-head">
                    <span>Historial de trabajos</span>
                    <div class="emp-filters">
                        ${btn('todos', 'Todos')}${btn('Pendiente', 'Pendientes')}${btn('Pagado', 'Pagados')}${btn('Cancelado', 'Cancelados')}
                    </div>
                </div>
                ${jobsHtml}
                ${verMas}
                <div class="emp-add-job">
                    <input type="text" id="notaTrabajo-${emp.id}" placeholder="Trabajo realizado">
                    <input type="number" id="costoTrabajo-${emp.id}" placeholder="Costo (Bs)" min="0" step="any">
                    <button class="btn btn-sm btn-primary" onclick="agregarTrabajoTrabajador('${emp.id}')">${ic('plus')}Agregar</button>
                </div>
            </div>
        </div>`;
    }).join('');
}

// =====================================================
// PROFORMAS
// =====================================================
function alCambiarItemProforma() {
    const it = obtenerItem($('pfItem').value);
    $('pfPrecio').value = it ? precioDeItem(it) : '';
}
function agregarLineaProforma() {
    const it = obtenerItem($('pfItem').value);
    const cant = num($('pfCantidad').value), precio = num($('pfPrecio').value);
    const descuento = Math.min(100, Math.max(0, num($('pfDescuentoLinea').value)));
    if (!it || cant <= 0) { Swal.fire({ icon: 'warning', title: 'Seleccione un ítem y una cantidad válida' }); return; }
    lineasProforma.push({ nombre: it.nombre, unidad: it.unidad || '', cantidad: cant, precio, descuento });
    $('pfCantidad').value = 1;
    $('pfDescuentoLinea').value = 0;
    renderLineasProforma();
}
function quitarLineaProforma(i) { lineasProforma.splice(i, 1); renderLineasProforma(); }

function totalesProforma() {
    const subtotal = sum(lineasProforma, l => l.cantidad * l.precio);
    const descLineas = sum(lineasProforma, l => {
        const pct = Math.min(100, Math.max(0, num(l.descuento)));
        return l.cantidad * l.precio * pct / 100;
    });
    const base = subtotal - descLineas;
    const desc = Math.min(100, Math.max(0, num($('pfDescuento').value)));
    const montoDesc = base * desc / 100;
    const descuentoTotal = descLineas + montoDesc;
    return { subtotal, descLineas, desc, montoDesc, descuentoTotal, total: subtotal - descuentoTotal };
}
function renderLineasProforma() {
    $('tablaLineasProforma').innerHTML = lineasProforma.length
        ? lineasProforma.map((l, i) => {
            const pct = Math.min(100, Math.max(0, num(l.descuento)));
            const bruto = l.cantidad * l.precio;
            const importe = bruto - bruto * pct / 100;
            return `<tr><td>${esc(l.nombre)}</td><td class="num">${l.cantidad} ${esc(l.unidad)}</td><td class="num">${bs(l.precio)}</td><td class="num">${pct > 0 ? pct + '%' : '—'}</td><td class="num"><b>${bs(importe)}</b></td><td><button class="icon-btn" title="Quitar" onclick="quitarLineaProforma(${i})">${ic('x')}</button></td></tr>`;
        }).join('')
        : '<tr><td colspan="6" class="empty">Agregue productos o servicios a la proforma.</td></tr>';
    const t = totalesProforma();
    const hayLin = lineasProforma.length > 0;
    $('pfSubtotal').textContent = hayLin ? bs(t.subtotal) : '—';
    $('pfDescMonto').textContent = hayLin ? '− ' + bs(t.descuentoTotal) : '—';
    $('pfTotal').textContent = hayLin ? bs(t.total) : '—';
}

function generarProforma() {
    const cliente = $('pfCliente').value.trim();
    if (!cliente) { Swal.fire({ icon: 'warning', title: 'Falta el cliente', text: 'Ingrese el nombre del cliente.' }); return; }
    if (!lineasProforma.length) { Swal.fire({ icon: 'warning', title: 'Proforma vacía', text: 'Agregue al menos un ítem.' }); return; }

    const t = totalesProforma();
    cfg.proformaN += 1;
    const pf = {
        id: uid('PF'), numero: 'PF-' + pad(cfg.proformaN, 4), fecha: new Date().toISOString(),
        validez: Math.max(1, parseInt($('pfValidez').value) || 7), cliente, contacto: $('pfContacto').value.trim(),
        obs: $('pfObs').value.trim(), items: lineasProforma.map(l => ({ ...l })),
        subtotal: t.subtotal, descLineas: t.descLineas, descuento: t.desc, montoDesc: t.montoDesc,
        descuentoTotal: t.descuentoTotal, total: t.total
    };
    proformas.unshift(pf);
    mov('proforma', `Proforma ${pf.numero} emitida para ${cliente}`, pf.total);
    persistir();

    lineasProforma = [];
    ['pfCliente', 'pfContacto', 'pfObs'].forEach(i => $(i).value = '');
    $('pfDescuento').value = 0; $('pfDescuentoLinea').value = 0; $('pfValidez').value = 7;
    render();
    imprimirProforma(pf);
}

function imprimirProforma(pf) {
    const base = parseFecha(pf.fecha) || new Date();
    const vence = new Date(base); vence.setDate(vence.getDate() + (Number(pf.validez) || 0));
    const descTotal = pf.descuentoTotal != null ? pf.descuentoTotal : (Number(pf.montoDesc) || 0);
    imprimirTicket({
        tipo: 'PROFORMA',
        numero: pf.numero,
        fecha: pf.fecha,
        vence: vence.toISOString(),
        cliente: pf.cliente,
        contacto: pf.contacto,
        items: pf.items,
        subtotal: pf.subtotal,
        montoDesc: descTotal,
        total: pf.total,
        obs: pf.obs,
        nota: `Documento informativo, no constituye factura. Válido por ${pf.validez} día(s).`
    });
}

function imprimirNotaVenta(id) {
    const v = ventas.find(x => x.id === id);
    if (!v) return;
    const bruto = v.cantidad * v.precioUnit;
    const descPct = Math.min(100, Math.max(0, Number(v.descuento) || 0));
    const descMonto = v.descuentoMonto != null ? v.descuentoMonto : bruto * descPct / 100;
    imprimirTicket({
        tipo: 'NOTA DE VENTA',
        numero: 'NV-' + String(v.id).slice(-5).toUpperCase(),
        fecha: v.fecha,
        cliente: v.cliente || 'Consumidor final',
        items: [{ nombre: v.nombre, unidad: v.unidad, cantidad: v.cantidad, precio: v.precioUnit, descuento: descPct }],
        subtotal: bruto,
        montoDesc: descMonto,
        total: v.total,
        nota: 'Gracias por confiar en nosotros.'
    });
}

// Comprobante térmico de 80mm (impresoras de recibos)
function imprimirTicket(doc) {
    const filas = doc.items.map(l => {
        const cant = l.unidad ? `${l.cantidad} ${esc(l.unidad)}` : `${l.cantidad}`;
        const bruto = l.cantidad * l.precio;
        const descPct = Math.min(100, Math.max(0, Number(l.descuento) || 0));
        const descMonto = bruto * descPct / 100;
        return `<tr>
            <td class="d"><b>${esc(l.nombre)}</b><br><span class="q">${cant} × ${bs(l.precio)}</span>${descPct > 0 ? `<br><span class="q desc">Desc. ${descPct}% (- ${bs(descMonto)})</span>` : ''}</td>
            <td class="r">${bs(bruto - descMonto)}</td>
        </tr>`;
    }).join('');
    const montoDesc = Number(doc.montoDesc) || 0;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.numero || 'Comprobante')}</title>
    <style id="page-size">@page{size:80mm 200mm;margin:0}</style>
    <style>
        *{box-sizing:border-box}
        html,body{margin:0;padding:0}
        body{width:80mm;font-family:'Segoe UI',Arial,sans-serif;font-size:11px;line-height:1.4;color:#000;background:#fff}
        .ticket{width:80mm;padding:5mm 5mm 8mm}
        .t-head{text-align:center;padding-bottom:6px;border-bottom:1px dashed #000}
        .t-brand{font-size:15px;font-weight:700;letter-spacing:.3px}
        .t-sub{font-size:10px}
        .t-doc{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:6px 0;border-bottom:1px dashed #000}
        .t-doc .tipo{font-size:12px;font-weight:700;letter-spacing:1px}
        .t-doc .meta{text-align:right;font-size:10px}
        .t-cli{padding:6px 0;border-bottom:1px dashed #000;font-size:10.5px}
        .t-cli div{margin:1px 0}
        table{width:100%;border-collapse:collapse}
        thead th{font-size:9px;text-transform:uppercase;letter-spacing:.4px;text-align:left;padding:4px 0;border-bottom:1px solid #000}
        thead th.r{text-align:right}
        tbody td{padding:4px 0;vertical-align:top;border-bottom:1px dotted #999}
        tbody td.d{width:70%;word-break:break-word}
        tbody td.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
        .q{font-size:9.5px;color:#333}
        .q.desc{color:#000;font-weight:600}
        .tot{margin-top:6px}
        .tot .row{display:flex;justify-content:space-between;padding:2px 0}
        .tot .row.total{border-top:1px solid #000;margin-top:4px;padding-top:5px;font-size:15px;font-weight:700}
        .obs{margin-top:8px;font-size:10px}
        .pie{margin-top:10px;padding-top:6px;border-top:1px dashed #000;text-align:center;font-size:9px;color:#333}
        .pie .gracias{font-weight:600;font-size:11px;color:#000;margin-bottom:2px}
    </style></head><body><div class="ticket">
        <div class="t-head">
            <div class="t-brand">${esc(cfg.nombre)}</div>
            ${cfg.direccion ? `<div class="t-sub">${esc(cfg.direccion)}</div>` : ''}
            ${cfg.telefono ? `<div class="t-sub">Tel: ${esc(cfg.telefono)}</div>` : ''}
            ${cfg.nit ? `<div class="t-sub">NIT: ${esc(cfg.nit)}</div>` : ''}
        </div>
        <div class="t-doc">
            <div class="tipo">${esc(doc.tipo)}</div>
            <div class="meta">
                ${doc.numero ? `<div><b>${esc(doc.numero)}</b></div>` : ''}
                <div>${fmtDia(doc.fecha)}</div>
                ${doc.vence ? `<div>Válida hasta: ${fmtDia(doc.vence)}</div>` : ''}
            </div>
        </div>
        <div class="t-cli">
            <div><b>Cliente:</b> ${esc(doc.cliente || 'Consumidor final')}</div>
            ${doc.contacto ? `<div><b>Contacto:</b> ${esc(doc.contacto)}</div>` : ''}
        </div>
        <table>
            <thead><tr><th>Descripción</th><th class="r">Importe</th></tr></thead>
            <tbody>${filas}</tbody>
        </table>
        <div class="tot">
            <div class="row"><span>Subtotal</span><span>${bs(doc.subtotal)}</span></div>
            ${montoDesc > 0 ? `<div class="row"><span>Descuento</span><span>- ${bs(montoDesc)}</span></div>` : ''}
            <div class="row total"><span>TOTAL</span><span>${bs(doc.total)}</span></div>
        </div>
        ${doc.obs ? `<div class="obs"><b>Obs.:</b> ${esc(doc.obs)}</div>` : ''}
        <div class="pie">
            <div class="gracias">¡Gracias por su preferencia!</div>
            ${esc(doc.nota || '')}
        </div>
    </div></body></html>`;
    imprimirHTML(html, { autoHeight: true });
}

function reimprimirProforma(id) {
    const pf = proformas.find(p => p.id === id); if (pf) imprimirProforma(pf);
}

function cargarDatosTaller() {
    $('cfgNombre').value = cfg.nombre || '';
    $('cfgTelefono').value = cfg.telefono || '';
    $('cfgDireccion').value = cfg.direccion || '';
    $('cfgNit').value = cfg.nit || '';
}

function guardarDatosTaller() {
    cfg.nombre = $('cfgNombre').value.trim() || 'Taller de Motos';
    cfg.telefono = $('cfgTelefono').value.trim();
    cfg.direccion = $('cfgDireccion').value.trim();
    cfg.nit = $('cfgNit').value.trim();
    persistir();
    $('brandNombre').textContent = cfg.nombre;
    toast('success', 'Datos del taller guardados');
}
async function eliminarProforma(id) {
    const pf = proformas.find(p => p.id === id); if (!pf) return;
    if (!await confirmar('¿Eliminar proforma?', `${pf.numero} — ${pf.cliente}`)) return;
    proformas = proformas.filter(p => p.id !== id);
    mov('proforma', `Proforma ${pf.numero} eliminada`);
    persistir(); render();
}
function renderProformas() {
    $('tablaProformas').innerHTML = proformas.length
        ? proformas.map(p => `<tr>
            <td><b>${p.numero}</b></td><td class="date-cell">${fmtDia(p.fecha)}</td><td>${esc(p.cliente)}</td>
            <td class="num"><b>${bs(p.total)}</b></td>
            <td style="white-space:nowrap"><button class="icon-btn" title="Imprimir" onclick="reimprimirProforma('${p.id}')">${ic('printer')}</button><button class="icon-btn" title="Eliminar" onclick="eliminarProforma('${p.id}')">${ic('trash')}</button></td></tr>`).join('')
        : '<tr><td colspan="5" class="empty">Aún no se emitieron proformas.</td></tr>';
}

// =====================================================
// IMPRESIÓN (iframe oculto)
// =====================================================
function imprimirHTML(html, opts = {}) {
    const auto = !!opts.autoHeight;
    const f = document.createElement('iframe');
    f.style.cssText = auto
        ? 'position:fixed;left:-9999px;top:0;width:80mm;height:3000px;border:0;visibility:hidden'
        : 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    if (auto) f.setAttribute('scrolling', 'no');
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    d.open(); d.write(html); d.close();
    setTimeout(() => {
        if (auto) {
            const ticket = d.querySelector('.ticket');
            const page = d.getElementById('page-size');
            if (ticket && page) {
                const mm = ticket.getBoundingClientRect().height * 25.4 / 96;
                page.textContent = `@page{size:80mm ${Math.ceil(mm + 2)}mm;margin:0}`;
            }
        }
        setTimeout(() => {
            f.contentWindow.focus();
            f.contentWindow.print();
        }, auto ? 80 : 0);
    }, auto ? 500 : 350);
    setTimeout(() => f.remove(), 60000);
}

// =====================================================
// HISTORIAL
// =====================================================
function historialFiltrado() {
    const q = $('histBuscar').value.toLowerCase().trim();
    const tipo = $('histTipo').value, desde = $('histDesde').value, hasta = $('histHasta').value;
    return historial.filter(h => {
        const f = parseFecha(h.fecha);
        const dia = f ? `${f.getFullYear()}-${pad(f.getMonth() + 1, 2)}-${pad(f.getDate(), 2)}` : '';
        return (!tipo || h.tipo === tipo) && (!q || h.detalle.toLowerCase().includes(q)) && (!desde || dia >= desde) && (!hasta || dia <= hasta);
    });
}
function renderHistorial() {
    const lista = historialFiltrado();
    const conteo = {};
    lista.forEach(h => conteo[h.tipo] = (conteo[h.tipo] || 0) + 1);
    $('histResumen').innerHTML = `<span class="chip">${lista.length} movimiento(s)</span>`
        + Object.entries(conteo).map(([t, n]) => `<span class="chip">${t}: ${n}</span>`).join('');
    $('tablaHistorial').innerHTML = lista.length
        ? lista.slice(0, 300).map(h => `<tr>
            <td class="date-cell">${fmtFecha(h.fecha)}</td>
            <td><span class="badge b-${h.tipo}">${esc(h.tipo)}</span></td>
            <td>${esc(h.detalle)}</td>
            <td class="num">${h.monto !== null && h.monto !== undefined ? bs(h.monto) : '—'}</td></tr>`).join('')
        : '<tr><td colspan="4" class="empty">No hay movimientos con esos filtros.</td></tr>';
}
function exportarHistorial() {
    const lista = historialFiltrado();
    if (!lista.length) { toast('info', 'No hay datos para exportar'); return; }
    let csv = '\uFEFFFecha,Tipo,Detalle,Monto\n';
    lista.forEach(h => { csv += `"${fmtFecha(h.fecha)}","${h.tipo}","${h.detalle.replace(/"/g, '""')}",${h.monto ?? ''}\n`; });
    descargarCSV(csv, 'Historial_Taller.csv');
}
async function limpiarHistorial() {
    if (!await confirmar('¿Limpiar historial?', 'Se eliminarán todos los movimientos registrados. Esta acción no se puede deshacer.')) return;
    historial = [];
    mov('sistema', 'Historial reiniciado');
    persistir(); render();
}

// =====================================================
// IMPORTAR / EXPORTAR EXCEL (CSV)
// =====================================================
function descargarCSV(csv, nombre) {
    const b = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function exportarExcel() {
    if (!inventario.length) { toast('info', 'No hay productos para exportar'); return; }
    let csv = '\uFEFFNombre,Cantidad,Precio compra,Precio venta,Categoría,Ubicación,Unidad,Código,Valor compra,Valor venta,Ganancia potencial\n';
    inventario.forEach(r => {
        const vc = r.cantidadActual * r.precioCompra, vv = r.cantidadActual * r.precioVenta;
        csv += `"${r.nombre.replace(/"/g, '""')}",${r.cantidadActual},${r.precioCompra},${r.precioVenta},"${r.categoria}","${r.ubicacion}","${r.unidad}","${r.codigo}",${vc.toFixed(2)},${vv.toFixed(2)},${(vv - vc).toFixed(2)}\n`;
    });
    descargarCSV(csv, 'Inventario_Taller.csv');
}

function importarCSV(input) {
    const archivo = input.files[0]; if (!archivo) return;
    const lector = new FileReader();
    lector.onload = e => {
        const lineas = e.target.result.replace(/^\uFEFF/, '').split(/\r?\n/);
        const sep = lineas[0] && lineas[0].includes(';') && !lineas[0].includes(',') ? ';' : ',';
        const limpio = s => (s || '').replace(/^["']+|["']+$/g, '').trim();
        let conteo = 0;
        for (let i = 1; i < lineas.length; i++) {
            if (!lineas[i].trim()) continue;
            const c = lineas[i].split(sep);
            if (c.length < 2) continue;
            const nombre = limpio(c[0]), cantidad = parseFloat(limpio(c[1]));
            if (!nombre || isNaN(cantidad)) continue;
            const pc = num(limpio(c[2])), pv = num(limpio(c[3]));
            const cat = limpio(c[4]) || 'Mecánica', ubi = limpio(c[5]) || 'Sin asignar', uni = limpio(c[6]) || 'u.';
            const cod = limpio(c[7]);
            const exist = inventario.find(r => r.nombre.toLowerCase() === nombre.toLowerCase());
            if (exist) {
                exist.cantidadActual += cantidad;
                if (pc) exist.precioCompra = pc; if (pv) exist.precioVenta = pv;
            } else {
                inventario.push({ id: uid('PROD'), nombre, cantidadActual: cantidad, unidad: uni, precioCompra: pc, precioVenta: pv || pc, categoria: cat, ubicacion: ubi, codigo: cod || generarCodigo(), foto: '' });
            }
            conteo++;
        }
        if (conteo > 0) { mov('stock', `Importación masiva: ${conteo} producto(s) cargados desde archivo`); persistir(); render(); toast('success', `${conteo} producto(s) importados`); }
        else toast('warning', 'No se encontraron filas válidas');
        input.value = '';
    };
    lector.readAsText(archivo, 'UTF-8');
}