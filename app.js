'use strict';

/* =====================================================
   SISTEMA DE GESTIÓN INTEGRAL - TALLER DE MOTOS
   ===================================================== */

// ---------- Almacenamiento ----------
// Los datos del taller viven SOLO en la base de datos (Neon). El navegador no
// guarda copia: así nunca reaparece un dato viejo desde el caché.
// Claves compartidas con el login standalone (login/index.html).
const LOGIN_KEYS = { admin: 'tm_login_admin_v1', sesion: 'tm_login_session_v1' };
let alertaStockDia = '';   // recuerda el aviso de agotados durante la sesión (en memoria)
const DEFAULT_CFG = { nombre: 'Taller de Motos Favio', propietario: '', direccion: '', telefono: '', ci: '', nit: '', proformaN: 0, tamanoImpresion: '80mm' };
// Datos del taller: se cargan una sola vez si la configuración todavía está vacía.
const CFG_INICIAL = {
    nombre: 'Taller de Motos Favio',
    propietario: 'Fabio Pinto Talamas',
    direccion: 'Av. 23 de Diciembre, Calle Santa Cruz',
    ci: '8985629',
    nit: '8985629015'
};
const comoArray = v => Array.isArray(v) ? v : [];

// ---------- Utilidades ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
// Normaliza texto para búsquedas: minúsculas y sin tildes (Pérez === Perez).
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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

function toast(icon, title, ms = 1800) {
    Swal.fire({ icon, title, toast: true, position: 'top-end', timer: ms, showConfirmButton: false, timerProgressBar: true });
}
async function confirmar(titulo, texto) {
    const r = await Swal.fire({ icon: 'warning', title: titulo, text: texto, showCancelButton: true, confirmButtonText: 'Sí, continuar', cancelButtonText: 'Cancelar', confirmButtonColor: '#0b1f3a' });
    return r.isConfirmed;
}
// Muestra un SweetAlert con spinner durante un momento antes de completar la acción.
async function animarProceso(titulo) {
    Swal.fire({ title: titulo, allowOutsideClick: false, allowEscapeKey: false, didOpen: () => Swal.showLoading() });
    await new Promise(r => setTimeout(r, 900));
}

function normalizarInventario(lista) {
    return comoArray(lista).map(p => ({
        ...p,
        precioCompra: p.precioCompra ?? p.precio ?? 0,
        precioVenta: p.precioVenta ?? p.precio ?? 0,
        descuento: Math.max(0, Number(p.descuento) || 0),
        costoTotal: Math.max(0, Number(p.costoTotal) || 0),
        importe: Math.max(0, Number(p.importe) || 0),
        codigo: p.codigo || '',
        // La foto puede venir como data URL local o como URL pública de Object Storage.
        foto: (typeof p.foto === 'string' && (/^data:image\//i.test(p.foto) || /^https?:\/\//i.test(p.foto))) ? p.foto : '',
        ubicacion: p.ubicacion || 'Sin asignar',
        categoria: p.categoria || 'Mecánica',
        unidad: p.unidad || 'u.'
    }));
}
function normalizarTrabajadores(lista) {
    return comoArray(lista)
        .map(t => ({ id: (t && t.id) || uid('EMP'), nombre: String((t && t.nombre) || '').trim() }))
        .filter(t => t.nombre);
}
// El estado arranca vacío: se carga siempre desde la base de datos.
function cargarEstado() {
    return {
        inventario: [], servicios: [], ventas: [], gastos: [], trabajos: [],
        trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {}
    };
}

// ---------- Estado ----------
const estadoInicial = cargarEstado();
let inventario = normalizarInventario(estadoInicial.inventario);
let servicios = comoArray(estadoInicial.servicios);
let ventas = comoArray(estadoInicial.ventas);
let gastos = comoArray(estadoInicial.gastos);
let trabajos = comoArray(estadoInicial.trabajos);
let trabajadores = normalizarTrabajadores(estadoInicial.trabajadores);
let historial = comoArray(estadoInicial.historial);
let proformas = comoArray(estadoInicial.proformas);
// Proforma que se está cargando (se guarda en la base para no perderla al cerrar la app).
let borradorProforma = (estadoInicial.borradorProforma && typeof estadoInicial.borradorProforma === 'object') ? estadoInicial.borradorProforma : {};
let clientes = comoArray(estadoInicial.clientes);
let cfg = Object.assign({ ...DEFAULT_CFG }, estadoInicial.cfg && typeof estadoInicial.cfg === 'object' ? estadoInicial.cfg : {});
if (!cfg.direccion && !cfg.ci && !cfg.nit) {
    cfg.nombre = cfg.nombre || CFG_INICIAL.nombre;
    cfg.propietario = cfg.propietario || CFG_INICIAL.propietario;
    cfg.direccion = CFG_INICIAL.direccion;
    cfg.ci = CFG_INICIAL.ci;
    cfg.nit = CFG_INICIAL.nit;
}

// Lista maestra de empleados. Si no existe todavía, se arma con los nombres
// que ya aparecen en los trabajos cargados (datos de versiones anteriores).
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
    if (cambio) persistir();
}

let vistaActual = 'panel';
let tabActual = 'productos';
let verSoloFaltantes = false;
let fotoTemp = '';
let editandoId = null;
let lineasProforma = [];
let lineasVenta = [];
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
    actualizarUsuarioEncabezado();
    exigirSesion();
    window.addEventListener('pageshow', () => cargarUsuarioAuth(true));
    $('inputBarra').addEventListener('keydown', e => {
        // Enter o Tab: hay lectores configurados con cualquiera de los dos como sufijo.
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); enviarCodigoManual(); }
    });
    $('inputBarra').addEventListener('input', alEscribirCodigo);
    // Campo de escaneo de la proforma (pistola o ingreso manual).
    const pfScanInit = $('pfScan');
    if (pfScanInit) {
        pfScanInit.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); escanearAProforma(); }
        });
        pfScanInit.addEventListener('input', alEscribirCodigoProforma);
    }
    // Lector físico: captura el escaneo aunque el foco no esté en el campo (solo en Ventas).
    // En fase de captura: así los avisos de SweetAlert (que cortan la propagación del teclado)
    // no se comen la lectura del lector.
    document.addEventListener('keydown', capturarEscaneoGlobal, true);
    // Al escribir en un campo marcado como faltante se limpia el aviso rojo.
    document.addEventListener('input', e => {
        const caja = e.target && e.target.closest ? e.target.closest('.campo-falta') : null;
        if (caja) caja.classList.remove('campo-falta');
    }, true);
    if ($('buscadorRepuestos')) $('buscadorRepuestos').addEventListener('input', alEscribirBuscador);
    $('codigoRepuesto').addEventListener('input', () => { actualizarVistaCodigo(); terminarPistola(); });
    // La proforma en curso se guarda sola en la base mientras se escribe.
    CAMPOS_BORRADOR_PF.forEach(id => {
        const el = $(id);
        if (el && typeof el.addEventListener === 'function') el.addEventListener('input', programarGuardadoBorrador);
    });
    pintarModoEscaneo();
    $('codigoRepuesto').addEventListener('keydown', e => {
        // La pistola cierra con Enter (o Tab): se da la lectura por terminada
        // y el código queda marcado como leído del envase (no se le cambia el formato).
        if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            if (pistolaEnCurso) {
                const leido = $('codigoRepuesto').value.trim();
                if (leido) codigoEscaneadoValor = leido;
                pistolaEnCurso = false;
            }
            terminarPistola();
            $('codigoRepuesto').blur();
        }
    });
    $('codigoRepuesto').addEventListener('blur', () => { pistolaEnCurso = false; });
    restaurarBorradorProforma();
    render();
    actualizarVistaCodigo();
    calcSplitTrabajo();
    // Datos compartidos: al iniciar se traen de la base (Neon).
    cargarLogoImprenta();
    cargarEstadoNeon().finally(ocultarCargando);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarMenu(); });
    document.addEventListener('click', e => {
        const nav = $('navPrincipal');
        const btn = $('navToggle');
        if (!nav || !btn || !nav.classList.contains('open')) return;
        const dentro = (el) => el && typeof el.contains === 'function' && el.contains(e.target);
        if (!dentro(nav) && !dentro(btn)) cerrarMenu();
    });
    // Aviso diario de productos agotados (una sola vez por día).
    setTimeout(mostrarAlertaStockDiaria, 450);
    window.addEventListener('focus', mostrarAlertaStockDiaria);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) mostrarAlertaStockDiaria(); });
    if (typeof setInterval === 'function') setInterval(mostrarAlertaStockDiaria, 60000);
    if (typeof setInterval === 'function') setInterval(revisarCambiosRemotos, INTERVALO_SYNC);
    // Al volver a la pestaña se refresca al instante.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('focus', revisarCambiosRemotos);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarCambiosRemotos(); });
    // Al cerrar o cambiar de pestaña se manda de inmediato lo que quedó pendiente.
    window.addEventListener('pagehide', () => { if (cambiosSinGuardar) enviarEstadoNeon(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && cambiosSinGuardar) enviarEstadoNeon(); });
});

// =====================================================
// SESIÓN DEL USUARIO (login standalone)
// =====================================================
function leerUsuarioSesion() {
    try {
        if (typeof sessionStorage !== 'undefined') {
            const sesion = JSON.parse(sessionStorage.getItem(LOGIN_KEYS.sesion));
            if (sesion && typeof sesion.usuario === 'string' && sesion.usuario.trim()) return sesion.usuario.trim();
        }
    } catch { /* sesión inválida */ }
    try {
        const admin = JSON.parse(localStorage.getItem(LOGIN_KEYS.admin));
        if (admin && typeof admin.usuario === 'string' && admin.usuario.trim()) return admin.usuario.trim();
    } catch { /* registro inválido */ }
    return '';
}

// Nombre del usuario autenticado en Neon Auth (se consulta una vez).
let usuarioAuthNombre = '';
let usuarioAuthConsultado = false;

function clienteNeonAuth() {
    try {
        if (typeof window !== 'undefined' && window.NeonAuth && window.NEON_AUTH_URL
            && typeof window.NeonAuth.createAuthClient === 'function') {
            return window.NeonAuth.createAuthClient(window.NEON_AUTH_URL);
        }
    } catch { /* sin cliente de auth */ }
    return null;
}

// Sin sesión iniciada no se entra al sistema: vuelve a la pantalla de login.
async function exigirSesion() {
    const cliente = clienteNeonAuth();
    if (!cliente || typeof cliente.getSession !== 'function') return;
    try {
        const res = await cliente.getSession();
        const u = res && res.data && res.data.user;
        if (!u) { try { window.location.href = 'login/index.html'; } catch { /* sin navegación */ } }
    } catch { /* sin conexión: se sigue con los datos locales */ }
}

async function cargarUsuarioAuth(forzar) {
    if (usuarioAuthConsultado && !forzar) return;
    usuarioAuthConsultado = true;
    const cliente = clienteNeonAuth();
    if (!cliente) return;
    try {
        const res = await cliente.getSession();
        const u = res && res.data && res.data.user;
        usuarioAuthNombre = u ? (u.name || u.email || '') : '';
    } catch { /* sin conexión */ }
    actualizarUsuarioEncabezado();
}

function actualizarUsuarioEncabezado() {
    const el = $('usuarioActual');
    if (!el) return;
    const usuario = usuarioAuthNombre || leerUsuarioSesion();
    el.textContent = usuario || 'Invitado';
    el.classList.toggle('sin-sesion', !usuario);
    cargarUsuarioAuth();
}

function cerrarSesionApp() {
    try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(LOGIN_KEYS.sesion);
    } catch { /* sin almacenamiento */ }
    const irAlLogin = () => { try { window.location.href = 'login/index.html?cerrado=1'; } catch { /* sin navegación */ } };
    const cliente = clienteNeonAuth();
    if (cliente) {
        // Cierra la sesión real en Neon Auth y luego vuelve al login.
        Promise.resolve(cliente.signOut()).then(irAlLogin, irAlLogin);
        return;
    }
    irAlLogin();
}

function toggleMenu() {
    const nav = $('navPrincipal');
    const btn = $('navToggle');
    if (!nav || !btn) return;
    const abrir = !nav.classList.contains('open');
    nav.classList.toggle('open', abrir);
    btn.classList.toggle('open', abrir);
    btn.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    btn.setAttribute('aria-label', abrir ? 'Cerrar menú' : 'Abrir menú');
}

function cerrarMenu() {
    const nav = $('navPrincipal');
    const btn = $('navToggle');
    if (!nav || !btn) return;
    nav.classList.remove('open');
    btn.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Abrir menú');
}

function irA(vista) {
    vistaActual = vista;
    if (vista === 'ventas') { marcarEscaneo(''); pintarModoEscaneo(); }
    if (vista === 'proformas') { marcarEscaneoProforma(''); pintarModoEscaneo(); }
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + vista));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === vista));
    $('tituloVista').textContent = TITULOS[vista];
    cerrarMenu();
    if (vista !== 'ventas') detenerCamara();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (vista === 'ventas') setTimeout(() => $('inputBarra').focus(), 150);
    else if (vista === 'proformas') { cargarUsuarios(); autocompletarDatosTallerProforma(); setTimeout(() => { const s = $('pfScan'); if (s) s.focus(); }, 150); }
}

// Todo cambio se guarda directo en la base de datos (Neon). No se guarda copia local.
function persistir() {
    programarEnvioNeon();
    return true;
}

// =====================================================
// PERSISTENCIA EN NEON (PostgreSQL vía /api/estado)
// =====================================================
var estadoSincronizado = false;
var temporizadorEnvio = null;
var versionRemota = 0;
var reintentosEnvio = 0;
var cambiosSinGuardar = false;   // hay un cambio hecho acá que todavía no está en la base
var reintentosConflicto = 0;

function estadoActual() {
    return { version: versionRemota, inventario, servicios, ventas, gastos, trabajos, trabajadores, historial, proformas, clientes, cfg, borradorProforma };
}

// Estado que este dispositivo tiene en memoria, sin la versión.
function estadoEnMemoria() {
    return { inventario, servicios, ventas, gastos, trabajos, trabajadores, historial, proformas, clientes, cfg, borradorProforma };
}
function copiaEstado(e) {
    return JSON.parse(JSON.stringify(e || estadoEnMemoria()));
}

// Última copia confirmada en la base: sirve para saber qué cambió acá cuando
// otro admin guardó antes (así no se pisa la foto ni el stock del otro).
var estadoBase = null;

// Mezcla de tres versiones (base = lo último que se leyó de la base,
// local = lo que hay en este dispositivo, remoto = lo que hay ahora en la base).
function fusionarObjeto(base, local, remoto) {
    const salida = {};
    const campos = new Set([...Object.keys(local || {}), ...Object.keys(remoto || {})]);
    for (const k of campos) {
        const b = base ? base[k] : undefined;
        const l = local ? local[k] : undefined;
        const r = remoto ? remoto[k] : undefined;
        const igualAlBase = JSON.stringify(l) === JSON.stringify(b);
        // Si el campo no cambió acá, gana lo de la base (foto incluida).
        salida[k] = igualAlBase ? (r === undefined ? l : r) : l;
    }
    return salida;
}

function fusionarLista(base, local, remoto) {
    const clave = x => String((x && (x.id || x.nombre)) || '');
    const porId = arr => new Map((comoArray(arr)).map(x => [clave(x), x]));
    const b = porId(base), l = porId(local), r = porId(remoto);
    const salida = [];
    const usados = new Set();
    for (const [k, v] of porId(remoto)) {
        const enBase = b.get(k);
        const enLocal = l.get(k);
        if (!enLocal) {
            // Si existía en la base y ya no está acá, lo borraron en este dispositivo.
            if (enBase) continue;
            salida.push(v);   // nuevo en la base (lo agregó otro admin)
        } else {
            salida.push(fusionarObjeto(enBase || {}, enLocal, v));
        }
        usados.add(k);
    }
    for (const [k, v] of porId(local)) {
        if (usados.has(k)) continue;
        if (r.has(k)) continue;
        const enBase = b.get(k);
        // Lo agregado o editado acá se conserva; si no cambió acá y ya no está en
        // la base, es porque otro admin lo borró.
        if (!enBase || JSON.stringify(enBase) !== JSON.stringify(v)) salida.push(v);
    }
    return salida;
}

function fusionarEstado(base, local, remoto) {
    const b = base || local;
    const lista = k => fusionarLista(b[k], local[k], remoto[k]);
    const historial = lista('historial')
        .sort((x, y) => String(y.fecha || '').localeCompare(String(x.fecha || '')));
    const borradorIgual = JSON.stringify(local.borradorProforma || {}) === JSON.stringify(b.borradorProforma || {});
    return {
        inventario: lista('inventario'),
        servicios: lista('servicios'),
        ventas: lista('ventas'),
        gastos: lista('gastos'),
        trabajos: lista('trabajos'),
        trabajadores: lista('trabajadores'),
        historial,
        proformas: lista('proformas'),
        clientes: lista('clientes'),
        cfg: fusionarObjeto(b.cfg, local.cfg, remoto.cfg),
        borradorProforma: borradorIgual ? remoto.borradorProforma : local.borradorProforma
    };
}

// Indicador del encabezado: Guardado / Guardando… / Sin conexión.
function pintarEstadoGuardado(estado) {
    const el = $('estadoGuardado');
    if (!el) return;
    el.className = 'nav-save ' + estado;
    el.textContent = estado === 'guardando' ? 'Guardando…' : estado === 'error' ? 'Sin conexión — reintentando' : 'Guardado';
}

// Token JWT de Neon Auth para poder leer/guardar en la base.
async function encabezadosAuth() {
    const cliente = clienteNeonAuth();
    if (!cliente || typeof cliente.token !== 'function') return {};
    try {
        const r = await cliente.token();
        const jwt = r && r.data && r.data.token;
        if (!jwt) return {};
        const esquema = ["Bea", "rer"].join("");
        return { Authorization: esquema + " " + jwt };
    } catch {
        return {};
    }
}

// Sube una foto (data URL) a Neon Object Storage y devuelve su URL pública.
// Si ya es una URL (o no hay foto) la devuelve tal cual.
async function resolverFoto(valor) {
    const v = String(valor || '');
    if (!v) return '';
    if (!/^data:image\//i.test(v)) return v;
    // Si no se puede subir a Object Storage (sin sesión, sin conexión, error del
    // servidor) se conserva la foto como data URL: nunca se pierde la imagen que
    // el usuario agregó. migrarFotosLocales() la reintenta subir después.
    if (typeof fetch !== 'function') return v;
    // Se intenta subir hasta 2 veces; si no se puede, la foto queda guardada
    // como data URL dentro del producto (se ve igual en cualquier dispositivo).
    for (let intento = 0; intento < 2; intento++) {
        try {
            const r = await fetch('api/foto', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(await encabezadosAuth()) },
                body: JSON.stringify({ data: v })
            });
            if (r.ok) {
                const j = await r.json().catch(() => ({}));
                if (j && j.url) return j.url;
                break;
            }
            // Errores de sesión o de formato no se arreglan reintentando.
            if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 413) break;
        } catch { /* sin conexión: se reintenta o se conserva la data URL */ }
    }
    return v;
}

// Pasa las fotos viejas (guardadas como base64) a Object Storage.
async function migrarFotosLocales() {
    const pendientes = inventario.filter(p => /^data:image\//i.test(String(p.foto || '')));
    if (!pendientes.length) return;
    let cambio = false;
    for (const p of pendientes) {
        const url = await resolverFoto(p.foto);
        if (url) { p.foto = url; cambio = true; }
    }
    if (cambio) persistir();
}

async function enviarEstadoNeon() {
    if (typeof fetch !== 'function') return false;
    pintarEstadoGuardado('guardando');
    // Copia de lo que se manda: si el guardado sale bien, pasa a ser el estado base.
    const enviado = copiaEstado();
    try {
        const r = await fetch('api/estado', {
            method: 'POST',
            keepalive: true,   // alcanza a salir aunque se cierre la pestaña
            headers: { 'Content-Type': 'application/json', ...(await encabezadosAuth()) },
            body: JSON.stringify({ version: versionRemota, ...enviado })
        });
        if (r.status === 409) {
            // Otro admin guardó antes. En vez de pisar lo suyo con datos viejos
            // (que borraban, por ejemplo, la foto recién subida), se combinan los
            // datos nuevos de la base con lo hecho acá y se vuelve a guardar.
            const j = await r.json().catch(() => ({}));
            const versionNueva = (j && j.version !== undefined) ? (Number(j.version) || versionRemota) : versionRemota;
            reintentosConflicto++;
            if (reintentosConflicto <= 3) {
                const remoto = await traerEstadoRemoto();
                if (remoto) {
                    const enRemoto = estadoDeRemoto(remoto);
                    const local = copiaEstado();
                    const mezcla = fusionarEstado(estadoBase || local, local, enRemoto);
                    aplicarEstadoLocal(mezcla, remoto.version);
                    estadoBase = copiaEstado(enRemoto);
                    pintarEstadoGuardado('guardando');
                } else {
                    versionRemota = versionNueva;
                }
                clearTimeout(temporizadorEnvio);
                temporizadorEnvio = setTimeout(() => { temporizadorEnvio = null; enviarEstadoNeon(); }, 150);
                return false;
            }
            // Si sigue chocando, se recargan los datos de la base.
            reintentosConflicto = 0;
            await cargarEstadoNeon(true);
            pintarEstadoGuardado('ok');
            return true;
        }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json().catch(() => ({}));
        if (j && j.version !== undefined) versionRemota = Number(j.version) || versionRemota;
        reintentosEnvio = 0; reintentosConflicto = 0;
        cambiosSinGuardar = false;
        estadoSincronizado = true;   // la base ya tiene este mismo estado
        estadoBase = enviado;
        pintarEstadoGuardado('ok');
        return true;
    } catch {
        // Sin conexión: se reintenta hasta que la base reciba el cambio.
        programarReintento();
        return false;
    }
}

// Reintento con espera creciente mientras no se pueda guardar en la base.
function programarReintento() {
    pintarEstadoGuardado('error');
    reintentosEnvio = Math.min(reintentosEnvio + 1, 6);
    const espera = Math.min(15000, 1000 * reintentosEnvio);
    clearTimeout(temporizadorEnvio);
    temporizadorEnvio = setTimeout(() => { temporizadorEnvio = null; enviarEstadoNeon(); }, espera);
}

// Junta varios cambios seguidos en un solo envío a la base.
function programarEnvioNeon() {
    cambiosSinGuardar = true;
    if (typeof setTimeout !== 'function') return;
    clearTimeout(temporizadorEnvio);
    temporizadorEnvio = setTimeout(() => { temporizadorEnvio = null; enviarEstadoNeon(); }, 400);
}

// Trae el estado de la base al iniciar. Si la base está vacía y el navegador
// tiene datos, los sube una vez (migración automática).
// Trae el estado completo de la base (o null si no se pudo).
async function traerEstadoRemoto() {
    if (typeof fetch !== 'function') return null;
    try {
        const r = await fetch('api/estado', { cache: 'no-store', headers: await encabezadosAuth() });
        if (!r.ok) return null;
        return await r.json();
    } catch { return null; }
}

// Convierte lo que devuelve /api/estado en el estado que usa la app.
function estadoDeRemoto(d) {
    return {
        inventario: normalizarInventario(d.inventario),
        servicios: comoArray(d.servicios),
        ventas: comoArray(d.ventas),
        gastos: comoArray(d.gastos),
        trabajos: comoArray(d.trabajos),
        trabajadores: normalizarTrabajadores(d.trabajadores),
        historial: comoArray(d.historial),
        proformas: comoArray(d.proformas),
        clientes: comoArray(d.clientes),
        cfg: Object.assign({ ...DEFAULT_CFG }, d.cfg && typeof d.cfg === 'object' ? d.cfg : {}),
        borradorProforma: (d.borradorProforma && typeof d.borradorProforma === 'object') ? d.borradorProforma : {}
    };
}

function aplicarEstadoLocal(e, version) {
    inventario = e.inventario; servicios = e.servicios; ventas = e.ventas;
    gastos = e.gastos; trabajos = e.trabajos; trabajadores = e.trabajadores;
    historial = e.historial; proformas = e.proformas; clientes = e.clientes;
    cfg = e.cfg; borradorProforma = e.borradorProforma;
    versionRemota = Number(version) || 0;
    cargarDatosTaller();
    render();
    calcSplitTrabajo();
    restaurarBorradorProforma();
}

async function cargarEstadoNeon(esConflicto) {
    if (typeof fetch !== 'function') return false;
    // Si hay cambios locales sin guardar (una venta recién hecha, un producto nuevo),
    // primero se suben. Así la recarga de la base no pisa lo que hizo el usuario.
    if (!esConflicto && cambiosSinGuardar) { await enviarEstadoNeon(); return false; }
    try {
        const d = await traerEstadoRemoto();
        if (!d) { pintarEstadoGuardado('error'); return false; }
        aplicarEstadoLocal(estadoDeRemoto(d), d.version);
        estadoSincronizado = true;
        estadoBase = copiaEstado();
        if (!esConflicto) migrarFotosLocales();
        return true;
    } catch {
        pintarEstadoGuardado('error');
        return false;
    }
}

// Los datos son del taller: lo que guarda un administrador lo ven todos.
// Cada pocos segundos se consulta la versión de la base y, si otro usuario
// guardó, se traen los datos nuevos automáticamente.
var INTERVALO_SYNC = 8000;

async function revisarCambiosRemotos() {
    if (typeof fetch !== 'function') return;
    if (temporizadorEnvio) return; // hay un guardado en curso
    if (cambiosSinGuardar) return; // primero se guarda lo de acá, si no se perdería
    if (typeof document !== 'undefined' && document.hidden) return;

    // Si la carga inicial no llegó a hacerse (sin sesión al arrancar), se reintenta.
    if (!estadoSincronizado) {
        if (cambiosSinGuardar) { await enviarEstadoNeon(); return; }
        const ok = await cargarEstadoNeon();
        if (ok && typeof toast === 'function') toast('info', 'Datos del taller cargados');
        return;
    }

    try {
        const r = await fetch('api/estado?meta=1', { cache: 'no-store', headers: await encabezadosAuth() });
        if (!r.ok) return;
        const d = await r.json();
        if (Number(d.version) > versionRemota) {
            // No interrumpir si hay un cuadro de diálogo abierto (edición en curso).
            if (typeof Swal !== 'undefined' && typeof Swal.isVisible === 'function' && Swal.isVisible()) return;
            await cargarEstadoNeon(true);
            if (typeof toast === 'function') toast('info', 'Datos actualizados por otro usuario');
        }
    } catch { /* sin conexión */ }
}

function ocultarCargando() {
    const el = $('cargandoDatos');
    if (el) el.classList.add('oculto');
}

function mov(tipo, detalle, monto = null) {
    historial.unshift({ id: uid('H'), fecha: new Date().toISOString(), tipo, detalle, monto });
    if (historial.length > 2000) historial.length = 2000;
}

function describirMovimiento(h) {
    const detalle = String(h.detalle || '');
    const montoRaw = h.monto === null || h.monto === undefined || h.monto === '' ? null : Number(h.monto);
    const monto = Number.isFinite(montoRaw) ? montoRaw : null;
    const eliminada = /eliminad[ao]|anulad[ao]/i.test(detalle) || (monto !== null && monto < 0);
    const armar = (titulo, etiqueta, extra = '') => ({ titulo, etiqueta, extra, eliminada, monto });
    let m;

    // Ventas y servicios
    m = detalle.match(/^(Venta|Servicio)( (?:eliminad[ao]|anulad[ao]))?:\s+([\d.,]+)\s+×\s+"([^"]+)"(.*)$/i);
    if (m) {
        const cant = m[3].replace('.', ',');
        let extra = `${cant} ${cant === '1' ? 'unidad' : 'unidades'}`;
        const resto = m[5] || '';
        const desc = resto.match(/\(desc\.\s*([^)]+)\)/i);
        if (desc) extra += ` · desc. ${desc[1]}`;
        const cli = resto.match(/Cliente:\s*(.+)$/i);
        if (cli) extra += ` · Cliente: ${cli[1].trim()}`;
        return armar(m[4], `${m[1]}${m[2] || ''}`, extra);
    }

    // Stock
    m = detalle.match(/^(Abastecimiento|Reposición):\s+\+([\d.,]+)\s+(.+?)\s+a\s+"([^"]+)"/i);
    if (m) return armar(m[4], m[1], `+${m[2]} ${m[3]}`);
    m = detalle.match(/^Nuevo producto "([^"]+)"\s+·\s+(.+?)\s+·\s+(.+)$/i);
    if (m) return armar(m[1], 'Nuevo producto', `${m[2]} · ${m[3]}`);
    m = detalle.match(/^Edición de producto "([^"]+)"\s*\((.*)\)$/i);
    if (m) return armar(m[1], 'Producto editado', m[2]);
    m = detalle.match(/^Producto eliminado:\s*"([^"]+)"/i);
    if (m) return armar(m[1], 'Producto eliminado');
    m = detalle.match(/^Servicio creado:\s*"([^"]+)"/i);
    if (m) return armar(m[1], 'Servicio creado');
    m = detalle.match(/^Servicio eliminado:\s*"([^"]+)"/i);
    if (m) return armar(m[1], 'Servicio eliminado');
    m = detalle.match(/^Importación masiva:\s*(.+)$/i);
    if (m) return armar('Importación masiva', 'Stock', m[1]);

    // Gastos
    m = detalle.match(/^Gasto eliminado:\s*(.+)$/i);
    if (m) return armar(m[1], 'Gasto eliminado');
    m = detalle.match(/^Gasto:\s+(.+?)(?:\s+\(([^)]+)\))?$/i);
    if (m) return armar(m[1], 'Gasto', m[2] || '');

    // Trabajos
    m = detalle.match(/^Estado de trabajo de (.+?) \("([^"]+)"\):\s*(.*)$/i);
    if (m) return armar(m[2], 'Trabajo', `${m[1]} · ${m[3]}`);
    m = detalle.match(/^Trabajo eliminado:\s*(.+?)\s+-\s+(.+)$/i);
    if (m) return armar(m[2], 'Trabajo eliminado', m[1]);
    m = detalle.match(/^Trabajo de ([^:]+):\s*(.*?)\s+\[([^\]]+)\](.*)$/i);
    if (m) {
        let extra = `${m[1]} · ${m[3]}`;
        let resto = (m[4] || '').trim();
        if (resto) {
            resto = resto
                .replace(/^\(([^)]*)\)\s*·\s*/, '$1 · ')
                .replace(/^\((.*)\)$/, '$1')
                .replace(/^·\s*/, '');
            extra += ` · ${resto}`;
        }
        return armar(m[2], 'Trabajo', extra);
    }

    // Proformas
    m = detalle.match(/^Proforma (\S+) eliminada/i);
    if (m) return armar(`Proforma ${m[1]}`, 'Proforma eliminada');
    m = detalle.match(/^Proforma (\S+) anulada/i);
    if (m) return armar(`Proforma ${m[1]}`, 'Proforma anulada');
    m = detalle.match(/^Proforma (\S+) emitida para (.+)$/i);
    if (m) return armar(`Proforma ${m[1]}`, 'Proforma emitida', m[2]);
    m = detalle.match(/^Proforma (\S+) convertida en venta \(([^)]+)\)/i);
    if (m) return armar(`Proforma ${m[1]}`, 'Proforma convertida en venta', m[2]);
    m = detalle.match(/^Proforma (\S+):\s*(.+)$/i);
    if (m) return armar(`Proforma ${m[1]}`, 'Proforma', m[2]);

    const etiquetaTipo = { venta: 'Venta', gasto: 'Gasto', stock: 'Stock', trabajo: 'Trabajo', proforma: 'Proforma', sistema: 'Sistema' }[h.tipo]
        || (h.tipo ? String(h.tipo) : 'Movimiento');
    return armar(detalle || etiquetaTipo, etiquetaTipo);
}

function renderUltimosMovimientos(lista) {
    if (!lista.length) return `<div class="movs-vacio">${ic('history', 'lg')}Aún no hay movimientos.</div>`;
    const grupos = [];
    const indice = new Map();
    lista.forEach(h => {
        const d = parseFecha(h.fecha);
        const key = d ? `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}` : 'sin-fecha';
        if (!indice.has(key)) {
            indice.set(key, grupos.length);
            grupos.push({ fecha: d, items: [] });
        }
        grupos[indice.get(key)].items.push(h);
    });
    return grupos.map(g => {
        const tituloDia = g.fecha
            ? g.fecha.toLocaleDateString('es-BO', { day: 'numeric', month: 'long' })
            : 'Sin fecha';
        const filas = g.items.map(h => {
            const d = parseFecha(h.fecha);
            const hora = d ? d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }) : '—';
            const dt = d ? `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}` : '';
            const info = describirMovimiento(h);
            const monto = info.eliminada || info.monto === null ? '—' : bs(info.monto);
            return `<li class="mov${info.eliminada ? ' eliminada' : ''}">
                <time${dt ? ` datetime="${dt}"` : ''}>${esc(hora)}</time>
                <span class="marca" aria-hidden="true">${info.eliminada ? '×' : '✓'}</span>
                <div class="detalle">
                    <h3>${esc(info.titulo)}</h3>
                    <p><b>${esc(info.etiqueta)}</b>${info.extra ? ` · ${esc(info.extra)}` : ''}</p>
                </div>
                <span class="monto">${monto}</span>
            </li>`;
        }).join('');
        return `<h3 class="dia">${esc(tituloDia)}</h3><ul class="linea">${filas}</ul>`;
    }).join('');
}

function render() {
    renderListaClientes();
    const brandNombre = $('brandNombre');
    if (brandNombre) brandNombre.textContent = cfg.nombre;
    actualizarUsuarioEncabezado();
    renderPanel();
    renderGraficoSemana();
    renderInventario();
    renderLineasVenta();
    renderProductosVenta();
    renderProductosProforma();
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
    const pagados = trabajos.filter(t => t.estado === 'Pagado');
    // Un trabajo vinculado a una venta de servicio ya cuenta en "ventas"; no se suma dos veces.
    const manoObra = sum(pagados.filter(t => !t.ventaId), t => t.costo);
    const comisiones = sum(pagados, pagoTrabajador);
    const ingresos = ventasProd + manoObra;
    const utilidad = ingresos - costoVendido - totalGastos - comisiones;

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
    $('kpiComisiones').textContent = hayOps ? bs(comisiones) : dash;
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

    const bajos = inventario
        .filter(p => p.cantidadActual <= STOCK_BAJO)
        .sort((a, b) => a.cantidadActual - b.cantidadActual);
    $('statUnidades').textContent = hayInv ? sum(inventario, p => p.cantidadActual).toLocaleString('es-BO', { maximumFractionDigits: 2 }) : dash;
    $('statRefs').textContent = hayInv ? inventario.length : dash;
    $('statBajo').textContent = hayInv ? bajos.length : dash;
    $('statTrabPend').textContent = trabajos.length ? trabajos.filter(t => t.estado === 'Pendiente').length : dash;

    const minimo = STOCK_BAJO.toLocaleString('es-BO');
    $('listaAlertas').innerHTML = bajos.length
        ? bajos.map(p => {
            const cant = Number(p.cantidadActual) || 0;
            const cantTxt = cant.toLocaleString('es-BO', { maximumFractionDigits: 2 });
            const unidad = esc(p.unidad || 'u.');
            const nivel = Math.min(100, Math.max(0, Math.round((cant / STOCK_BAJO) * 100)));
            const aviso = cant <= 0
                ? `Agotado · mínimo ${minimo} ${unidad}`
                : `${cant === 1 ? 'Queda' : 'Quedan'} ${cantTxt} ${unidad} · mínimo ${minimo} ${unidad}`;
            return `<li class="producto">
                <div class="anillo" style="--nivel:${nivel}"><strong>${cantTxt}</strong></div>
                <div class="producto-info">
                    <h3>${esc(p.nombre)}</h3>
                    <p>${esc(p.categoria)} · ${esc(p.ubicacion)}</p>
                    <p class="aviso">${aviso}</p>
                </div>
                <button type="button" class="reponer" onclick="reponerProducto('${p.id}')">Reponer</button>
            </li>`;
        }).join('')
        : `<li class="alertas-vacio">${ic('check', 'lg')}Todo el inventario tiene stock suficiente.</li>`;

    $('listaUltimos').innerHTML = renderUltimosMovimientos(historial.slice(0, 6));
}

// =====================================================
// INVENTARIO · PRODUCTOS
// =====================================================
// ---------- Gráfico: ventas de los últimos 7 días (valores siempre visibles) ----------
function renderGraficoSemana() {
    const cont = $('chartSemana');
    if (!cont) return;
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
        if (dia) { dia.total += Number(v.total) || 0; dia.n++; }
    });
    const total = dias.reduce((s, d) => s + d.total, 0);
    const max = Math.max(...dias.map(d => d.total));
    const mejor = max > 0 ? dias.find(d => d.total === max) : null;
    const etiquetaDia = d => {
        if (d.hoy) return 'Hoy';
        const wd = d.d.toLocaleDateString('es-BO', { weekday: 'short' }).replace(/\./g, '').trim();
        return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${d.d.getDate()}`;
    };
    const fmtBs0 = n => 'Bs ' + (Number(n) || 0).toLocaleString('es-BO', { maximumFractionDigits: 0 });
    const maxBarra = max > 0 ? max : 1;
    const filas = dias.map(d => {
        const esMejor = mejor && d.key === mejor.key;
        return `<li${esMejor ? ' class="mejor"' : ''}>
            <span>${esc(etiquetaDia(d))}</span>
            <div class="pista"><i class="barra" style="--v:${d.total}"></i></div>
            <b>${fmtBs0(d.total)}</b>
        </li>`;
    }).join('');
    cont.innerHTML = `
        <div class="resumen">
            <div class="dato principal"><span>Total de la semana</span><strong>${bs(total)}</strong></div>
            <div class="dato"><span>Promedio por día</span><strong>${bs(total / 7)}</strong></div>
            <div class="dato"><span>Mejor día</span><strong>${mejor ? esc(etiquetaDia(mejor)) : '—'}</strong></div>
        </div>
        <ul class="dias" style="--max:${maxBarra}">${filas}</ul>`;
}

function cambiarTab(tab) {
    tabActual = tab;
    $('tabRepuestos').classList.toggle('active', tab === 'productos');
    $('tabServicios').classList.toggle('active', tab === 'servicios');
    renderInventario();
}

function calcMargenForm() {
    const c = num($('precioCompra').value), v = num($('precioVenta').value);
    const cant = num($('cantidadActual')?.value);
    // Costo total e Importe: los mismos valores que se usan en la proforma.
    const costoTotal = cant * c, ventaTotal = cant * v;
    const descuento = Math.min(ventaTotal, Math.max(0, num($('descuentoProducto')?.value)));
    const importe = ventaTotal - descuento;
    const poner = (id, valor) => {
        const el = $(id);
        if (!el) return;
        el.value = (cant > 0 && (c || v)) ? dosDec(valor) : '';
    };
    poner('importeCosto', costoTotal);
    poner('importeVenta', importe);
    const gananciaTotal = importe - costoTotal;
    const elImp = $('importeForm');
    if (elImp) {
        if (!(cant > 0) || (!c && !v)) {
            elImp.textContent = 'Costo total: — · Importe: —';
            elImp.classList.remove('neg');
        } else {
            elImp.textContent = `Costo total: ${bs(costoTotal)} · Importe: ${bs(importe)}`;
            elImp.classList.toggle('neg', gananciaTotal < 0);
        }
    }
    const el = $('margenForm');
    if (!el) return;
    if (!v) { el.textContent = 'Margen de ganancia: —'; el.classList.remove('neg'); return; }
    const g = v - c, m = (g / v) * 100;
    el.textContent = `Ganancia por unidad: ${bs(g)} · Margen: ${m.toFixed(1)}%`;
    el.classList.toggle('neg', g < 0);
}

// Dígito verificador de EAN-13.
function ean13Check(d12) {
    let s = 0;
    for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 === 0 ? 1 : 3);
    return String((10 - (s % 10)) % 10);
}
// Códigos nuevos en formato EAN-13 (13 dígitos, como los de los productos del súper):
// los lee cualquier lector y también la cámara del teléfono.
const esEAN13 = c => /^\d{13}$/.test(String(c || ''));
function generarCodigoEAN13() {
    let c;
    do {
        let base = '20';                       // prefijo de uso interno
        for (let i = 0; i < 10; i++) base += Math.floor(Math.random() * 10);
        c = base + ean13Check(base);
    } while (inventario.some(p => p.codigo === c));
    return c;
}
// Los códigos nuevos vuelven al formato de siempre (TM + números).
// Los códigos se generan en formato EAN-13 (13 números), el mismo tipo que traen
// los envases: es el único que leen los lectores de mano configurados para comercio.
// Un código con letras (TM...) no lo lee ese tipo de lector.
function generarCodigo() { return generarCodigoEAN13(); }

// Pasa los códigos viejos (TM...) al formato EAN-13 que leen todos los lectores.
async function adaptarCodigosParaLector() {
    // No se tocan los códigos que vienen del envase (8, 12, 13 o 14 dígitos).
    const viejos = inventario.filter(p => !esCodigoDeFabrica(p.codigo)).length;
    if (!viejos) { toast('info', 'Todos los códigos ya son del tipo EAN-13'); return; }
    const r = await Swal.fire({
        icon: 'question', title: 'Cambiar códigos al formato EAN-13',
        html: `<div style="font-size:14px;line-height:1.6;text-align:left">Se cambiarán los códigos de <b>${viejos}</b> producto(s) al formato EAN-13 (el mismo que traen los envases), que es el único que lee tu lector.<br><br>Los productos que ya tienen el código del envase <b>no se tocan</b>.<br><br>Después hay que <b>imprimir las etiquetas nuevas</b>: las viejas (TM...) dejan de andar.</div>`,
        showCancelButton: true, confirmButtonText: 'Sí, cambiar', cancelButtonText: 'Cancelar', confirmButtonColor: '#0b1f3a'
    });
    if (!r.isConfirmed) return;
    let n = 0;
    inventario.forEach(p => { if (!esCodigoDeFabrica(p.codigo)) { p.codigo = generarCodigoEAN13(); n++; } });
    persistir(); render();
    Swal.fire({ icon: 'success', title: 'Listo', text: `Se actualizaron ${n} producto(s). Imprimí las etiquetas nuevas.` });
}
function generarCodigoForm() { codigoEscaneadoValor = ''; $('codigoRepuesto').value = generarCodigo(); actualizarVistaCodigo(); }

// Código que vino del envase (escaneado): se guarda tal cual, sin pasarlo a EAN-13.
let codigoEscaneadoValor = '';
let lectorFormulario = null;
let esperandoPistola = false, pistolaEnCurso = false;

// En el celular se escanea con la cámara; en la compu, con la pistola lectora.
function esDispositivoMovil() {
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua)) return true;
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: coarse)').matches;
}

// ¿Este dispositivo puede escanear con la cámara? Solo se avisa en pantalla
// cuando NO puede (error real); cuando sí puede no se muestra ningún banner:
// basta el botón «Escanear con cámara» y la etiqueta del campo.
function estadoEscanerDispositivo() {
    const movil = esDispositivoMovil();
    const apiCamara = typeof navigator !== 'undefined' && navigator.mediaDevices
        && typeof navigator.mediaDevices.getUserMedia === 'function';
    const conexionSegura = typeof window === 'undefined' || window.isSecureContext !== false;
    const libreria = typeof Html5Qrcode !== 'undefined';
    if (!movil) {
        // En computadora no se muestra aviso: el campo se usa con la pistola lectora.
        return { tipo: 'pistola', icono: 'barcode', texto: '' };
    }
    if (!libreria) return { tipo: 'aviso', icono: 'alert', texto: 'Este dispositivo no puede usar la cámara: no se cargó el lector.' };
    if (!conexionSegura) return { tipo: 'aviso', icono: 'alert', texto: 'Este dispositivo no puede usar la cámara: hay que abrir el sistema con https.' };
    if (!apiCamara) return { tipo: 'aviso', icono: 'alert', texto: 'Este dispositivo no puede usar la cámara: el navegador no la permite.' };
    return { tipo: 'camara', icono: 'camera', texto: '' };
}

function pintarModoEscaneo() {
    const e = estadoEscanerDispositivo();
    ['modoEscaneoVentas', 'modoEscaneoForm', 'modoEscaneoProforma'].forEach(id => {
        const el = $(id);
        if (!el) return;
        if (!e.texto) { el.style.display = 'none'; el.innerHTML = ''; return; }
        el.style.display = '';
        el.className = 'scan-modo ' + e.tipo;
        el.innerHTML = ic(e.icono) + `<span>${esc(e.texto)}</span>`;
    });
}

// Botón Escanear del formulario de producto.
function escanearCodigo() {
    if (esDispositivoMovil()) { escanearCodigoFormulario(); return; }   // cámara del celular
    const inp = $('codigoRepuesto');
    if (!inp) return;
    esperandoPistola = true;
    pistolaEnCurso = true;
    inp.focus();
    inp.select();
    const btn = $('btnEscanearCodigo');
    if (btn) {
        if (!btn.dataset.texto) btn.dataset.texto = btn.innerHTML;
        btn.innerHTML = ic('barcode') + ' Esperando pistola…';
    }
    toast('info', 'Pasá la pistola por el código del envase.', 2500);
}

// Vuelve el botón a su estado normal cuando ya se leyó el código.
function terminarPistola() {
    if (!esperandoPistola) return;
    esperandoPistola = false;
    const btn = $('btnEscanearCodigo');
    if (btn && btn.dataset.texto) btn.innerHTML = btn.dataset.texto;
}

// Escanea el código de fábrica del producto mientras se está creando/editando:
// lo leído queda en el campo de código para guardarlo con los demás datos.
async function escanearCodigoFormulario() {
    if (typeof Html5Qrcode === 'undefined') {
        Swal.fire({ icon: 'error', title: 'Escáner no disponible', text: 'No se cargó la librería del lector. Escribí el código del envase a mano.' });
        return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        Swal.fire({ icon: 'info', title: 'Cámara no disponible', text: 'El navegador no permite usar la cámara acá. Abrí el sistema desde http://localhost o HTTPS, o escribí el código a mano.' });
        return;
    }
    await Swal.fire({
        title: 'Escanear código del producto',
        html: `<div id="lectorFormulario" style="width:100%"></div>
            <p style="font-size:13px;color:#6b7a90;margin-top:8px">Apuntá la cámara al código de barras que viene en el envase.</p>`,
        showCancelButton: true,
        confirmButtonText: 'Cerrar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#0b1f3a',
        cancelButtonColor: '#e8eded',
        didOpen: () => iniciarLectorFormulario(),
        willClose: () => detenerLectorFormulario()
    });
    await detenerLectorFormulario();
}

async function iniciarLectorFormulario() {
    try {
        lectorFormulario = nuevoLectorHtml5('lectorFormulario');
        const confirmar = crearDetectorEstable(codigo => {
            beep();
            destelloEscaneo();
            codigoEscaneadoValor = codigo;
            $('codigoRepuesto').value = codigo;
            actualizarVistaCodigo();
            detenerLectorFormulario();
            Swal.close();
            toast('success', `Código leído: ${codigo}`);
        });
        await lectorFormulario.start({ facingMode: 'environment' }, opcionesCamaraHtml5(), txt => confirmar(txt), () => {});
    } catch {
        lectorFormulario = null;
        Swal.fire({ icon: 'error', title: 'No se pudo abrir la cámara', text: 'Verifique los permisos del navegador. La cámara requiere abrir el sistema desde http://localhost o HTTPS.' });
    }
}

async function detenerLectorFormulario() {
    if (!lectorFormulario) return;
    try { await lectorFormulario.stop(); lectorFormulario.clear(); } catch { /* ya detenida */ }
    lectorFormulario = null;
}

// Los códigos que vienen de fábrica en el envase se respetan tal cual:
// EAN-8 (8 dígitos), UPC-A (12), EAN-13 (13) e ITF-14 (14).
// Si se cambian, después el lector no encuentra el producto.
function esCodigoDeFabrica(c) {
    const s = String(c || '');
    if (!/^\d+$/.test(s)) return false;
    return s.length === 8 || s.length === 12 || s.length === 13 || s.length === 14;
}

// Un código numérico corto (escrito a mano, inventado) se completa a EAN-13,
// que es el formato que leen los lectores de mano de comercio.
function normalizarCodigoEscrito(codigo) {
    const c = String(codigo || '').trim();
    if (!c) return '';
    if (esCodigoDeFabrica(c)) return c;
    if (/^\d+$/.test(c) && c.length <= 12) {
        const base = ('2' + c).padStart(12, '0').slice(0, 12);
        return base + ean13Check(base);
    }
    return c;   // con letras queda igual (ese formato loe otro tipo de lector)
}

// Muestra la imagen del código de barras en el formulario y habilita el botón de imprimir.
function actualizarVistaCodigo() {
    const box = $('codigoPreview'), btn = $('btnImprimirCodigo');
    if (!box || !btn) return;
    const escrito = $('codigoRepuesto').value.trim();
    if (!escrito) {
        box.innerHTML = '<span class="codigo-vacio">Sin código aún. Generá o escribí uno.</span>';
        btn.style.display = 'none';
        return;
    }
    const codigo = escrito === codigoEscaneadoValor ? escrito : normalizarCodigoEscrito(escrito);
    try {
        const aviso = codigo !== escrito
            ? `<div style="font-size:12px;color:#6b7a90;margin-top:6px">Se guardará como <b>${esc(codigo)}</b> (formato EAN-13)</div>`
            : '';
        box.innerHTML = crearSVGBarras(codigo, 56) + aviso;
        btn.style.display = '';
    } catch {
        box.innerHTML = '<span class="codigo-vacio">Código no válido para código de barras.</span>';
        btn.style.display = 'none';
    }
}

// Imprime la etiqueta con el código del formulario (antes de guardar).
function imprimirEtiquetaForm() {
    const escrito = $('codigoRepuesto').value.trim();
    const codigo = escrito === codigoEscaneadoValor ? escrito : normalizarCodigoEscrito(escrito);
    if (!codigo) return;
    const nombre = $('nombreRepuesto').value.trim() || 'Producto';
    imprimirEtiqueta(codigo, nombre, false);
}

// Devuelve la foto comprimida (data URL JPEG) o '' si no se pudo leer.
// Siempre resuelve: si el navegador no puede decodificar la imagen (por ejemplo
// un HEIC de iPhone) avisa en vez de quedarse colgado sin guardar la foto.
function comprimirImagen(file, max = 360) {
    // Dibuja la imagen en un canvas y devuelve un JPEG liviano (data URL).
    const dibujar = fuente => {
        const w = fuente.width || fuente.naturalWidth || 0;
        const h = fuente.height || fuente.naturalHeight || 0;
        if (!w || !h) return '';
        const k = Math.min(1, max / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * k));
        c.height = Math.max(1, Math.round(h * k));
        c.getContext('2d').drawImage(fuente, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.72);
    };
    return new Promise(resolve => {
        let listo = false;
        const terminar = v => { if (!listo) { listo = true; resolve(v); } };
        // Segundo intento (formatos que el <img> no abre, como HEIC en algunos equipos).
        const porBitmap = async () => {
            try {
                if (typeof createImageBitmap !== 'function') { terminar(''); return; }
                const bmp = await createImageBitmap(file);
                const url = dibujar(bmp);
                try { if (bmp.close) bmp.close(); } catch { /* sin cierre */ }
                terminar(url);
            } catch { terminar(''); }
        };
        try {
            const r = new FileReader();
            r.onerror = porBitmap;
            r.onload = e => {
                const img = new Image();
                img.onerror = porBitmap;
                img.onload = () => { try { terminar(dibujar(img)); } catch { terminar(''); } };
                img.src = e.target.result;
            };
            r.readAsDataURL(file);
        } catch { porBitmap(); }
        // Red de seguridad: a los 10 segundos se rinde y avisa.
        setTimeout(() => terminar(''), 10000);
    });
}
// Mientras la foto se está comprimiendo, el guardado del producto la espera
// (así nunca se guarda un producto sin la foto que el usuario acaba de elegir).
let fotoCargando = null;
function cargarFoto(input) {
    const f = input.files[0]; if (!f) return null;
    input.value = '';
    fotoCargando = (async () => {
        const comprimida = await comprimirImagen(f);
        if (!comprimida) {
            Swal.fire({
                icon: 'warning',
                title: 'No se pudo leer la foto',
                text: 'Ese formato de imagen no se puede procesar (por ejemplo HEIC de iPhone). Probá con una foto JPG o PNG.',
                confirmButtonColor: '#0b1f3a'
            });
            return false;
        }
        fotoTemp = comprimida;
        pintarFotoForm();
        return true;
    })();
    return fotoCargando;
}
function quitarFoto() { fotoTemp = ''; pintarFotoForm(); }
function pintarFotoForm() {
    const box = $('fotoPreview');
    box.style.backgroundImage = fotoTemp ? `url(${fotoTemp})` : '';
    box.classList.toggle('has-img', !!fotoTemp);
}

function limpiarFormProducto() {
    ['nombreRepuesto', 'codigoRepuesto', 'cantidadActual', 'precioCompra', 'precioVenta', 'ubicacionRepuesto', 'marcaRepuesto', 'codigoInternoRepuesto'].forEach(i => { if ($(i)) $(i).value = ''; });
    if ($('descuentoProducto')) $('descuentoProducto').value = 0;
    fotoTemp = ''; editandoId = null; codigoEscaneadoValor = ''; terminarPistola();
    pintarFotoForm(); calcMargenForm();
    $('tituloFormProducto').textContent = 'Nuevo producto';
    $('btnGuardarProducto').innerHTML = ic('check') + 'Guardar producto';
    $('btnCancelarEdicion').style.display = 'none';
    actualizarVistaCodigo();
}
function cancelarEdicion() { limpiarFormProducto(); }

// ---------- Campos obligatorios del registro de producto ----------
// Orden en que se piden: los datos del producto primero y luego stock y precios.
const CAMPOS_PRODUCTO = [
    { id: 'nombreRepuesto', etiqueta: 'Nombre del producto' },
    { id: 'codigoRepuesto', etiqueta: 'Código de barras' },
    { id: 'marcaRepuesto', etiqueta: 'Marca' },
    { id: 'cantidadActual', etiqueta: 'Cantidad' },
    { id: 'precioCompra', etiqueta: 'Precio de compra' },
    { id: 'precioVenta', etiqueta: 'Precio de venta' },
    { id: 'ubicacionRepuesto', etiqueta: 'Ubicación' }
];

function marcarCampoFaltante(el, falta) {
    const caja = el && el.closest ? el.closest('.field') : null;
    if (caja) caja.classList.toggle('campo-falta', !!falta);
}

function limpiarCamposFaltantes(contenedorId) {
    document.querySelectorAll(`#${contenedorId} .campo-falta`).forEach(c => c.classList.remove('campo-falta'));
}

// Devuelve la lista de campos sin llenar (o con un valor que no sirve) para que
// la alerta diga exactamente cuál falta.
function faltantesProducto() {
    const faltan = [];
    CAMPOS_PRODUCTO.forEach(c => {
        const el = $(c.id); if (!el) return;
        const v = String(el.value == null ? '' : el.value).trim();
        if (!v) { faltan.push({ el, etiqueta: c.etiqueta, motivo: 'vacío' }); return; }
        if (el.type === 'number') {
            const n = Number(v);
            if (!isFinite(n)) { faltan.push({ el, etiqueta: c.etiqueta, motivo: 'valor no válido' }); return; }
            // El costo puede ser 0 (donación); el resto debe ser mayor que 0.
            // Al editar se admite cantidad 0 para dejar el producto agotado.
            const ceroPermitido = c.id === 'precioCompra' || (c.id === 'cantidadActual' && editandoId);
            if (n <= 0 && !ceroPermitido) faltan.push({ el, etiqueta: c.etiqueta, motivo: 'en cero (debe ser mayor a 0)' });
        }
    });
    return faltan;
}

// Marca los campos, lleva el cursor al primero que falta y muestra la alerta
// con el nombre del campo (uno solo o la lista si son varios).
function avisarCamposFaltantes(faltan, que) {
    faltan.forEach(f => marcarCampoFaltante(f.el, true));
    const primero = faltan[0].el;
    if (primero && primero.focus) {
        try { primero.focus({ preventScroll: true }); } catch { primero.focus(); }
        if (primero.scrollIntoView) primero.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    if (faltan.length === 1) {
        const f = faltan[0];
        Swal.fire({
            icon: 'warning',
            title: `Falta el campo: ${f.etiqueta}`,
            html: `<p>El campo <b>${esc(f.etiqueta)}</b> está ${esc(f.motivo)}. Complétalo para ${esc(que)}.</p>`,
            confirmButtonText: 'Revisar'
        });
        return;
    }
    // En la lista basta el nombre; solo se agrega el detalle si el valor no sirve
    // (por ejemplo «en cero»), no cuando simplemente está vacío.
    const lista = faltan.map(f => `<li><b>${esc(f.etiqueta)}</b>${f.motivo === 'vacío' ? '' : `<span>${esc(f.motivo)}</span>`}</li>`).join('');
    Swal.fire({
        icon: 'warning',
        title: `Faltan ${faltan.length} campos`,
        html: `<p>Completa estos campos para ${esc(que)}:</p><ul class="falta-lista">${lista}</ul>`,
        confirmButtonText: 'Revisar'
    });
}

async function agregarRepuesto() {
    // Si la foto recién elegida todavía se está procesando, se espera antes de guardar.
    if (fotoCargando) { try { await fotoCargando; } catch { /* sin foto */ } fotoCargando = null; }
    const nombre = $('nombreRepuesto').value.trim();
    const cantidad = parseFloat($('cantidadActual').value);
    const unidad = $('unidadRepuesto').value;
    const categoria = $('categoriaRepuesto').value;
    const precioCompra = Math.max(0, num($('precioCompra').value));
    const precioVenta = Math.max(0, num($('precioVenta').value));
    const ubicacion = $('ubicacionRepuesto').value.trim() || 'Sin asignar';
    const marca = ($('marcaRepuesto')?.value || '').trim();
    const codigoInterno = ($('codigoInternoRepuesto')?.value || '').trim();
    const descuento = Math.max(0, num($('descuentoProducto')?.value));
    const costoTotal = Math.round(cantidad * precioCompra * 100) / 100;
    const importe = Math.max(0, Math.round((cantidad * precioVenta - descuento) * 100) / 100);
    // Si el código vino escaneado del envase se guarda tal cual (es el de fábrica).
    const codigoEscrito = $('codigoRepuesto').value.trim();
    const codigo = codigoEscrito && codigoEscrito === codigoEscaneadoValor ? codigoEscrito : normalizarCodigoEscrito(codigoEscrito);
    if (codigo) { $('codigoRepuesto').value = codigo; }

    limpiarCamposFaltantes('cardProducto');
    const faltan = faltantesProducto();
    if (faltan.length) { avisarCamposFaltantes(faltan, 'guardar el producto'); return; }
    if (precioVenta > 0 && precioVenta < precioCompra) {
        Swal.fire({ icon: 'info', title: 'Atención', text: 'El precio de venta es menor al de compra; se registrará con pérdida.', timer: 2500, showConfirmButton: false });
    }
    if (codigo && inventario.some(p => p.codigo.toLowerCase() === codigo.toLowerCase() && p.id !== editandoId)) {
        Swal.fire({ icon: 'error', title: 'Código duplicado', text: 'Ya existe otro producto con ese código de barras.' }); return;
    }
    if (codigoInterno && inventario.some(p => String(p.codigoInterno || '').toLowerCase() === codigoInterno.toLowerCase() && p.id !== editandoId)) {
        Swal.fire({ icon: 'error', title: 'Código interno duplicado', text: `El código interno ${codigoInterno} ya lo usa otro producto.` }); return;
    }

    // La foto se sube a Object Storage y en el estado queda solo la URL.
    const fotoFinal = await resolverFoto(fotoTemp);

    if (editandoId) {
        const p = inventario.find(x => x.id === editandoId);
        const fotoAntes = p.foto || '';
        Object.assign(p, { nombre, cantidadActual: cantidad, unidad, categoria, precioCompra, precioVenta, ubicacion, codigo, marca, codigoInterno, descuento, costoTotal, importe, foto: fotoFinal });
        // Solo se avisa que la foto se quitó a propósito: así el servidor no la
        // restaura desde la base creyendo que es un dispositivo desactualizado.
        if (!fotoFinal && fotoAntes) p.fotoQuitada = true; else delete p.fotoQuitada;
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
            if (marca) existente.marca = marca;
            if (codigoInterno) existente.codigoInterno = codigoInterno;
            if (fotoFinal) existente.foto = fotoFinal;
            existente.descuento = descuento;
            recalcularImporteProducto(existente);
            mov('stock', `Abastecimiento: +${cantidad} ${unidad} a "${existente.nombre}"`, cantidad * existente.precioCompra);
            toast('success', `${existente.nombre}: ${existente.cantidadActual} ${unidad}`);
        } else {
            const nuevo = { id: uid('PROD'), nombre, cantidadActual: cantidad, unidad, precioCompra, precioVenta, categoria, ubicacion, codigo: codigo || generarCodigo(), marca, codigoInterno, descuento, costoTotal, importe, foto: fotoFinal };
            inventario.push(nuevo);
            mov('stock', `Nuevo producto "${nombre}" · ${cantidad} ${unidad} · ${categoria}`, cantidad * precioCompra);
            toast('success', 'Producto registrado exitosamente', 5000);
        }
    }
    persistir(); limpiarFormProducto(); render();
}

function editarProducto(id) {
    const p = inventario.find(x => x.id === id); if (!p) return;
    editandoId = id; fotoTemp = p.foto || ''; codigoEscaneadoValor = '';
    $('nombreRepuesto').value = p.nombre; $('codigoRepuesto').value = p.codigo;
    if ($('marcaRepuesto')) $('marcaRepuesto').value = p.marca || '';
    if ($('codigoInternoRepuesto')) $('codigoInternoRepuesto').value = p.codigoInterno || '';
    $('cantidadActual').value = p.cantidadActual; $('unidadRepuesto').value = p.unidad;
    $('precioCompra').value = p.precioCompra; $('precioVenta').value = p.precioVenta;
    if ($('descuentoProducto')) $('descuentoProducto').value = Number(p.descuento) || 0;
    $('categoriaRepuesto').value = p.categoria; $('ubicacionRepuesto').value = p.ubicacion === 'Sin asignar' ? '' : p.ubicacion;
    pintarFotoForm(); calcMargenForm();
    actualizarVistaCodigo();
    $('tituloFormProducto').textContent = 'Editando producto';
    $('btnGuardarProducto').innerHTML = ic('check') + 'Actualizar producto';
    $('btnCancelarEdicion').style.display = '';
    $('cardProducto').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function reponerProducto(id) {
    const p = inventario.find(x => x.id === id);
    if (!p) return;
    irA('inventario');
    cambiarTab('productos');
    editarProducto(id);
    const input = $('cantidadActual');
    if (input) {
        input.focus();
        if (typeof input.select === 'function') input.select();
    }
}

async function eliminarRepuesto(id) {
    if (soloAdmin()) return;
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

// Miniatura del producto: muestra la foto guardada y, si no hay o no carga,
// el ícono de su categoría.
function miniaturaHTML(p) {
    const icono = ic(ICONO_CAT[p.categoria] || 'box');
    const foto = String((p && p.foto) || '');
    if (!foto) return `<div class="item-thumb"><span class="thumb-ic">${icono}</span></div>`;
    return `<div class="item-thumb has-foto"><span class="thumb-ic">${icono}</span>`
        + `<img src="${esc(foto)}" alt="${esc(p.nombre || '')}" loading="lazy" onerror="this.parentElement.classList.remove('has-foto');this.remove()"></div>`;
}

function nivelStock(cantidad) {
    if (cantidad <= 0) return ['low', 'Agotado'];
    if (cantidad <= STOCK_BAJO) return ['low', 'Stock bajo'];
    if (cantidad <= 10) return ['mid', 'Reponer pronto'];
    return ['ok', 'En stock'];
}

// ---------- Alerta diaria de productos sin stock ----------
function productosSinStock() {
    return inventario.filter(p => Number(p.cantidadActual) <= 0);
}

function aplicarReposicionStock(repuestos) {
    let actualizados = 0;
    comoArray(repuestos).forEach(r => {
        const p = inventario.find(x => x.id === r.id);
        const cantidad = Math.max(0, num(r.cantidad));
        if (!p || cantidad <= 0) return;
        p.cantidadActual = Math.round((num(p.cantidadActual) + cantidad) * 1000) / 1000;
        recalcularImporteProducto(p);
        mov('stock', `Reposición: +${cantidad} ${p.unidad} a "${p.nombre}"`, cantidad * p.precioCompra);
        actualizados++;
    });
    if (!actualizados) return 0;
    persistir();
    render();
    return actualizados;
}

// Muestra una sola vez por día un aviso animado para reponer los productos agotados.
function mostrarAlertaStockDiaria() {
    const sinStock = productosSinStock();
    if (!sinStock.length || typeof Swal === 'undefined') return false;
    if (typeof Swal.isVisible === 'function' && Swal.isVisible()) return false;

    const hoy = hoyISO();
    if (alertaStockDia === hoy) return false;
    alertaStockDia = hoy;

    const filas = sinStock.map((p, i) => `
        <div class="stock-alert-row" style="--i:${i}">
            ${miniaturaHTML(p)}
            <div class="stock-alert-info">
                <b>${esc(p.nombre)}</b>
                <small>${esc(p.categoria)} · ${esc(p.ubicacion || 'Sin asignar')}</small>
            </div>
            <label class="stock-alert-input">
                <span>Agregar</span>
                <input id="stockAlertQty${i}" type="number" class="stock-alert-qty" min="0" step="any" inputmode="decimal" placeholder="0" aria-label="Cantidad a reponer de ${esc(p.nombre)}">
            </label>
        </div>`).join('');
    const aviso = sinStock.length === 1
        ? 'Este producto está agotado. Ingresá la cantidad que repusiste para volver a venderlo.'
        : 'Estos productos están agotados. Ingresá la cantidad que repusiste para volver a venderlos.';

    Swal.fire({
        title: 'Productos sin stock',
        html: `<div class="stock-alert">
            <div class="stock-alert-icon">${ic('alert')}</div>
            <p class="stock-alert-copy">${aviso}</p>
            <div class="stock-alert-list">${filas}</div>
        </div>`,
        showCancelButton: true,
        confirmButtonText: 'Añadir stock',
        cancelButtonText: 'Más tarde',
        confirmButtonColor: '#0e4a52',
        cancelButtonColor: '#e8eded',
        customClass: {
            popup: 'stock-alert-popup',
            confirmButton: 'stock-alert-confirm',
            cancelButton: 'stock-alert-cancel'
        },
        focusConfirm: false,
        preConfirm: () => {
            const repos = sinStock.map((p, i) => {
                const inp = document.getElementById(`stockAlertQty${i}`);
                return { id: p.id, cantidad: parseFloat(inp ? inp.value : '') };
            }).filter(x => isFinite(x.cantidad) && x.cantidad > 0);
            if (!repos.length) {
                Swal.showValidationMessage('Ingresá una cantidad mayor a 0 en al menos un producto.');
                return false;
            }
            return repos;
        }
    }).then(r => {
        if (!r || !r.isConfirmed || !Array.isArray(r.value)) return;
        const n = aplicarReposicionStock(r.value);
        if (n) toast('success', `Stock actualizado: ${n} producto${n === 1 ? '' : 's'}`);
    });
    return true;
}

// Orden alfabético por nombre, con los números en orden natural
// ("Producto 2" va antes que "Producto 10").
function ordenarPorNombre(lista) {
    return [...lista].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { numeric: true, sensitivity: 'base' }));
}

function renderInventario() {
    const cont = $('listaInventario');
    const q = norm($('buscadorRepuestos').value).trim();
    $('cardProducto').style.display = tabActual === 'productos' ? '' : 'none';
    $('cardServicio').style.display = tabActual === 'servicios' ? '' : 'none';
    $('btnFiltroFaltantes').style.display = tabActual === 'productos' ? '' : 'none';
    $('cntProd').textContent = inventario.length;
    $('cntServ').textContent = servicios.length;

    const vacio = `<div class="empty">${ic('search')}<div>No se encontraron resultados</div></div>`;

    if (tabActual === 'productos') {
        const lista = ordenarPorNombre(inventario.filter(p => {
            const t = norm([p.nombre, p.ubicacion, p.categoria, p.codigo].join(' ')).includes(q);
            return t && (!verSoloFaltantes || p.cantidadActual <= STOCK_BAJO);
        }));
        if (!lista.length) { cont.innerHTML = vacio; return; }

        cont.innerHTML = lista.map(p => {
            const [cls, label] = nivelStock(p.cantidadActual);
            const porc = Math.min(100, Math.max(p.cantidadActual ? 6 : 0, Math.round(p.cantidadActual / 20 * 100)));
            return `
            <article class="item-card">
                ${miniaturaHTML(p)}
                <div class="item-body">
                    <div class="item-name">${esc(p.nombre)}<span class="tag-cat">${esc(p.categoria)}</span></div>
                    <div class="item-meta">
                        <span>${ic('barcode')}${esc(p.codigo || 'sin código')}</span>
                        ${p.marca ? `<span>${ic('tag')}Marca ${esc(p.marca)}</span>` : ''}
                        ${p.codigoInterno ? `<span>${ic('list')}Cód. interno ${esc(p.codigoInterno)}</span>` : ''}
                        <span>${ic('pin')}Ubicación ${esc(p.ubicacion || '—')}</span>
                        <span>Mín. ${STOCK_BAJO} ${esc(p.unidad)}</span>
                    </div>
                    <div class="item-prices">
                        <div class="price-main">
                            <span class="lbl">Venta</span>
                            <span class="to">${bs(p.precioVenta)}</span>
                            <span class="from">Costo ${bs(p.precioCompra)}</span>
                        </div>
                        <div class="price-stats">
                            <div class="stat"><span class="lbl">Costo total</span><span class="val">${bs((Number(p.cantidadActual) || 0) * (Number(p.precioCompra) || 0))}</span></div>
                            <div class="stat"><span class="lbl">Descuento</span><span class="val">${bs(Math.max(0, Number(p.descuento) || 0))}</span></div>
                            <div class="stat importe"><span class="lbl">Importe</span><span class="val">${bs(Math.max(0, (Number(p.cantidadActual) || 0) * (Number(p.precioVenta) || 0) - (Number(p.descuento) || 0)))}</span></div>
                        </div>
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
        const lista = ordenarPorNombre(servicios.filter(s => norm(s.nombre).includes(q)));
        if (!lista.length) { cont.innerHTML = vacio; return; }
        cont.innerHTML = lista.map(s => `
            <article class="item-card service">
                <div class="item-thumb">${ic('wrench')}</div>
                <div class="item-body">
                    <div class="item-name">${esc(s.nombre)}<span class="tag-cat">Servicio</span></div>
                    <div class="item-meta"><span>${ic('wrench')}Servicio / mano de obra</span></div>
                    <div class="item-prices"><div class="price-main"><span class="lbl">Precio</span><span class="to">${bs(s.precio)}</span></div></div>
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
    limpiarCamposFaltantes('cardServicio');
    const nomEl = $('nombreServicio'), preEl = $('precioServicio');
    const faltan = [];
    if (!String(nomEl.value || '').trim()) faltan.push({ el: nomEl, etiqueta: 'Nombre del servicio', motivo: 'vacío' });
    const pv = String(preEl.value || '').trim();
    if (!pv) faltan.push({ el: preEl, etiqueta: 'Precio de venta', motivo: 'vacío' });
    else if (!(Number(pv) > 0)) faltan.push({ el: preEl, etiqueta: 'Precio de venta', motivo: 'en cero (debe ser mayor a 0)' });
    if (faltan.length) { avisarCamposFaltantes(faltan, 'guardar el servicio'); return; }
    const nombre = nomEl.value.trim();
    const precio = parseFloat(preEl.value);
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
function crearSVGBarras(codigo, alto = 70, grande = false) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    // EAN-13 si el código tiene 13 dígitos; si no, CODE128.
    const formato = esEAN13(codigo) ? 'EAN13' : 'CODE128';
    JsBarcode(svg, codigo, {
        format: formato, height: alto, displayValue: true,
        fontSize: grande ? 22 : 16, margin: grande ? 14 : 8, width: grande ? 3 : 2
    });
    return svg.outerHTML;
}
// Etiqueta imprimible. La grande usa barras más anchas y más altas: es la que
// leen los lectores cuando la normal sale chica o borrosa.
function etiquetaHTML(codigo, nombre, grande = false) {
    // Sin @page: se imprime en el papel que tenga la impresora (A4, carta, 80 mm...).
    // Pedir un tamaño especial (90x62 mm) dejaba la impresora trabada: sonaba y
    // no sacaba papel. La etiqueta se centra arriba y las barras salen a su tamaño real.
    return `<!DOCTYPE html><html><head><meta charset="utf-8">`
        + `<style>html,body{margin:0;padding:6mm;box-sizing:border-box}`
        + `body{font-family:Arial;text-align:center}`
        + `.et{border:1px dashed #999;padding:${grande ? '5mm 6mm' : '4mm 5mm'};display:inline-block}`
        + `.et .n{font-weight:bold;font-size:${grande ? 26 : 18}px;margin-bottom:6px;line-height:1.2}`
        + `svg{display:block;margin:0 auto}</style></head>`
        + `<body><div class="et"><div class="n">${esc(nombre)}</div>`
        + `${crearSVGBarras(codigo, grande ? 130 : 70, grande)}</div></body></html>`;
}
// La etiqueta se imprime en un marco con el ancho real del papel:
// si el marco mide 0 px, el navegador la imprime diminuta y ningún lector la lee.
function imprimirEtiqueta(codigo, nombre, grande = false) {
    imprimirHTML(etiquetaHTML(codigo, nombre, grande), { width: grande ? '100mm' : '90mm' });
}
function verEtiqueta(id) {
    const p = inventario.find(x => x.id === id);
    if (!p || !p.codigo) { toast('info', 'El producto no tiene código'); return; }
    const svg = crearSVGBarras(p.codigo);
    Swal.fire({
        title: esc(p.nombre),
        html: `<div style="background:#fff;padding:8px">${svg}</div>`,
        showCancelButton: true, confirmButtonText: ic('printer') + ' Imprimir etiqueta', cancelButtonText: 'Cerrar', confirmButtonColor: '#0b1f3a'
    }).then(r => {
        if (r.isConfirmed) imprimirEtiqueta(p.codigo, p.nombre, false);
    });
}

// =====================================================
// VENTAS
// =====================================================
function obtenerItem(id) {
    return inventario.find(p => p.id === id) || servicios.find(s => s.id === id) || null;
}
function precioDeItem(it) { return it ? (it.precioVenta ?? it.precio ?? 0) : 0; }

// Costo total e Importe del producto: se recalculan cada vez que cambia el stock,
// los precios o el descuento, y se guardan en la base (costo_total / importe).
function recalcularImporteProducto(p) {
    if (!p) return p;
    const cant = Number(p.cantidadActual) || 0;
    const pc = Number(p.precioCompra) || 0;
    const pv = Number(p.precioVenta) || 0;
    const bruto = cant * pv;
    const desc = Math.min(bruto, Math.max(0, Number(p.descuento) || 0));
    p.costoTotal = Math.round(cant * pc * 100) / 100;
    p.importe = Math.max(0, Math.round((bruto - desc) * 100) / 100);
    return p;
}

// Lista de selección de productos (Ventas y Proformas): tabla simple y densa,
// estilo factura, con todos los campos que guarda el sistema para el producto:
// Cant. = cantidadActual (stock), Precio = precioVenta (vía precioDeItem),
// Total = Cant. × Precio, Dscto. = descuento (monto fijo en Bs, capado al total,
// el mismo campo que usa la tarjeta del inventario) e Importe = Total − Dscto.
// Los servicios solo guardan nombre y precio: sin código, U.M. ni stock (se
// muestra «—») y, al agregarse con cantidad 1, Total e Importe igualan al precio
// con Dscto. en Bs 0,00.
function pickerTableHTML(filas) {
    // Anchos por columna sobre el total de la tabla (suman 100%): con
    // table-layout: fixed el colgroup reparte todo el ancho disponible, así
    // ninguna columna absorbe el espacio sobrante (Producto) ni las demás
    // quedan amontonadas a la derecha en pantallas anchas.
    return `<div class="table-wrap picker-wrap"><table class="picker-table">`
        + `<colgroup><col style="width:3%"><col style="width:11%"><col style="width:26%"><col style="width:6%"><col style="width:8%"><col style="width:5%"><col style="width:8%"><col style="width:10%"><col style="width:8%"><col style="width:11%"><col style="width:4%"></colgroup>`
        + `<thead><tr><th class="num">Nº</th><th>Código</th><th>Producto</th><th>U.M.</th><th>Marca</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">Total</th><th class="num">Dscto.</th><th class="num">Importe</th><th></th></tr></thead>`
        + `<tbody>${filas}</tbody></table></div>`;
}

function filaPickerHTML(p, numero, handler, esServicio) {
    const sinStock = !esServicio && Number(p.cantidadActual) <= 0;
    const precio = Number(precioDeItem(p)) || 0;
    const cant = esServicio ? null : (Number(p.cantidadActual) || 0);
    const total = esServicio ? precio : cant * precio;
    const dscto = esServicio ? 0 : Math.min(total, Math.max(0, Number(p.descuento) || 0));
    const importe = Math.max(0, total - dscto);
    const marca = esServicio ? 'Servicio' : (p.marca || '—');
    // En celular, Dscto. e Importe solo se dibujan si hay descuento real.
    return `<tr class="picker-row${sinStock ? ' agotado' : ''}${dscto > 0 ? '' : ' picker-sin-desc'}" onclick="${handler}('${p.id}')">`
        + `<td class="num">${numero}</td>`
        + `<td class="picker-codigo">${esc(p.codigo || '—')}</td>`
        + `<td class="picker-nombre">${esc(p.nombre)}</td>`
        + `<td data-label="U.M.">${esc(p.unidad || '—')}</td>`
        + `<td data-label="Marca">${esc(marca)}</td>`
        + `<td data-label="Cant." class="num">${cant === null ? '—' : cant}</td>`
        + `<td data-label="Precio" class="num picker-precio">${bs(precio)}</td>`
        + `<td data-label="Total" class="num">${bs(total)}</td>`
        + `<td data-label="Dscto." class="num">${bs(dscto)}</td>`
        + `<td data-label="Importe" class="num picker-importe">${bs(importe)}</td>`
        + `<td class="picker-add-cell"><button type="button" class="picker-add" title="Agregar" aria-label="Agregar ${esc(p.nombre)}" onclick="event.stopPropagation();${handler}('${p.id}')">${ic('plus')}</button></td>`
        // Celda solo para la tarjeta del celular: código · U.M. · marca en una
        // línea; en la tabla de escritorio queda oculta (display:none).
        + `<td class="picker-meta"><span class="picker-meta-cod">${esc(p.codigo || '—')}</span>`
        + `${p.unidad ? ` · ${esc(p.unidad)}` : ''}${marca ? ` · ${esc(marca)}` : ''}</td>`
        + `</tr>`;
}

// ---------- Lista de productos en Ventas ----------
// Se muestran todos los productos del inventario, de a 5 por página, y con un
// toque se suman al carrito de venta.
let paginaVenta = 1;
const POR_PAGINA_VENTA = 5;

function productosVentaFiltrados() {
    const q = norm($('buscadorVenta')?.value || '').trim();
    const lista = q
        ? inventario.filter(p => norm([p.nombre, p.codigo, p.categoria, p.ubicacion].join(' ')).includes(q))
        : inventario;
    return ordenarPorNombre(lista);
}

function buscarVentaPagina(pagina) {
    paginaVenta = Math.max(1, Number(pagina) || 1);
    renderProductosVenta();
}

function cambiarPaginaVenta(pagina) {
    paginaVenta = Math.max(1, Number(pagina) || 1);
    renderProductosVenta();
    const card = $('listaProductosVenta');
    if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Toque en un producto: se agrega al carrito (cantidad 1).
function agregarProductoVenta(id) {
    const it = obtenerItem(id);
    if (!it) return;
    agregarProductoACarrito(it);
    if (Number(it.cantidadActual) <= 0) toast('warning', `Sin stock: ${it.nombre} (agregado igual)`);
    else toast('success', `En la venta: ${it.nombre}`);
    renderProductosVenta();
}

function renderProductosVenta() {
    const cont = $('listaProductosVenta');
    if (!cont) return;
    const lista = productosVentaFiltrados();
    const totalPag = Math.max(1, Math.ceil(lista.length / POR_PAGINA_VENTA));
    if (paginaVenta > totalPag) paginaVenta = totalPag;
    if (paginaVenta < 1) paginaVenta = 1;

    const cnt = $('ventaProdCount');
    if (cnt) cnt.textContent = `${lista.length} producto${lista.length === 1 ? '' : 's'}`;

    const paginador = $('paginacionVenta');
    if (!lista.length) {
        cont.innerHTML = `<div class="empty">${ic('search')}<div>${inventario.length ? 'No se encontraron productos' : 'Todavía no hay productos registrados'}</div></div>`;
        if (paginador) paginador.innerHTML = '';
        return;
    }

    const desde = (paginaVenta - 1) * POR_PAGINA_VENTA;
    cont.innerHTML = pickerTableHTML(lista.slice(desde, desde + POR_PAGINA_VENTA)
        .map((p, i) => filaPickerHTML(p, desde + i + 1, 'agregarProductoVenta', false)).join(''));

    if (paginador) {
        paginador.innerHTML = `
            <button type="button" class="pager-btn" aria-label="Página anterior" ${paginaVenta <= 1 ? 'disabled' : ''} onclick="cambiarPaginaVenta(${paginaVenta - 1})">${ic('arrow')}</button>
            <span class="pager-count">Página ${paginaVenta} de ${totalPag}</span>
            <button type="button" class="pager-btn" aria-label="Página siguiente" ${paginaVenta >= totalPag ? 'disabled' : ''} onclick="cambiarPaginaVenta(${paginaVenta + 1})">${ic('arrow')}</button>`;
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
        recalcularImporteProducto(it);
    }
    const bruto = cant * precio;
    // En la venta de un producto el descuento es un monto fijo en Bs (no porcentaje).
    const descuentoMonto = Math.min(bruto, Math.max(0, Number(descuento) || 0));
    const total = bruto - descuentoMonto;
    const costoUnit = esServ ? 0 : it.precioCompra;
    ventas.unshift({
        id: uid('V'), fecha: new Date().toISOString(), tipo: esServ ? 'servicio' : 'producto', itemId: id,
        nombre: it.nombre, unidad: esServ ? '' : it.unidad, cantidad: cant, precioUnit: precio,
        descuento: descuentoMonto, descuentoTipo: 'monto', descuentoMonto, costoUnit, total, costoTotal: costoUnit * cant, cliente
    });
    mov('venta', `${esServ ? 'Servicio' : 'Venta'}: ${cant} × "${it.nombre}" a ${bs(precio)}${descuentoMonto ? ` (desc. ${bs(descuentoMonto)})` : ''}${cliente ? ' · Cliente: ' + cliente : ''}`, total);
    persistir(); render();
    toast('success', `Venta registrada: ${bs(total)}`);
    return true;
}

async function quitarVenta(id, titulo, texto, etiqueta) {
    const v = ventas.find(x => x.id === id); if (!v) return;
    if (!await confirmar(titulo, texto.replace('{nombre}', v.nombre))) return;
    await animarProceso(etiqueta === 'Venta eliminada' ? 'Eliminando venta...' : 'Anulando venta...');
    let avisoStock = '';
    if (v.tipo === 'producto') {
        const p = inventario.find(x => x.id === v.itemId);
        if (p) { p.cantidadActual = Math.round((p.cantidadActual + v.cantidad) * 1000) / 1000; recalcularImporteProducto(p); }
        else avisoStock = 'El producto ya no existe en el inventario, por lo que no se pudo devolver el stock.';
    }
    ventas = ventas.filter(x => x.id !== id);
    // Si la venta vino de una proforma, se revierte el estado de conversión.
    if (v.proforma) {
        const pf = proformas.find(p => p.numero === v.proforma)
            || proformas.find(p => Array.isArray(p.ventaIds) && p.ventaIds.includes(id));
        if (pf) {
            pf.ventaIds = Array.isArray(pf.ventaIds) ? pf.ventaIds.filter(x => x !== id) : [];
            if (pf.ventaIds.length === 0) {
                pf.convertida = false;
                delete pf.convertidaEn;
                delete pf.ventaIds;
                delete pf.anuladas;
                mov('proforma', `Proforma ${pf.numero}: conversión revertida al ${etiqueta.toLowerCase()} su venta`);
            } else {
                pf.anuladas = (Number(pf.anuladas) || 0) + 1;
                mov('proforma', `Proforma ${pf.numero}: venta ${etiqueta.toLowerCase()} (${pf.ventaIds.length} línea(s) siguen convertidas)`);
            }
        }
    }
    mov('venta', `${etiqueta}: ${v.cantidad} × "${v.nombre}"`, -v.total);
    persistir(); render();
    Swal.close();
    if (avisoStock) Swal.fire({ icon: 'warning', title: etiqueta, text: avisoStock });
    else toast('success', `${etiqueta} exitosamente`);
}

async function anularVenta(id) {
    if (soloAdmin()) return;
    return quitarVenta(id, '¿Anular venta?', 'Se anulará la venta de "{nombre}" y se devolverá el stock.', 'Venta anulada');
}

async function eliminarVenta(id) {
    if (soloAdmin()) return;
    return quitarVenta(id, '¿Eliminar venta?', 'Se eliminará la venta de "{nombre}" y se devolverá el stock.', 'Venta eliminada');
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
               <label class="sw-label">Descuento (Bs)</label><input id="swDesc" type="number" class="swal2-input" value="0" min="0" step="any">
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
            if (desc < 0) { Swal.showValidationMessage('El descuento no puede ser negativo'); return false; }
            if (desc > cant * precio) { Swal.showValidationMessage('El descuento no puede superar el total'); return false; }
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
        ? ventas.map(v => {
            // Código, marca y unidad se buscan en el inventario si la venta no los guarda.
            const prod = v.tipo === 'producto' ? inventario.find(p => p.id === v.itemId) : null;
            const codigo = v.codigo || (prod && prod.codigo) || '—';
            const marca = v.marca || (prod && prod.marca) || (v.tipo === 'servicio' ? 'Servicio' : '—');
            const pctDescuento = Number(v.descuentoPct) > 0
                ? ` (${Math.min(100, Math.max(0, Number(v.descuentoPct)))}%)`
                : (v.descuentoTipo === 'porcentaje' && v.descuento != null ? ` (${Math.min(100, Math.max(0, Number(v.descuento) || 0))}%)` : '');
            return `<tr>
            <td data-label="Fecha" class="date-cell">${fmtFecha(v.fecha)}</td>
            <td data-label="Código">${esc(codigo)}</td>
            <td><b>${esc(v.nombre)}</b>${v.cliente ? `<br><small style="color:var(--muted)">${esc(v.cliente)}</small>` : ''}</td>
            <td data-label="U.M.">${esc(v.unidad || '—')}</td>
            <td data-label="Marca">${esc(marca)}</td>
            <td data-label="Cant." class="num">${v.cantidad}</td>
            <td data-label="P. unit." class="num">${bs(v.precioUnit)}</td>
            <td data-label="Desc." class="num">${v.descuentoMonto ? `-${bs(v.descuentoMonto)}${pctDescuento}` : '—'}</td>
            <td data-label="Total" class="num"><b>${bs(v.total)}</b></td>
            <td style="white-space:nowrap"><button class="icon-btn" title="Imprimir nota de venta" onclick="imprimirNotaVenta('${v.id}')">${ic('printer')}</button><button class="icon-btn" title="Anular venta" onclick="anularVenta('${v.id}')">${ic('undo')}</button><button class="icon-btn" title="Eliminar venta" onclick="eliminarVenta('${v.id}')">${ic('trash')}</button></td></tr>`;
        }).join('')
        : '<tr><td colspan="10" class="empty">Aún no se registraron ventas.</td></tr>';
}

// =====================================================
// ESCÁNER DE CÓDIGO DE BARRAS
// =====================================================
// ---------- Sonido de escaneo (pitido) ----------
// Un solo AudioContext reutilizado. En el celular el audio solo suena si se
// desbloqueo con un toque del usuario, por eso se prepara al primer toque.
let audioEscaner = null;
function contextoAudioEscaneo() {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!audioEscaner) audioEscaner = new AC();
        if (audioEscaner.state === 'suspended') audioEscaner.resume().catch(() => {});
        return audioEscaner;
    } catch { return null; }
}
// Pitido grabado (WAV generado acá mismo). El AudioContext se pausa cuando
// el teléfono abre la cámara y no siempre se puede reanudar; un audio ya
// desbloqueado con un toque sí suena. Por eso el pitido sale por los dos lados.
let sonidoEscanerEl = null;
function crearSonidoEscaner() {
    if (sonidoEscanerEl) return sonidoEscanerEl;
    try {
        if (typeof Audio === 'undefined') return null;
        const sr = 22050;
        const tramos = [[1180, 0.11], [0, 0.025], [1560, 0.13]]
            .map(([f, dur]) => [f, Math.floor(sr * dur)]);
        const muestras = tramos.reduce((a, t) => a + t[1], 0);
        const buf = new ArrayBuffer(44 + muestras * 2);
        const dv = new DataView(buf);
        const texto = (pos, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(pos + i, s.charCodeAt(i)); };
        texto(0, 'RIFF'); dv.setUint32(4, 36 + muestras * 2, true); texto(8, 'WAVEfmt ');
        dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true);
        dv.setUint16(34, 16, true); texto(36, 'data'); dv.setUint32(40, muestras * 2, true);
        let pos = 44;
        for (const [f, n] of tramos) {
            for (let i = 0; i < n; i++) {
                let v = 0;
                if (f > 0) {
                    const env = Math.min(1, i / (sr * 0.004), (n - i) / (sr * 0.02));
                    v = (Math.sin(2 * Math.PI * f * (i / sr)) >= 0 ? 0.5 : -0.5) * env * 0.5;
                }
                dv.setInt16(pos, Math.max(-1, Math.min(1, v)) * 32767, true);
                pos += 2;
            }
        }
        const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
        const el = new Audio(url);
        el.preload = 'auto';
        if (el.setAttribute) el.setAttribute('playsinline', '');
        sonidoEscanerEl = el;
        return el;
    } catch { return null; }
}

// Suena el pitido grabado. Devuelve false si el navegador todavía lo bloquea.
function sonarPitidoGrabado(velocidad = 1, alFallar = null) {
    const el = crearSonidoEscaner();
    if (!el) { if (alFallar) alFallar(); return false; }
    try {
        el.volume = 1;
        el.playbackRate = velocidad;
        el.currentTime = 0;
        const p = el.play();
        if (p && typeof p.then === 'function') p.catch(() => { if (alFallar) alFallar(); });
        return true;
    } catch { if (alFallar) alFallar(); return false; }
}

// Habilita el audio una sola vez, en silencio: el pitido solo debe sonar
// cuando se lee un código, no al tocar botones o escribir.
let audioEscanerListo = false;
function desbloquearAudioEscaneo() {
    if (audioEscanerListo) return;
    const ctx = contextoAudioEscaneo();
    if (ctx) {
        try {
            const o = ctx.createOscillator(), g = ctx.createGain();
            g.gain.value = 0; o.connect(g); g.connect(ctx.destination);
            o.start(); o.stop(ctx.currentTime + 0.02);
        } catch { /* sin audio */ }
    }
    const el = crearSonidoEscaner();
    if (el) {
        try {
            el.volume = 0;
            const callar = () => { try { el.pause(); el.currentTime = 0; el.volume = 1; } catch { /* sin audio */ } audioEscanerListo = true; };
            const p = el.play();
            if (p && typeof p.then === 'function') p.then(callar).catch(() => { el.volume = 1; });
            else callar();
        } catch { /* sin audio */ }
    }
}
['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'].forEach(ev => {
    window.addEventListener(ev, desbloquearAudioEscaneo, { passive: true, capture: true });
});

function tonoEscaner(freq, dur, { tipo = 'square', vol = 0.09, retraso = 0 } = {}) {
    const ctx = contextoAudioEscaneo();
    if (!ctx) return;
    try {
        const t0 = ctx.currentTime + retraso;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = tipo; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0); o.stop(t0 + dur + 0.02);
    } catch { /* sin audio */ }
}

// Pitido de lectura buena: dos tonos cortos, bien audible con el celular.
function pitidoWebAudio() {
    tonoEscaner(1180, 0.11);
    tonoEscaner(1560, 0.12, { retraso: 0.12 });
}
function beep() {
    // Primero el pitido grabado (funciona aunque la cámara haya pausado el audio);
    // si el navegador lo bloquea, cae al tono generado.
    sonarPitidoGrabado(1, pitidoWebAudio);
}
// Pitido de codigo no encontrado: mismo sonido, más grave y largo.
function beepError() {
    sonarPitidoGrabado(0.4, () => tonoEscaner(300, 0.24, { tipo: 'sawtooth', vol: 0.07 }));
}

// Destello blanco al identificar el producto: se ve al instante que la lectura entro.
function destelloEscaneo() {
    try {
        let el = document.getElementById('scanFlash');
        if (!el) {
            el = document.createElement('div');
            el.id = 'scanFlash';
            el.className = 'scan-flash';
            document.body.appendChild(el);
        }
        el.style.transition = 'none';
        el.style.opacity = '1';
        if (navigator.vibrate) { try { navigator.vibrate(35); } catch { /* sin vibracion */ } }
        requestAnimationFrame(() => requestAnimationFrame(() => {
            el.style.transition = 'opacity .45s ease-out';
            el.style.opacity = '0';
        }));
    } catch { /* sin destello */ }
}

// ---------- Opciones comunes del lector de camara ----------
// Formatos de codigo de barras de producto.
function formatosCodigoProducto() {
    const F = (typeof Html5QrcodeSupportedFormats !== 'undefined') ? Html5QrcodeSupportedFormats : {};
    return ['CODE_128', 'CODE_39', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'ITF', 'CODABAR']
        .map(k => F[k]).filter(v => v !== undefined);
}
// Lee mas rapido: usa el detector nativo del telefono si existe y lee casi todo el cuadro.
function nuevoLectorHtml5(elementoId) {
    const opciones = { verbose: false, useBarCodeDetectorIfSupported: true };
    const formatos = formatosCodigoProducto();
    if (formatos.length) opciones.formatsToSupport = formatos;
    return new Html5Qrcode(elementoId, opciones);
}
function opcionesCamaraHtml5() {
    return {
        fps: 25,
        // El cuadro de lectura ocupa casi toda la vista: asi entra el codigo
        // completo aunque la camara este lejos del producto.
        qrbox: (w, h) => ({
            width: Math.max(160, Math.floor(w * 0.96)),
            height: Math.max(120, Math.floor(h * 0.94))
        }),
        disableFlip: false
    };
}

// ---------- Cámara con el decodificador nativo del teléfono ----------
// BarcodeDetector lee códigos de barras desde más lejos y dice dónde está cada
// uno, así que se puede pintar en blanco el recuadro de TODO el código.
function hayDetectorNativo() {
    return typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function';
}

async function formatosDetectorNativo() {
    const BD = window.BarcodeDetector;
    try {
        const hay = typeof BD.getSupportedFormats === 'function' ? await BD.getSupportedFormats() : [];
        if (!Array.isArray(hay) || !hay.length) return undefined;
        const quiero = ['code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar'];
        const usados = quiero.filter(f => hay.includes(f));
        return usados.length ? usados : undefined;
    } catch { return undefined; }
}

// Pide la cámara en la resolución más alta que acepte el equipo: cuanto más
// nítido el cuadro, más lejos se puede leer el código.
async function abrirStreamCamara() {
    const intentos = [
        { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, aspectRatio: { ideal: 16 / 9 }, advanced: [{ focusMode: 'continuous' }] } },
        { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } },
        { audio: false, video: { facingMode: { ideal: 'environment' } } }
    ];
    let ultimo = null;
    for (const c of intentos) {
        try { return await navigator.mediaDevices.getUserMedia(c); }
        catch (e) { ultimo = e; }
    }
    throw ultimo || new Error('camara no disponible');
}

// Pasa el recuadro que da el detector (en píxeles del video) a píxeles de la
// pantalla, para dibujar la marca blanca justo encima del código.
function cajaVideoAPantalla(caja, videoAncho, videoAlto, pantallaAncho) {
    const escala = pantallaAncho / (videoAncho || 1);
    const x = Math.max(0, Number(caja.x) || 0) * escala;
    const y = Math.max(0, Number(caja.y) || 0) * escala;
    const w = Math.max(0, Number(caja.width) || 0) * escala;
    const h = Math.max(0, Number(caja.height) || 0) * escala;
    const tope = (videoAlto || 0) * escala;
    return {
        x, y, w,
        h: tope ? Math.min(h, tope - y) : h
    };
}

// Arranca la cámara en el contenedor con el lector nativo y el recuadro blanco.
// Devuelve el objeto para poder detenerla, o null si el navegador no lo soporta.
async function iniciarCamaraNativa(contenedorId, alLeer) {
    if (!hayDetectorNativo()) return null;
    const cont = typeof contenedorId === 'string' ? document.getElementById(contenedorId) : contenedorId;
    if (!cont) return null;

    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.muted = true;
    video.autoplay = true;
    video.style.cssText = 'width:100%;display:block;border-radius:10px;background:#000';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
    cont.style.position = 'relative';
    cont.innerHTML = '';
    cont.appendChild(video);
    cont.appendChild(canvas);

    const stream = await abrirStreamCamara();
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay */ }

    const formatos = await formatosDetectorNativo();
    const detector = new window.BarcodeDetector(formatos ? { formats: formatos } : undefined);
    const leer = crearDetectorEstable(alLeer);
    const ctx = canvas.getContext('2d');
    const estado = { vivo: true, video, stream, detector, cont };

    let cajaVista = null, vistoEn = 0;

    const pintar = cajas => {
        const vw = video.videoWidth || 0, vh = video.videoHeight || 0;
        if (!vw || !vh) return;
        const ancho = video.clientWidth || cont.clientWidth || vw;
        const alto = video.clientHeight || Math.round(ancho * vh / vw);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== Math.round(ancho * dpr) || canvas.height !== Math.round(alto * dpr)) {
            canvas.width = Math.round(ancho * dpr);
            canvas.height = Math.round(alto * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, ancho, alto);
        if (!cajas.length) return;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(3, ancho * 0.014);
        ctx.shadowColor = 'rgba(0,0,0,.5)';
        ctx.shadowBlur = 8;
        ctx.lineJoin = 'round';
        cajas.forEach(c => {
            const r = cajaVideoAPantalla(c, vw, vh, ancho);
            if (r.w > 4 && r.h > 4) ctx.strokeRect(r.x, r.y, r.w, r.h);
        });
    };

    const bucle = async () => {
        if (!estado.vivo) return;
        try {
            if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
                const codigos = await detector.detect(video);
                const cajas = (codigos || []).map(c => c.boundingBox).filter(Boolean);
                if (cajas.length) {
                    cajaVista = cajas; vistoEn = Date.now();
                    pintar(cajas);
                    (codigos || []).forEach(c => leer(c.rawValue));
                } else if (cajaVista && Date.now() - vistoEn > 600) {
                    cajaVista = null;
                    pintar([]);
                }
            }
        } catch { /* cuadro que no se pudo leer */ }
        if (estado.vivo) setTimeout(bucle, 90);
    };
    bucle();

    return {
        tipo: 'nativa',
        detener() {
            estado.vivo = false;
            try { stream.getTracks().forEach(t => t.stop()); } catch { /* ya cerrada */ }
            try { video.srcObject = null; } catch { /* ya cerrada */ }
            try { cont.innerHTML = ''; } catch { /* ya cerrada */ }
        }
    };
}

let camaraNativa = null;
function detenerCamaraNativa() {
    if (!camaraNativa) return;
    try { camaraNativa.detener(); } catch { /* ya detenida */ }
    camaraNativa = null;
}

// ---------- Confianza de la lectura de la cámara ----------
// La cámara del celular a veces devuelve una lectura borrosa (letras sueltas,
// un número a medias). Con el tiempo eso se convierte en un aviso de "código no
// registrado" cuando en realidad el código apenas se estaba enfocando.
// Aquí se descartan esas lecturas antes de tocar la venta.

// Dígito verificador de EAN-13 / EAN-8 / UPC-A.
function digitoControlEanOk(code) {
    const d = String(code).split('');
    const verificador = Number(d.pop());
    let suma = 0, peso = 3;
    for (let i = d.length - 1; i >= 0; i--) {
        suma += Number(d[i]) * peso;
        peso = peso === 3 ? 1 : 3;
    }
    return (10 - (suma % 10)) % 10 === verificador;
}

// ¿La lectura puede ser un código de producto real?
function codigoEscaneableValido(code) {
    if (!code || code.length < 3 || code.length > 40) return false;
    if (/[^\x21-\x7E]/.test(code)) return false;      // basura / caracteres raros
    if (/^\d+$/.test(code)) {
        const largo = code.length;
        if (largo === 8 || largo === 12 || largo === 13) {
            if (digitoControlEanOk(code)) return true;
            // El taller puede usar códigos propios solo de números: si está en el
            // inventario se acepta igual.
            return !!buscarProductoEscaneado(code);
        }
        // Números cortos (1 a 7 dígitos) sueltos son casi siempre lectura a medias.
        if (largo < 8) return !!buscarProductoEscaneado(code);
    }
    return true;
}

// Solo se acepta un código cuando la cámara lo lee igual dos veces seguidas
// (a 25 cuadros por segundo son ~80 ms: no se nota, pero evita las lecturas falsas).
function crearDetectorEstable(confirmar, requeridas = 2) {
    let candidato = '', veces = 0, visto = 0, ultimo = '', bloqueadoHasta = 0;
    return txt => {
        const code = String(txt || '').trim();
        if (!codigoEscaneableValido(code)) return;
        const ahora = Date.now();
        if (code === ultimo && ahora < bloqueadoHasta) return;   // el mismo producto enfrente
        if (code === candidato && ahora - visto < 1800) veces++;
        else { candidato = code; veces = 1; }
        visto = ahora;
        if (veces < requeridas) return;
        candidato = ''; veces = 0; ultimo = code; bloqueadoHasta = ahora + 900;
        confirmar(code);
    };
}

async function toggleCamara() {
    if (scanner || camaraNativa) { await detenerCamara(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        Swal.fire({ icon: 'info', title: 'Cámara no disponible', text: 'El navegador no permite usar la cámara en este modo. Abra el sistema desde http://localhost o HTTPS, o ingrese el código manualmente.' });
        return;
    }
    try {
        const confirmar = crearDetectorEstable(codigo => procesarCodigo(codigo));
        camaraNativa = await iniciarCamaraNativa('reader', confirmar);
        if (!camaraNativa) {
            if (typeof Html5Qrcode === 'undefined') {
                Swal.fire({ icon: 'error', title: 'Escáner no disponible', text: 'No se cargó la librería del lector. Use el ingreso manual del código.' });
                return;
            }
            scanner = nuevoLectorHtml5('reader');
            await scanner.start({ facingMode: 'environment' }, opcionesCamaraHtml5(), txt => confirmar(txt), () => {});
        }
        const btnCam = $('btnCamara'); if (btnCam) btnCam.innerHTML = ic('stop') + ' Detener cámara';
    } catch {
        scanner = null; camaraNativa = null;
        Swal.fire({ icon: 'error', title: 'No se pudo abrir la cámara', text: 'Verifique los permisos del navegador. La cámara requiere abrir el sistema desde http://localhost o HTTPS.' });
    }
}
async function detenerCamara() {
    detenerCamaraNativa();
    if (scanner) {
        try { await scanner.stop(); scanner.clear(); } catch { /* ya detenida */ }
        scanner = null;
    }
    const b = $('btnCamara'); if (b) b.innerHTML = ic('camera') + ' Activar cámara';
}

// =====================================================
// CÁMARA DEL CELULAR (Ventas y Proformas)
// Abre la cámara en un cuadro, lee el código y lo manda a la pantalla
// que corresponde. Así se puede escanear sin pistola desde el celular.
// =====================================================
let lectorCamara = null;

async function abrirCamaraEscaneo(destino) {
    if (typeof Html5Qrcode === 'undefined' && !hayDetectorNativo()) {
        Swal.fire({ icon: 'error', title: 'Escáner no disponible', text: 'No se cargó la librería del lector. Escriba el código a mano.' });
        return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        Swal.fire({ icon: 'info', title: 'Cámara no disponible', text: 'El navegador no permite usar la cámara acá. Abra el sistema desde http://localhost o HTTPS, o ingrese el código manualmente.' });
        return;
    }
    const esProforma = destino === 'proforma';
    await Swal.fire({
        title: esProforma ? 'Escanear producto para la proforma' : 'Escanear producto para la venta',
        html: `<div id="lectorCamara" style="width:100%"></div>
            <p style="font-size:13px;color:#6b7a90;margin-top:8px">Apuntá la cámara al código de barras: cuando lo lee, lo marca en blanco. Podés alejarte un poco mientras el código se vea nítido.</p>`, 
        showCancelButton: true,
        confirmButtonText: 'Cerrar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#0b1f3a',
        cancelButtonColor: '#e8eded',
        didOpen: () => iniciarLectorCamara(destino),
        willClose: () => detenerLectorCamara()
    });
    await detenerLectorCamara();
}

async function iniciarLectorCamara(destino) {
    try {
        const confirmar = crearDetectorEstable(codigo => {
            detenerLectorCamara();
            Swal.close();
            if (destino === 'proforma') procesarCodigoProforma(codigo);
            else procesarCodigo(codigo);
        });
        // Primero el lector del teléfono (lee más lejos y marca el código en blanco).
        camaraNativa = await iniciarCamaraNativa('lectorCamara', confirmar);
        if (camaraNativa) return;
        if (typeof Html5Qrcode === 'undefined') {
            Swal.fire({ icon: 'error', title: 'Escáner no disponible', text: 'No se cargó la librería del lector. Escriba el código a mano.' });
            return;
        }
        lectorCamara = nuevoLectorHtml5('lectorCamara');
        await lectorCamara.start({ facingMode: 'environment' }, opcionesCamaraHtml5(), txt => confirmar(txt), () => {});
    } catch {
        lectorCamara = null; camaraNativa = null;
        Swal.fire({ icon: 'error', title: 'No se pudo abrir la cámara', text: 'Verifique los permisos del navegador. La cámara requiere abrir el sistema desde http://localhost o HTTPS.' });
    }
}

async function detenerLectorCamara() {
    detenerCamaraNativa();
    if (!lectorCamara) return;
    try { await lectorCamara.stop(); lectorCamara.clear(); } catch { /* ya detenida */ }
    lectorCamara = null;
}

function enviarCodigoManual() {
    const v = $('inputBarra').value.trim();
    if (!v) return;
    $('inputBarra').value = '';
    procesarCodigo(v);
}

// Mensaje de estado del escáner (se ve en la tarjeta, debajo del campo).
function marcarEscaneo(texto, tipo = '', id = 'scanEstado') {
    const el = $(id);
    if (!el) return;
    el.textContent = texto;
    el.className = 'scan-estado' + (tipo ? ' ' + tipo : '');
    // Sin mensaje no se muestra la caja vacía.
    if (el.style) el.style.display = texto ? '' : 'none';
}
function marcarEscaneoProforma(texto, tipo = '') { marcarEscaneo(texto, tipo, 'pfScanEstado'); }

// Muchos lectores no mandan Enter (o mandan otro sufijo): el código llega de golpe.
// Si los caracteres entraron a velocidad de lector y no de dedos, se procesa solo.
let tiemposCodigo = [], temporizadorRafaga = null;
function alEscribirCodigo() {
    const t = Date.now();
    tiemposCodigo.push(t);
    if (tiemposCodigo.length > 40) tiemposCodigo.shift();
    if (temporizadorRafaga) clearTimeout(temporizadorRafaga);
    temporizadorRafaga = setTimeout(() => {
        const valor = ($('inputBarra')?.value || '').trim();
        const marcas = tiemposCodigo.slice(-Math.max(valor.length, 1));
        tiemposCodigo = [];
        if (valor.length < 4) return;
        const intervalo = marcas.length > 1 ? (marcas[marcas.length - 1] - marcas[0]) / (marcas.length - 1) : 999;
        if (intervalo < 40) enviarCodigoManual();
    }, 180);
}

// Un lector USB escribe el código como si fuera teclado y termina con Enter.
// Si el foco quedó fuera del campo (tras cerrar un aviso, tocar la tabla, etc.),
// acá se recuperan esas teclas para que el producto igual entre a la venta.
let bufferEscaneo = '', bufferEscaneoHora = 0, bufferEscaneoInicio = 0, bufferEscaneoTeclas = 0;
let campoEscaneo = null, campoEscaneoValor = null;
function esCampoEditable(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
}
// Campos de la pantalla de Ventas donde el cursor puede quedar mientras se escanea
// (cliente, descuento, cantidades...). Si el lector escribe ahí, el código se recupera
// y el producto entra igual al carrito en vez de quedar pegado como texto.
function campoDeVenta(el) {
    if (!el) return false;
    const id = String(el.id || '');
    if (id === 'inputBarra' || id === 'buscadorRepuestos' || id === 'codigoRepuesto' || id === 'pfScan') return false;
    if (id === 'buscadorVenta' || id === 'buscadorProforma') return false;
    if (id === 'carritoCliente' || id === 'carritoDescuento') return true;
    // Campos numéricos de la proforma: si el lector escribe ahí, se recupera la lectura.
    if (id === 'pfDescuento' || id === 'pfValidez') return true;
    const cls = String(el.className || '');
    return cls.includes('cart-qty') || cls.includes('cart-price') || cls.includes('cart-desc');
}
// Quita del campo el texto que escribió el lector (si quedó pegado).
// Se restaura lo que había antes de la ráfaga: en un campo numérico el lector solo
// deja los dígitos y borrarlos por sufijo no alcanza.
function limpiarCodigoDelCampo(el, code, valorPrevio) {
    if (!el || typeof el.value !== 'string') return;
    if (typeof valorPrevio === 'string' && valorPrevio !== el.value) { el.value = valorPrevio; return; }
    if (!code) return;
    const v = el.value;
    if (v.endsWith(code)) { el.value = v.slice(0, v.length - code.length); return; }
    const digitos = code.replace(/\D/g, '');
    if (digitos && v.endsWith(digitos)) el.value = v.slice(0, v.length - digitos.length);
    else if (v.trim() === code) el.value = '';
}
// ¿Hay un cuadro de diálogo abierto que deba atajar el teclado? (los toasts no cuentan)
function modalBloqueante() {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
    const c = document.querySelector('.swal2-container.swal2-shown');
    if (!c) return false;
    return !c.querySelector('.swal2-toast');
}

let temporizadorEscaneoGlobal = null;
function capturarEscaneoGlobal(e) {
    if (!e) return;
    if (modalBloqueante()) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const activo = document.activeElement;
    const campo = esCampoEditable(activo) ? activo : null;
    // Los formularios (productos, proformas, etc.) siguen escribiéndose normal.
    if (campo && !campoDeVenta(campo)) return;
    const ahora = Date.now();
    if (ahora - bufferEscaneoHora > 1500) { bufferEscaneo = ''; bufferEscaneoTeclas = 0; }
    if (!bufferEscaneo) {
        bufferEscaneoInicio = ahora;
        campoEscaneo = campo || null;
        campoEscaneoValor = campo ? String(campo.value ?? '') : null;
    }
    bufferEscaneoHora = ahora;
    // Ráfaga de lector: las teclas llegan mucho más rápido que a mano.
    const esRafaga = () => {
        if (bufferEscaneoTeclas < 4) return false;
        const ms = (ahora - bufferEscaneoInicio) / Math.max(bufferEscaneoTeclas - 1, 1);
        return ms < 40;
    };
    if (e.key === 'Enter' || e.key === 'Tab') {
        const v = bufferEscaneo.trim();
        const rafaga = esRafaga();
        bufferEscaneo = ''; bufferEscaneoTeclas = 0;
        if (temporizadorEscaneoGlobal) clearTimeout(temporizadorEscaneoGlobal);
        // En un campo de Ventas solo se toma como escaneo si vino del lector.
        if (campo && !(rafaga || buscarProductoEscaneado(v))) return;
        if (!v) return;
        if (campo) limpiarCodigoDelCampo(campo, v, campoEscaneo === campo ? campoEscaneoValor : null);
        if (typeof e.preventDefault === 'function') e.preventDefault();
        enviarEscaneoGlobal(v);
        return;
    }
    if (typeof e.key === 'string' && e.key.length === 1) {
        bufferEscaneo += e.key;
        bufferEscaneoTeclas++;
        // Lector sin Enter: al cortar la ráfaga se procesa igual.
        if (temporizadorEscaneoGlobal) clearTimeout(temporizadorEscaneoGlobal);
        temporizadorEscaneoGlobal = setTimeout(() => {
            // Solo cuenta si de verdad pasó la pausa (los tests ejecutan el timer al instante).
            if (Date.now() - bufferEscaneoHora < 120) return;
            const v = bufferEscaneo.trim();
            const rafaga = esRafaga();
            bufferEscaneo = ''; bufferEscaneoTeclas = 0;
            if (v.length < 4) return;
            if (campo) {
                if (!rafaga) return;
                limpiarCodigoDelCampo(campo, v, campoEscaneo === campo ? campoEscaneoValor : null);
            }
            enviarEscaneoGlobal(v);
        }, 180);
    }
}

// Un escaneo vale desde cualquier pantalla: si el código es de un producto,
// lleva a Ventas y lo suma al carrito.
function enviarEscaneoGlobal(code) {
    const prod = buscarProductoEscaneado(code);
    // En Ventas se procesa siempre (incluye el aviso de "código no registrado").
    if (vistaActual === 'ventas') { procesarCodigo(code); return; }
    // En Proformas el código se suma a la proforma que se está armando.
    if (vistaActual === 'proformas') { procesarCodigoProforma(code); return; }
    // Fuera de Ventas solo si el código es de un producto conocido.
    if (!prod) return;
    irA('ventas');
    procesarCodigo(code);
}

// Mucha gente escanea con el cursor en el buscador del inventario: también cuenta.
let marcasBuscador = [], temporizadorBuscador = null;
function alEscribirBuscador() {
    const t = Date.now();
    marcasBuscador.push(t);
    if (marcasBuscador.length > 40) marcasBuscador.shift();
    if (temporizadorBuscador) clearTimeout(temporizadorBuscador);
    temporizadorBuscador = setTimeout(() => {
        if (Date.now() - marcasBuscador[marcasBuscador.length - 1] < 120) return;
        const inp = $('buscadorRepuestos');
        const valor = (inp && inp.value ? inp.value : '').trim();
        const marcas = marcasBuscador.slice(-Math.max(valor.length, 1));
        marcasBuscador = [];
        if (valor.length < 4) return;
        const intervalo = marcas.length > 1 ? (marcas[marcas.length - 1] - marcas[0]) / (marcas.length - 1) : 999;
        if (intervalo >= 40) return;            // escrito a mano, no por lector
        if (!buscarProductoEscaneado(valor)) return;
        if (inp) inp.value = '';
        irA('ventas');
        procesarCodigo(valor);
    }, 180);
}

// Busca un producto del inventario por código de barras exacto o por nombre exacto.
function buscarProductoEscaneado(code) {
    const c = String(code || '').trim().toLowerCase();
    if (!c) return null;
    return inventario.find(p => p.codigo && p.codigo.toLowerCase() === c)
        || inventario.find(p => norm(p.nombre) === norm(c))
        || null;
}

async function procesarCodigo(raw) {
    const code = String(raw).trim();
    if (!code || escaneoBloqueado) return;
    escaneoBloqueado = true;
    try {
        let prod = buscarProductoEscaneado(code);
        if (!prod) {
            // Antes de decir "no registrado" se verifica en la base: el producto pudo
            // haberse cargado en otro dispositivo.
            if (cambiosSinGuardar) await enviarEstadoNeon();
            if (await cargarEstadoNeon(true)) prod = buscarProductoEscaneado(code);
        }
        if (prod) {
            beep();
            destelloEscaneo();
            // Un producto sin stock igual entra a la lista (el aviso no corta el escaneo:
            // un cuadro de diálogo se roba las lecturas siguientes).
            if (prod.cantidadActual <= 0) {
                agregarProductoACarrito(prod);
                marcarEscaneo(`⚠ ${code} → ${prod.nombre}: sin stock (agregado igual)`, 'warn');
                return;
            }
            // Escaneo continuo: cada lectura suma una línea al carrito de venta.
            // Sin aviso flotante: el toast de SweetAlert le roba el foco al campo y se come
            // las lecturas siguientes. La confirmación va en el estado + el pitido.
            agregarProductoACarrito(prod);
            marcarEscaneo(`✓ ${code} → ${prod.nombre} (agregado)`, 'ok');
        } else {
            beepError();
            marcarEscaneo(`✗ ${code}: ese código no está en el inventario`, 'err');
            const r = await Swal.fire({
                icon: 'question', title: 'Código no registrado',
                text: `El código ${code} no pertenece a ningún producto. ¿Desea registrarlo ahora?`,
                showCancelButton: true, confirmButtonText: 'Registrar producto', cancelButtonText: 'Cerrar', confirmButtonColor: '#0b1f3a'
            });
            if (r.isConfirmed) { irA('inventario'); cambiarTab('productos'); $('codigoRepuesto').value = code; $('nombreRepuesto').focus(); }
        }
    } finally {
        setTimeout(() => { escaneoBloqueado = false; const b = $('inputBarra'); if (b && vistaActual === 'ventas' && !modalBloqueante()) b.focus(); }, 250);
    }
}

// ---------- Carrito de venta (escaneo continuo) ----------
function agregarProductoACarrito(it, cantidad = 1, precioManual = null) {
    if (!it) return false;
    const cant = Number(cantidad) > 0 ? Number(cantidad) : 1;
    const esServicio = String(it.id).startsWith('SERV-');
    const precio = (precioManual != null && Number.isFinite(Number(precioManual)) && Number(precioManual) >= 0)
        ? Number(precioManual) : precioDeItem(it);
    const existente = lineasVenta.find(l => l.itemId === it.id && Number(l.precio) === Number(precio));
    if (existente) {
        existente.cantidad = Math.round((existente.cantidad + cant) * 1000) / 1000;
    } else {
        lineasVenta.push({
            itemId: it.id, nombre: it.nombre, unidad: it.unidad || '', cantidad: cant,
            precio, descuentoMonto: Math.min(cant * precio, Math.max(0, num(it.descuento))), esServicio,
            codigo: it.codigo || '', marca: it.marca || '',
            costoUnit: esServicio ? 0 : (Number(it.precioCompra) || 0)
        });
    }
    renderLineasVenta();
    return true;
}
function quitarLineaVenta(i) {
    lineasVenta.splice(i, 1);
    renderLineasVenta();
}
function cambiarCantidadCarrito(i, valor) {
    const l = lineasVenta[i]; if (!l) return;
    const v = num(valor);
    l.cantidad = v > 0 ? Math.round(v * 1000) / 1000 : 1;
    renderLineasVenta();
}
function cambiarPrecioCarrito(i, valor) {
    const l = lineasVenta[i]; if (!l) return;
    l.precio = Math.max(0, num(valor));
    renderLineasVenta();
}
// Descuento exacto (Bs) del producto cuando la venta tiene un solo ítem.
function cambiarDescuentoLineaVenta(i, valor) {
    const l = lineasVenta[i]; if (!l) return;
    const bruto = l.cantidad * l.precio;
    l.descuentoMonto = Math.min(bruto, Math.max(0, num(valor)));
    renderLineasVenta();
}
function totalesCarritoVenta() {
    const subtotal = sum(lineasVenta, l => l.cantidad * l.precio);
    // Un solo producto: el descuento es un monto exacto en Bs, cargado en su fila.
    // Dos o más productos: el descuento es un porcentaje sobre toda la venta.
    const unaLinea = lineasVenta.length === 1;
    const descLineas = unaLinea
        ? Math.min(subtotal, Math.max(0, num(lineasVenta[0].descuentoMonto)))
        : 0;
    const porPct = lineasVenta.length >= 2;
    const valor = Math.max(0, num($('carritoDescuento')?.value));
    const descuentoPct = porPct ? Math.min(100, valor) : 0;
    const descuentoPctMonto = porPct ? Math.min(subtotal, subtotal * descuentoPct / 100) : 0;
    const descuento = Math.min(subtotal, descLineas + descuentoPctMonto);
    return { subtotal, descuento, descuentoPct, descuentoTipo: porPct ? 'porcentaje' : 'monto', total: subtotal - descuento };
}
function renderLineasVenta() {
    const tbody = $('tablaLineasVenta');
    if (!tbody) return;
    const t = totalesCarritoVenta();
    const count = lineasVenta.length;
    const cnt = $('carritoCount');
    if (cnt) cnt.textContent = `${count} ítem${count === 1 ? '' : 's'}`;
    const unaLinea = count === 1;
    tbody.innerHTML = count
        ? lineasVenta.map((l, i) => {
            const bruto = l.cantidad * l.precio;
            const desc = unaLinea ? Math.min(bruto, Math.max(0, num(l.descuentoMonto))) : 0;
            return `<tr>
                <td class="num">${i + 1}</td>
                <td>${esc(l.codigo || '—')}</td>
                <td><b>${esc(l.nombre)}</b></td>
                <td>${esc(l.unidad || '—')}</td>
                <td>${esc(l.marca || (l.esServicio ? 'Servicio' : '—'))}</td>
                <td data-label="Cant." class="num"><input type="number" class="cart-qty" value="${l.cantidad}" min="0.01" step="any" onchange="cambiarCantidadCarrito(${i}, this.value)"></td>
                <td data-label="P. unit." class="num"><input type="number" class="cart-price" value="${l.precio}" min="0" step="any" onchange="cambiarPrecioCarrito(${i}, this.value)"></td>
                <td data-label="Total" class="num">${bs(bruto)}</td>
                <td data-label="Desc." class="num">${unaLinea
                    ? `<input type="number" class="cart-desc" value="${desc}" min="0" step="any" aria-label="Descuento (Bs)" onchange="cambiarDescuentoLineaVenta(${i}, this.value)">`
                    : (desc > 0 ? bs(desc) : '—')}</td>
                <td data-label="Importe" class="num"><b>${bs(bruto - desc)}</b></td>
                <td><button class="icon-btn" title="Quitar" onclick="quitarLineaVenta(${i})">${ic('x')}</button></td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="11" class="empty">Escanee o toque productos para agregarlos al carrito.</td></tr>';
    // El descuento total (%) solo aplica con 2 o más productos.
    const etiqueta = $('carritoDescLabel');
    if (etiqueta) etiqueta.textContent = 'Descuento total (%)';
    const wrapDesc = $('carritoDescWrap');
    if (wrapDesc) wrapDesc.style.display = t.descuentoTipo === 'porcentaje' ? '' : 'none';
    const inpDesc = $('carritoDescuento');
    if (inpDesc) {
        if (t.descuentoTipo === 'porcentaje') {
            inpDesc.max = 100;
        } else {
            inpDesc.max = '';
            if (num(inpDesc.value) !== 0) inpDesc.value = 0;
        }
    }
    const sub = $('carritoSubtotal'); if (sub) sub.textContent = count ? bs(t.subtotal) : '—';
    const desc = $('carritoDescMonto'); if (desc) desc.textContent = count ? `− ${bs(t.descuento)}` : '—';
    const tot = $('carritoTotal'); if (tot) tot.textContent = count ? bs(t.total) : '—';
}
async function vaciarCarritoVenta() {
    if (!lineasVenta.length) return;
    if (!await confirmar('¿Vaciar carrito?', 'Se quitarán todos los productos agregados.')) return;
    lineasVenta = [];
    const d = $('carritoDescuento'); if (d) d.value = 0;
    renderLineasVenta();
}
async function registrarVentaCarrito() {
    if (!lineasVenta.length) {
        Swal.fire({ icon: 'warning', title: 'Carrito vacío', text: 'Escanee al menos un producto.' });
        return;
    }
    const cliente = ($('carritoCliente')?.value || '').trim();
    const t = totalesCarritoVenta();

    // Valida stock agregado por producto (un mismo producto puede repetirse).
    const demanda = new Map();
    lineasVenta.forEach(l => {
        if (!l.esServicio) demanda.set(l.itemId, (demanda.get(l.itemId) || 0) + l.cantidad);
    });
    const faltantes = [];
    demanda.forEach((cant, id) => {
        const p = inventario.find(x => x.id === id);
        if (!p) faltantes.push('Un producto del carrito ya no existe en el inventario.');
        else if (cant > p.cantidadActual) faltantes.push(`${p.nombre}: pedís ${cant}, hay ${p.cantidadActual}`);
    });
    if (faltantes.length) {
        await Swal.fire({ icon: 'error', title: 'Stock insuficiente', html: faltantes.map(esc).join('<br>'), confirmButtonColor: '#0b1f3a' });
        return;
    }
    if (!await confirmar('¿Registrar venta?', `${lineasVenta.length} ítem(s) por ${bs(t.total)}${cliente ? ` · Cliente: ${cliente}` : ''}.`)) return;

    // Reparte el descuento total (Bs) de forma proporcional entre las líneas.
    const grupoId = uid('VG');
    const base = sum(lineasVenta, l => l.cantidad * l.precio);
    let acumulado = 0;
    lineasVenta.forEach((l, idx) => {
        const bruto = l.cantidad * l.precio;
        let share = idx === lineasVenta.length - 1 ? (t.descuento - acumulado) : (base > 0 ? t.descuento * (bruto / base) : 0);
        share = Math.min(bruto, Math.max(0, share));
        acumulado += share;
        if (!l.esServicio) {
            const p = inventario.find(x => x.id === l.itemId);
            if (p) { p.cantidadActual = Math.round((p.cantidadActual - l.cantidad) * 1000) / 1000; recalcularImporteProducto(p); }
        }
        const total = bruto - share;
        ventas.unshift({
            id: uid('V'), grupoId, fecha: new Date().toISOString(), tipo: l.esServicio ? 'servicio' : 'producto',
            itemId: l.itemId, nombre: l.nombre, unidad: l.esServicio ? '' : l.unidad,
            cantidad: l.cantidad, precioUnit: l.precio, descuento: share, descuentoTipo: 'monto',
            descuentoPct: t.descuentoPct || 0,
            descuentoMonto: share, costoUnit: l.costoUnit, total, costoTotal: l.costoUnit * l.cantidad, cliente
        });
        mov('venta', `${l.esServicio ? 'Servicio' : 'Venta'}: ${l.cantidad} × "${l.nombre}" a ${bs(l.precio)}${share ? ` (desc. ${bs(share)})` : ''}${cliente ? ' · Cliente: ' + cliente : ''}`, total);
    });
    lineasVenta = [];
    const c = $('carritoCliente'); if (c) c.value = '';
    const d = $('carritoDescuento'); if (d) d.value = 0;
    persistir(); render();
    toast('success', `Venta registrada: ${bs(t.total)}`);
    // Deja el campo listo para escanear la próxima venta.
    const ib = $('inputBarra'); if (ib && typeof ib.focus === 'function') ib.focus();
}

// Agrega un producto del inventario como línea de la proforma (cantidad 1 por defecto).
// Si el mismo producto y precio ya están en la lista, suma la cantidad.
function agregarProductoAProforma(prod, cantidad = 1) {
    if (!prod) return;
    const cant = Number(cantidad) > 0 ? Number(cantidad) : 1;
    const esServicio = String(prod.id).startsWith('SERV-');
    const precio = precioDeItem(prod);
    // Descuento por defecto del producto (si se cargó en su registro).
    const descuento = Math.min(cant * precio, Math.max(0, num(prod.descuento)));
    const existente = lineasProforma.find(l => l.itemId === prod.id && Number(l.precio) === Number(precio) && num(l.descuentoMonto) === descuento);
    if (existente) {
        existente.cantidad = Math.round((existente.cantidad + cant) * 1000) / 1000;
    } else {
        lineasProforma.push({
            itemId: prod.id, nombre: prod.nombre, unidad: prod.unidad || '', cantidad: cant,
            precio, descuentoMonto: descuento,
            codigo: prod.codigo || '', marca: prod.marca || '',
            costoUnit: esServicio ? 0 : (Number(prod.precioCompra) || 0), esServicio
        });
    }
    renderLineasProforma();
    programarGuardadoBorrador();
}

// Escaneo dentro de la sección Proformas: agrega directo la línea (contexto proforma).
function escanearAProforma() {
    const input = $('pfScan');
    if (!input) return;
    const code = input.value.trim();
    if (!code) return;
    input.value = '';
    procesarCodigoProforma(code);
    input.focus();
}

// Ráfaga de la pistola sin Enter escribiendo en el campo de la proforma.
let tiemposPf = [], temporizadorPf = null;
function alEscribirCodigoProforma() {
    const t = Date.now();
    tiemposPf.push(t);
    if (tiemposPf.length > 40) tiemposPf.shift();
    if (temporizadorPf) clearTimeout(temporizadorPf);
    temporizadorPf = setTimeout(() => {
        const inp = $('pfScan');
        const valor = (inp && inp.value ? inp.value : '').trim();
        const marcas = tiemposPf.slice(-Math.max(valor.length, 1));
        tiemposPf = [];
        if (valor.length < 4) return;
        const intervalo = marcas.length > 1 ? (marcas[marcas.length - 1] - marcas[0]) / (marcas.length - 1) : 999;
        if (intervalo < 40) escanearAProforma();
    }, 180);
}

// Busca el código y lo agrega a la proforma. Si el código no existe, ofrece registrarlo.
async function procesarCodigoProforma(code) {
    const c = String(code || '').trim();
    if (!c) return;
    let prod = buscarProductoEscaneado(c);
    if (!prod) {
        // El producto pudo cargarse en otro dispositivo.
        if (cambiosSinGuardar) await enviarEstadoNeon();
        if (await cargarEstadoNeon(true)) prod = buscarProductoEscaneado(c);
    }
    if (prod) {
        beep();
        destelloEscaneo();
        agregarProductoAProforma(prod);
        const sinStock = prod.cantidadActual <= 0;
        marcarEscaneoProforma(`✓ ${c} → ${prod.nombre} (agregado${sinStock ? ', sin stock' : ''})`, sinStock ? 'warn' : 'ok');
        return;
    }
    beepError();
    marcarEscaneoProforma(`✗ ${c}: ese código no está en el inventario`, 'err');
    const r = await Swal.fire({
        icon: 'question', title: 'Código no registrado',
        text: `El código ${c} no pertenece a ningún producto. ¿Desea registrarlo ahora?`,
        showCancelButton: true, confirmButtonText: 'Registrar producto', cancelButtonText: 'Cerrar', confirmButtonColor: '#0b1f3a'
    });
    if (r.isConfirmed) { irA('inventario'); cambiarTab('productos'); $('codigoRepuesto').value = c; $('nombreRepuesto').focus(); }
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

// Porcentaje del costo que se paga al trabajador (0 a 100).
function porcentajeTrabajador(j) {
    const p = Number(j && j.pctTrabajador);
    return Math.min(100, Math.max(0, isNaN(p) ? 0 : p));
}
function pagoTrabajador(j) {
    return (Number(j && j.costo) || 0) * porcentajeTrabajador(j) / 100;
}
function calcSplitTrabajo() {
    const costo = num($('trabCosto').value);
    const pct = Math.min(100, Math.max(0, num($('trabPct').value)));
    const tiendaEl = $('trabSplitTienda');
    const trabajadorEl = $('trabSplitTrabajador');
    const previewEl = $('trabPctPreview');
    if (!(costo > 0)) {
        if (tiendaEl) tiendaEl.textContent = '—';
        if (trabajadorEl) trabajadorEl.textContent = '—';
        if (previewEl) previewEl.textContent = 'Tienda: — · Trabajador: —';
        return;
    }
    const pago = costo * pct / 100;
    if (tiendaEl) tiendaEl.textContent = bs(costo - pago);
    if (trabajadorEl) trabajadorEl.textContent = bs(pago);
    if (previewEl) previewEl.textContent = `Tienda: ${bs(costo - pago)} (${(100 - pct).toFixed(1)}%) · Trabajador: ${bs(pago)} (${pct.toFixed(1)}%)`;
}

function registrarTrabajo() {
    const nombre = $('trabEmpleado').value.trim();
    const descripcion = $('trabDescripcion').value.trim();
    const costo = parseFloat($('trabCosto').value);
    const estado = $('trabEstado').value;
    if (!nombre || !descripcion || isNaN(costo) || costo < 0) {
        Swal.fire({ icon: 'warning', title: 'Registro incompleto', text: 'Ingrese empleado, trabajo y costo.' }); return;
    }
    const pctVal = parseFloat($('trabPct').value);
    const pctTrabajador = isNaN(pctVal) ? 0 : pctVal;
    if (pctTrabajador < 0 || pctTrabajador > 100) {
        Swal.fire({ icon: 'warning', title: 'Porcentaje inválido', text: 'El porcentaje para el trabajador debe estar entre 0 y 100.' }); return;
    }
    const emp = obtenerOCrearTrabajador(nombre);
    const selVenta = $('trabVenta');
    const ventaId = selVenta && selVenta.value ? selVenta.value : null;
    trabajos.unshift({ id: uid('JOB'), fecha: new Date().toISOString(), empleado: emp.nombre, descripcion, costo, estado, pctTrabajador, ventaId });
    mov('trabajo', `Trabajo de ${emp.nombre}: ${descripcion} [${estado}]${pctTrabajador > 0 ? ` (${pctTrabajador}% trabajador)` : ''}${ventaId ? ' · vinculado a venta' : ''}`, costo);
    persistir(); render(); toast('success', 'Trabajo registrado');
    $('trabDescripcion').value = ''; $('trabCosto').value = ''; $('trabPct').value = 0;
    if (selVenta) selVenta.value = '';
    calcSplitTrabajo();
}
const ESTADOS_TRABAJO_UI = ['Pendiente', 'Adelanto', 'Pagado', 'Cancelado'];
function cambiarEstadoTrabajo(id, estado) {
    const t = trabajos.find(x => x.id === id); if (!t) return;
    if (!ESTADOS_TRABAJO_UI.includes(estado)) return;
    const antes = t.estado; t.estado = estado;
    mov('trabajo', `Estado de trabajo de ${t.empleado} ("${t.descripcion}"): ${antes} → ${estado}`, t.costo);
    persistir(); render();
}
function cambiarPctTrabajo(id, valor) {
    const t = trabajos.find(x => x.id === id); if (!t) return;
    const p = parseFloat(valor);
    t.pctTrabajador = Math.min(100, Math.max(0, isNaN(p) ? 0 : p));
    persistir(); render();
}
async function eliminarTrabajo(id) {
    if (soloAdmin()) return;
    const t = trabajos.find(x => x.id === id); if (!t) return;
    if (!await confirmar('¿Eliminar trabajo?', `${t.empleado} — ${t.descripcion}`)) return;
    await animarProceso('Eliminando trabajo...');
    trabajos = trabajos.filter(x => x.id !== id);
    mov('trabajo', `Trabajo eliminado: ${t.empleado} - ${t.descripcion}`);
    persistir(); render();
    Swal.close();
    toast('success', 'Trabajo eliminado exitosamente');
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
    if (soloAdmin()) return;
    const t = trabajadores.find(x => x.id === id); if (!t) return;
    const n = trabajos.filter(j => j.empleado === t.nombre).length;
    const ok = await confirmar('¿Eliminar empleado?', `Se eliminará "${t.nombre}"${n ? ` y su registro de ${n} trabajo(s)` : ''}.`);
    if (!ok) return;
    await animarProceso('Eliminando empleado...');
    trabajadores = trabajadores.filter(x => x.id !== id);
    trabajos = trabajos.filter(j => j.empleado !== t.nombre);
    persistir(); render();
    Swal.close();
    toast('success', 'Empleado eliminado exitosamente');
}

function renderTrabajos() {
    // El formulario de trabajo elige entre los empleados ya registrados.
    const selEmp = $('trabEmpleado');
    if (selEmp) {
        const actualEmp = selEmp.value;
        selEmp.innerHTML = trabajadores.length
            ? '<option value="">— Seleccione un empleado —</option>'
                + trabajadores.map(t => `<option value="${esc(t.nombre)}">${esc(t.nombre)}</option>`).join('')
            : '<option value="">(Sin empleados registrados)</option>';
        if (actualEmp && [...selEmp.options].some(o => o.value === actualEmp)) selEmp.value = actualEmp;
    }
    const selVenta = $('trabVenta');
    if (selVenta) {
        const actual = selVenta.value;
        const disponibles = ventas
            .filter(v => v.tipo === 'servicio' && !trabajos.some(j => j.ventaId === v.id))
            .slice(0, 50)
            .map(v => `<option value="${esc(v.id)}">${esc(fmtDia(v.fecha))} · ${esc(v.nombre)} · ${esc(bs(v.total))}</option>`)
            .join('');
        selVenta.innerHTML = '<option value="">Ninguna (el trabajo cuenta como ingreso)</option>' + disponibles;
        if (actual && [...selVenta.options].some(o => o.value === actual)) selVenta.value = actual;
    }
    const totalPor = e => { const l = trabajos.filter(t => t.estado === e); return l.length ? bs(sum(l, t => t.costo)) : '—'; };
    $('resPagado').textContent = totalPor('Pagado');
    if ($('resAdelanto')) $('resAdelanto').textContent = totalPor('Adelanto');
    $('resPendiente').textContent = totalPor('Pendiente');
    $('resCancelado').textContent = totalPor('Cancelado');

    const activos = trabajos.filter(t => t.estado !== 'Cancelado');
    const totalSplit = sum(activos, t => Number(t.costo) || 0);
    const trabajadorSplit = sum(activos, pagoTrabajador);
    const tiendaSplit = totalSplit - trabajadorSplit;
    const hayActivos = activos.length > 0;
    $('resSplitTotal').textContent = hayActivos ? bs(totalSplit) : '—';
    $('resSplitTienda').textContent = hayActivos ? bs(tiendaSplit) : '—';
    $('resSplitTrabajador').textContent = hayActivos ? bs(trabajadorSplit) : '—';
    const pctTienda = totalSplit > 0 ? (tiendaSplit / totalSplit) * 100 : 0;
    const pctTrabajador = totalSplit > 0 ? (trabajadorSplit / totalSplit) * 100 : 0;
    const pctTiendaEl = $('resSplitTiendaPct');
    const pctTrabajadorEl = $('resSplitTrabajadorPct');
    if (pctTiendaEl) pctTiendaEl.textContent = totalSplit > 0 ? `(${pctTienda.toFixed(1)}%)` : '';
    if (pctTrabajadorEl) pctTrabajadorEl.textContent = totalSplit > 0 ? `(${pctTrabajador.toFixed(1)}%)` : '';
    renderTrabajadores();
}

function renderTrabajadores() {
    const cont = $('listaTrabajadores');
    if (!cont) return;
    const cnt = $('cntTrabajadores');
    if (cnt) cnt.textContent = `${trabajadores.length} empleado${trabajadores.length === 1 ? '' : 's'}`;
    if (!trabajadores.length) {
        cont.innerHTML = '<div class="emp-empty">Todavía no hay empleados. Agregá el primero arriba.</div>';
        return;
    }
    const q = norm($('filtroTrabajador')?.value || '').trim();
    const lista = trabajadores.filter(emp => {
        if (!q) return true;
        const jobs = trabajos.filter(j => j.empleado === emp.nombre);
        return norm(emp.nombre).includes(q) || jobs.some(j => norm(j.descripcion).includes(q));
    });
    if (!lista.length) {
        cont.innerHTML = '<div class="emp-empty">No hay empleados que coincidan con la búsqueda.</div>';
        return;
    }
    cont.innerHTML = lista.map(emp => {
        const nombre = esc(emp.nombre);
        const jobs = trabajos.filter(j => j.empleado === emp.nombre);
        const v = trabajadoresVista[emp.id] || {};
        const filtro = ['todos', 'Pendiente', 'Adelanto', 'Pagado', 'Cancelado'].includes(v.filtro) ? v.filtro : 'todos';
        const expandido = !!v.expandido;
        const cuenta = {
            todos: jobs.length,
            Pendiente: jobs.filter(j => j.estado === 'Pendiente').length,
            Adelanto: jobs.filter(j => j.estado === 'Adelanto').length,
            Pagado: jobs.filter(j => j.estado === 'Pagado').length,
            Cancelado: jobs.filter(j => j.estado === 'Cancelado').length
        };
        const filtrados = filtro === 'todos' ? jobs : jobs.filter(j => j.estado === filtro);
        const mostrados = expandido ? filtrados : filtrados.slice(0, 3);
        const total = sum(jobs, j => j.costo);
        const jobsHtml = mostrados.length
            ? mostrados.map(j => {
                const est = j.estado || 'Pendiente';
                const pct = porcentajeTrabajador(j);
                const pago = pagoTrabajador(j);
                const tienda = (Number(j.costo) || 0) - pago;
                const splitTxt = (pct > 0 ? ` · Trabajador ${pct}%: ${bs(pago)} · Tienda: ${bs(tienda)}` : '') + (j.ventaId ? ' · Ingreso ya en ventas' : '');
                return `
                <div class="emp-job">
                    <span class="emp-dot ${est.toLowerCase()}"></span>
                    <div class="emp-job-main">
                        <strong>${esc(j.descripcion)}</strong>
                        <small>${fmtFecha(j.fecha)}${splitTxt}</small>
                    </div>
                    <input type="number" class="emp-pct" value="${pct}" min="0" max="100" step="any" title="% para el trabajador" aria-label="Porcentaje para el trabajador" onchange="cambiarPctTrabajo('${j.id}', this.value)">
                    <select class="emp-estado ${est.toLowerCase()}" aria-label="Estado del trabajo" onchange="cambiarEstadoTrabajo('${j.id}', this.value)">
                        ${['Pendiente', 'Adelanto', 'Pagado', 'Cancelado'].map(e => `<option value="${e}" ${est === e ? 'selected' : ''}>${e}</option>`).join('')}
                    </select>
                    <span class="emp-cost">${bs(j.costo)}</span>
                    <button type="button" class="icon-btn" title="Eliminar" aria-label="Eliminar trabajo" onclick="eliminarTrabajo('${j.id}')">${ic('trash')}</button>
                </div>`;
            }).join('')
            : `<div class="emp-empty-jobs">${filtro === 'todos' ? 'Sin trabajos registrados.' : 'Sin trabajos en este filtro.'}</div>`;
        const verMas = filtrados.length > 3
            ? `<button type="button" class="emp-ver-mas" onclick="alternarVerTrabajosTrabajador('${emp.id}')">${expandido ? 'Ver menos' : `Ver todos (${filtrados.length})`}</button>`
            : '';
        const btn = (val, label) => `<button type="button" class="emp-filter ${filtro === val ? 'active' : ''}" aria-pressed="${filtro === val ? 'true' : 'false'}" onclick="cambiarFiltroTrabajador('${emp.id}', '${val}')">${label}<span>${cuenta[val]}</span></button>`;
        return `
        <article class="empleado">
            <div class="persona">
                <div class="avatar">${esc(inicialesTrabajador(emp.nombre))}</div>
                <div class="persona-info">
                    <h3>${nombre}</h3>
                    <p>${bs(total)} acumulado · ${jobs.length} trabajo${jobs.length === 1 ? '' : 's'}</p>
                </div>
                <div class="acciones">
                    <button type="button" onclick="renombrarTrabajador('${emp.id}')">Editar</button>
                    <button type="button" class="peligro" onclick="eliminarTrabajador('${emp.id}')">Eliminar</button>
                </div>
            </div>
            <div class="filtros" role="group" aria-label="Filtrar trabajos de ${nombre}">
                ${btn('todos', 'Todos')}${btn('Pendiente', 'Pendientes')}${btn('Adelanto', 'Adelantos')}${btn('Pagado', 'Pagados')}${btn('Cancelado', 'Cancelados')}
            </div>
            <div class="tj-lista">
                ${jobsHtml}
                ${verMas}
            </div>
        </article>`;
    }).join('');
}

// =====================================================
// PROFORMAS
// =====================================================
// ---------- Borrador de la proforma (se guarda en la base) ----------
// Lo cargado en la proforma viaja con el estado: se guarda en Neon, así no se
// pierde si se cierra la app o se cambia de celular.
const CAMPOS_BORRADOR_PF = ['pfCliente', 'pfContacto', 'pfObs', 'pfDireccion', 'pfCiudad', 'pfTelefono',
    'pfAtn', 'pfNit', 'pfZona', 'pfEmail', 'pfVendedor', 'pfVendedorCel', 'pfVendedorEmail', 'pfDescuento', 'pfValidez'];
const CAMPOS_TEXTO_PF = ['pfCliente', 'pfContacto', 'pfObs', 'pfDireccion', 'pfCiudad', 'pfTelefono',
    'pfAtn', 'pfNit', 'pfZona', 'pfEmail'];

function leerBorradorProforma() {
    const datos = { items: lineasProforma.map(l => ({ ...l })) };
    CAMPOS_BORRADOR_PF.forEach(id => { const el = $(id); if (el) datos[id] = String(el.value || ''); });
    return datos;
}
function borradorProformaVacio() {
    if (lineasProforma.length) return false;
    return !CAMPOS_TEXTO_PF.some(id => String(($(id) && $(id).value) || '').trim());
}

// Junta varios cambios seguidos (escribir o escanear) en un solo guardado.
let temporizadorBorradorPf = null;
function programarGuardadoBorrador() {
    if (typeof setTimeout !== 'function') return;
    clearTimeout(temporizadorBorradorPf);
    temporizadorBorradorPf = setTimeout(() => { temporizadorBorradorPf = null; guardarBorradorProforma(); }, 700);
}
function guardarBorradorProforma() {
    borradorProforma = borradorProformaVacio() ? {} : leerBorradorProforma();
    persistir();
}

function limpiarFormularioProforma() {
    lineasProforma = [];
    CAMPOS_TEXTO_PF.forEach(id => { const el = $(id); if (el) el.value = ''; });
    const desc = $('pfDescuento'); if (desc) desc.value = 0;
    const val = $('pfValidez'); if (val) val.value = 7;
    borradorProforma = {};
}

// Vuelve la proforma guardada a la pantalla (al abrir la app o desde otro dispositivo).
function restaurarBorradorProforma() {
    const b = (borradorProforma && typeof borradorProforma === 'object') ? borradorProforma : {};
    lineasProforma = Array.isArray(b.items) ? b.items.map(l => ({ ...l })) : [];
    CAMPOS_BORRADOR_PF.forEach(id => {
        const el = $(id);
        if (!el) return;
        if (typeof b[id] === 'string') el.value = b[id];
    });
    renderLineasProforma();
}

async function descartarBorradorProforma() {
    if (borradorProformaVacio()) { toast('info', 'La proforma está vacía'); return; }
    if (!await confirmar('¿Descartar la proforma en curso?', 'Se quitarán los productos y datos cargados, sin emitirla.')) return;
    limpiarFormularioProforma();
    persistir(); render();
    autocompletarDatosTallerProforma();
    toast('success', 'Proforma descartada');
}

function quitarLineaProforma(i) { lineasProforma.splice(i, 1); renderLineasProforma(); programarGuardadoBorrador(); }

// ---------- Lista de productos en Proformas ----------
// Igual que en Ventas: todos los productos (y servicios) de a 5 por página y
// con un toque se suman a la proforma.
let paginaPf = 1;
const POR_PAGINA_PF = 5;

function itemsProformaFiltrados() {
    const q = norm($('buscadorProforma')?.value || '').trim();
    const todos = inventario.map(p => ({ ...p, esServicio: false }))
        .concat(servicios.map(s => ({ ...s, unidad: '', esServicio: true })));
    const lista = q
        ? todos.filter(p => norm([p.nombre, p.codigo || '', p.categoria || '', p.ubicacion || ''].join(' ')).includes(q))
        : todos;
    return ordenarPorNombre(lista);
}

function buscarProformaPagina(pagina) {
    paginaPf = Math.max(1, Number(pagina) || 1);
    renderProductosProforma();
}

function cambiarPaginaProforma(pagina) {
    paginaPf = Math.max(1, Number(pagina) || 1);
    renderProductosProforma();
    const lista = $('listaProductosProforma');
    if (lista && typeof lista.scrollIntoView === 'function') lista.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Toque en un producto o servicio: se agrega a la proforma (cantidad 1).
function agregarProductoProformaVenta(id) {
    const it = obtenerItem(id);
    if (!it) return;
    agregarProductoAProforma(it);
    const esServ = String(it.id).startsWith('SERV-');
    if (esServ) toast('success', `En la proforma: ${it.nombre}`);
    else if (Number(it.cantidadActual) <= 0) toast('warning', `En la proforma (sin stock): ${it.nombre}`);
    else toast('success', `En la proforma: ${it.nombre} — ${bs(precioDeItem(it))}`);
    renderProductosProforma();
}

function renderProductosProforma() {
    const cont = $('listaProductosProforma');
    if (!cont) return;
    const lista = itemsProformaFiltrados();
    const totalPag = Math.max(1, Math.ceil(lista.length / POR_PAGINA_PF));
    if (paginaPf > totalPag) paginaPf = totalPag;
    if (paginaPf < 1) paginaPf = 1;

    const cnt = $('pfProdCount');
    if (cnt) cnt.textContent = `${lista.length} ítem${lista.length === 1 ? '' : 's'}`;

    const paginador = $('paginacionProforma');
    if (!lista.length) {
        cont.innerHTML = `<div class="empty">${ic('search')}<div>${inventario.length ? 'No se encontraron productos' : 'Todavía no hay productos registrados'}</div></div>`;
        if (paginador) paginador.innerHTML = '';
        return;
    }

    const desde = (paginaPf - 1) * POR_PAGINA_PF;
    cont.innerHTML = pickerTableHTML(lista.slice(desde, desde + POR_PAGINA_PF)
        .map((p, i) => filaPickerHTML(p, desde + i + 1, 'agregarProductoProformaVenta', !!p.esServicio)).join(''));

    if (paginador) {
        paginador.innerHTML = `
            <button type="button" class="pager-btn" aria-label="Página anterior" ${paginaPf <= 1 ? 'disabled' : ''} onclick="cambiarPaginaProforma(${paginaPf - 1})">${ic('arrow')}</button>
            <span class="pager-count">Página ${paginaPf} de ${totalPag}</span>
            <button type="button" class="pager-btn" aria-label="Página siguiente" ${paginaPf >= totalPag ? 'disabled' : ''} onclick="cambiarPaginaProforma(${paginaPf + 1})">${ic('arrow')}</button>`;
    }
}

function totalesProforma() {
    const subtotal = sum(lineasProforma, l => l.cantidad * l.precio);
    // Cada línea guarda un descuento fijo en Bs (nunca porcentaje).
    const descLineas = sum(lineasProforma, l => {
        const bruto = l.cantidad * l.precio;
        return Math.min(bruto, Math.max(0, num(l.descuentoMonto)));
    });
    const base = subtotal - descLineas;
    // Descuento total: porcentaje sobre toda la lista, desde 2 productos.
    const aplicaDescuentoTotal = lineasProforma.length >= 2;
    const descuentoPct = aplicaDescuentoTotal ? Math.min(100, Math.max(0, num($('pfDescuento').value))) : 0;
    const montoDesc = base * descuentoPct / 100;
    const descuentoTotal = descLineas + montoDesc;
    return { subtotal, descLineas, descuentoPct, montoDesc, descuentoTotal, total: subtotal - descuentoTotal, aplicaDescuentoTotal };
}
// Descuento exacto (Bs) del producto cuando la proforma tiene un solo ítem.
function cambiarDescuentoLineaProforma(i, valor) {
    const l = lineasProforma[i]; if (!l) return;
    const bruto = l.cantidad * l.precio;
    l.descuentoMonto = Math.min(bruto, Math.max(0, num(valor)));
    renderLineasProforma();
    programarGuardadoBorrador();
}

function renderLineasProforma() {
    const unaLinea = lineasProforma.length === 1;
    $('tablaLineasProforma').innerHTML = lineasProforma.length
        ? lineasProforma.map((l, i) => {
            const bruto = l.cantidad * l.precio;
            const desc = Math.min(bruto, Math.max(0, num(l.descuentoMonto)));
            const importe = bruto - desc;
            const celdaDesc = unaLinea
                ? `<input type="number" class="pf-desc" value="${desc}" min="0" step="any" aria-label="Descuento (Bs)" onchange="cambiarDescuentoLineaProforma(${i}, this.value)">`
                : (desc > 0 ? bs(desc) : '—');
            return `<tr>
                <td class="num">${i + 1}</td>
                <td>${esc(l.codigo || '—')}</td>
                <td><b>${esc(l.nombre)}</b></td>
                <td>${esc(l.unidad || '—')}</td>
                <td>${esc(l.marca || (l.esServicio ? 'Servicio' : '—'))}</td>
                <td data-label="Cant." class="num">${l.cantidad}</td>
                <td data-label="P. unit." class="num">${bs(l.precio)}</td>
                <td data-label="Total" class="num">${bs(bruto)}</td>
                <td data-label="Desc." class="num">${celdaDesc}</td>
                <td data-label="Importe" class="num"><b>${bs(importe)}</b></td>
                <td><button class="icon-btn" title="Quitar" onclick="quitarLineaProforma(${i})">${ic('x')}</button></td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="11" class="empty">Agregue productos o servicios a la proforma.</td></tr>';
    const t = totalesProforma();
    const hayLin = lineasProforma.length > 0;
    const inpDesc = $('pfDescuento');
    if (inpDesc) {
        inpDesc.disabled = !t.aplicaDescuentoTotal;
        if (!t.aplicaDescuentoTotal) inpDesc.value = 0;
    }
    const hint = $('pfDescHint');
    if (hint) {
        hint.textContent = t.aplicaDescuentoTotal
            ? 'Porcentaje sobre toda la lista; aplica a todos los productos.'
            : 'Se habilita con 2 o más productos.';
    }
    $('pfSubtotal').textContent = hayLin ? bs(t.subtotal) : '—';
    $('pfDescLineas').textContent = hayLin ? `− ${bs(t.descLineas)}` : '—';
    const rowTotal = $('pfDescTotalRow');
    if (rowTotal) rowTotal.style.display = t.aplicaDescuentoTotal ? '' : 'none';
    const elTotal = $('pfDescTotal');
    if (elTotal) {
        elTotal.textContent = t.aplicaDescuentoTotal
            ? `− ${bs(t.montoDesc)}${t.descuentoPct > 0 ? ` (${t.descuentoPct}%)` : ''}`
            : '—';
    }
    $('pfTotal').textContent = hayLin ? bs(t.total) : '—';
}

function generarProforma() {
    const cliente = $('pfCliente').value.trim();
    if (!cliente) { Swal.fire({ icon: 'warning', title: 'Falta el cliente', text: 'Ingrese el nombre del cliente.' }); return; }
    if (!lineasProforma.length) { Swal.fire({ icon: 'warning', title: 'Proforma vacía', text: 'Agregue al menos un ítem.' }); return; }

    const t = totalesProforma();
    const val = id => { const el = $(id); return el ? String(el.value || '').trim() : ''; };
    cfg.proformaN += 1;
    const pf = {
        id: uid('PF'), numero: 'PF-' + pad(cfg.proformaN, 4), fecha: new Date().toISOString(),
        validez: Math.max(1, parseInt($('pfValidez').value) || 7), cliente,
        contacto: val('pfContacto') || [val('pfTelefono'), val('pfNit')].filter(Boolean).join(' · '),
        clienteDireccion: val('pfDireccion'), clienteCiudad: val('pfCiudad'), clienteTelefono: val('pfTelefono'),
        clienteAtn: val('pfAtn'), clienteNit: val('pfNit'), clienteZona: val('pfZona'), clienteEmail: val('pfEmail'),
        vendedor: val('pfVendedor'), vendedorCel: val('pfVendedorCel'), vendedorEmail: val('pfVendedorEmail'),
        moneda: 'BOLIVIANOS', usuario: leerUsuarioSesion() || '',
        obs: $('pfObs').value.trim(), items: lineasProforma.map(l => ({ ...l })),
        subtotal: t.subtotal, descLineas: t.descLineas, descuento: t.montoDesc, montoDesc: t.montoDesc,
        descuentoPct: t.descuentoPct, descuentoTotal: t.descuentoTotal, total: t.total
    };
    pf.clienteId = guardarClienteDeProforma(pf);
    proformas.unshift(pf);
    mov('proforma', `Proforma ${pf.numero} emitida para ${cliente}`, pf.total);
    borradorProforma = {};                    // lo cargado ya quedó como proforma emitida
    persistir();

    limpiarFormularioProforma();
    render();
    autocompletarDatosTallerProforma();
    imprimirProforma(pf);
}

// ---------- Registro de clientes ----------
// Guarda (o actualiza) los datos del cliente que se usaron en la proforma.
function guardarClienteDeProforma(pf) {
    const nombre = String(pf.cliente || '').trim();
    if (!nombre) return '';
    const datos = {
        nombre,
        direccion: pf.clienteDireccion || '',
        ciudad: pf.clienteCiudad || '',
        telefono: pf.clienteTelefono || '',
        atn: pf.clienteAtn || '',
        nit: pf.clienteNit || '',
        zona: pf.clienteZona || '',
        email: pf.clienteEmail || ''
    };
    let c = clientes.find(x => String(x.nombre || '').toLowerCase() === nombre.toLowerCase());
    if (!c) { c = { id: uid('CLI'), ...datos }; clientes.push(c); }
    else { Object.assign(c, datos); }
    return c.id;
}

// Al escribir el nombre del cliente, rellena con los datos guardados.
function alEscribirClienteProforma() {
    const nombre = String($('pfCliente').value || '').trim().toLowerCase();
    if (!nombre) return;
    const c = clientes.find(x => String(x.nombre || '').toLowerCase() === nombre);
    if (!c) return;
    const poner = (id, v) => { const el = $(id); if (el && v) el.value = v; };
    poner('pfDireccion', c.direccion); poner('pfCiudad', c.ciudad); poner('pfTelefono', c.telefono);
    poner('pfAtn', c.atn); poner('pfNit', c.nit); poner('pfZona', c.zona); poner('pfEmail', c.email);
}

function renderListaClientes() {
    const dl = $('listaClientes');
    if (!dl) return;
    dl.innerHTML = clientes.map(c => `<option value="${esc(c.nombre)}"></option>`).join('');
}

function construirDocProforma(pf) {
    const base = parseFecha(pf.fecha) || new Date();
    const vence = new Date(base); vence.setDate(vence.getDate() + (Number(pf.validez) || 0));
    // Los descuentos van separados: por producto (descLineas) y total en % (montoDesc).
    const descLineas = Math.max(0, Number(pf.descLineas) || 0);
    const descTotal = pf.descuentoTotal != null ? Number(pf.descuentoTotal) || 0 : (Number(pf.montoDesc) || 0) + descLineas;
    const montoDescPct = pf.montoDesc != null ? Number(pf.montoDesc) || 0 : Math.max(0, descTotal - descLineas);
    const doc = {
        tipo: 'PROFORMA',
        numero: pf.numero,
        fecha: pf.fecha,
        vence: vence.toISOString(),
        cliente: pf.cliente,
        contacto: pf.contacto,
        clienteDireccion: pf.clienteDireccion || '',
        clienteCiudad: pf.clienteCiudad || '',
        clienteTelefono: pf.clienteTelefono || pf.contacto || '',
        clienteAtn: pf.clienteAtn || '',
        clienteNit: pf.clienteNit || '',
        clienteZona: pf.clienteZona || '',
        clienteEmail: pf.clienteEmail || '',
        vendedor: pf.vendedor || '',
        vendedorCel: pf.vendedorCel || '',
        vendedorEmail: pf.vendedorEmail || '',
        moneda: pf.moneda || 'BOLIVIANOS',
        usuario: pf.usuario || '',
        items: pf.items,
        subtotal: pf.subtotal,
        descLineas,
        montoDesc: montoDescPct,
        total: pf.total,
        obs: pf.obs,
        nota: `Documento informativo, no constituye factura. Válido por ${pf.validez} día(s).`
    };
    if (typeof pf.descuentoPct === 'number') doc.descuentoPct = pf.descuentoPct;
    return doc;
}

// La proforma se imprime en hoja carta (diseño del taller) o en ticket de 80 mm.
// Sin formato explícito se pregunta, igual que en la nota de venta.
async function imprimirProforma(pf, formato) {
    const doc = construirDocProforma(pf);
    const fmt = formato || await elegirFormato('¿En qué formato imprimir la proforma?');
    if (!fmt) return;
    if (fmt === '80mm') { imprimirHTML(htmlProforma80(doc), { autoHeight: true, width: '80mm' }); return; }
    imprimirHTML(htmlProformaCarta(doc), { width: '216mm' });
}

// Los datos del taller salen solos en la proforma: vendedor y celular se
// completan con el propietario y el teléfono guardados si el campo está vacío.
function autocompletarDatosTallerProforma() {
    const poner = (id, valor) => {
        const el = $(id);
        if (el && !String(el.value || '').trim() && valor) el.value = valor;
    };
    poner('pfVendedor', cfg.propietario || CFG_INICIAL.propietario);
    poner('pfVendedorCel', cfg.telefono || '');
}

function itemNotaVenta(v) {
    const bruto = v.cantidad * v.precioUnit;
    let descPct = 0;
    let descMonto;
    if (v.descuentoTipo === 'porcentaje') {
        const rawPct = v.descuento ?? v.descuentoPct;
        descPct = Math.min(100, Math.max(0, Number(rawPct) || 0));
        descMonto = v.descuentoMonto != null ? Number(v.descuentoMonto) : bruto * descPct / 100;
    } else {
        // Ventas antiguas: el descuento se guardó como monto fijo en Bs.
        descMonto = v.descuentoMonto != null ? Number(v.descuentoMonto) : (Number(v.descuento) || 0);
        if (v.descuentoPct != null) descPct = Math.min(100, Math.max(0, Number(v.descuentoPct) || 0));
    }
    const item = { nombre: v.nombre, unidad: v.unidad, cantidad: v.cantidad, precio: v.precioUnit, descuentoMonto: descMonto };
    if (descPct > 0) item.descuentoPct = descPct;
    return { item, bruto, descMonto, descPct };
}

async function imprimirNotaVenta(id, formato) {
    const v = ventas.find(x => x.id === id);
    if (!v) return;
    const fmt = formato || await elegirFormato('Imprimir nota de venta');
    if (!fmt) return;
    // Si la venta vino de un carrito, se imprime una sola nota con todas sus líneas.
    if (v.grupoId) {
        const grupo = ventas.filter(x => x.grupoId === v.grupoId);
        if (grupo.length > 1) { imprimirNotaVentaGrupo(grupo, fmt); return; }
    }
    const { item, bruto, descMonto, descPct } = itemNotaVenta(v);
    const doc = {
        tipo: 'NOTA DE VENTA',
        numero: 'NV-' + String(v.id).slice(-5).toUpperCase(),
        fecha: v.fecha,
        cliente: v.cliente || 'Consumidor final',
        items: [item],
        subtotal: bruto,
        montoDesc: descMonto,
        total: v.total,
        nota: 'Gracias por confiar en nosotros.'
    };
    if (descPct > 0) doc.descuentoPct = descPct;
    imprimirTicket(doc, fmt);
}

function imprimirNotaVentaGrupo(grupo, formato) {
    const items = grupo.map(v => itemNotaVenta(v).item);
    const subtotal = sum(items, i => i.cantidad * i.precio);
    const montoDesc = sum(items, i => Number(i.descuentoMonto) || 0);
    const total = sum(grupo, v => Number(v.total) || 0);
    const base = grupo[0];
    const numero = 'NV-' + String(base.grupoId).replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase();
    imprimirTicket({
        tipo: 'NOTA DE VENTA',
        numero,
        fecha: base.fecha,
        cliente: base.cliente || 'Consumidor final',
        items,
        subtotal,
        montoDesc,
        total,
        nota: 'Gracias por confiar en nosotros.'
    }, formato);
}

// Pregunta en qué tipo de papel imprimir. Devuelve '80mm', 'carta' o null (cancelado).
async function elegirFormato(titulo) {
    if (typeof Swal === 'undefined') return cfg.tamanoImpresion === 'carta' ? 'carta' : '80mm';
    const r = await Swal.fire({
        icon: 'question',
        title: titulo || '¿En qué formato imprimir?',
        html: '<div style="font-size:13px;color:#5a6b74;margin-top:4px">Elegí el tipo de papel que tiene la impresora.</div>',
        showCancelButton: true,
        showDenyButton: true,
        confirmButtonText: 'Ticket 80 mm',
        denyButtonText: 'Hoja carta',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#0b1f3a',
        denyButtonColor: '#0e4a52',
        cancelButtonColor: '#8a9aa3'
    });
    if (r && r.isConfirmed) return '80mm';
    if (r && r.isDenied) return 'carta';
    return null;
}

// Comprobante: ticket térmico de 80mm u hoja carta. Sin formato explícito usa la configuración.
function imprimirTicket(doc, formato) {
    const fmt = formato || cfg.tamanoImpresion;
    if (fmt === 'carta') { imprimirTicketCarta(doc); return; }
    imprimirHTML(htmlTicket(doc), { autoHeight: true, width: '80mm' });
}

// Hoja de estilos común de los comprobantes en ticket térmico de 80 mm.
const TICKET80_CSS = `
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
    </style>`;

function htmlTicket(doc) {
    const filas = doc.items.map(l => {
        const cant = l.unidad ? `${l.cantidad} ${esc(l.unidad)}` : `${l.cantidad}`;
        const bruto = l.cantidad * l.precio;
        const descPct = Math.min(100, Math.max(0, Number(l.descuento) || 0));
        // Las proformas nuevas y las ventas llegan con descuentoMonto (monto fijo
        // en Bs). El fallback por porcentaje solo cubre proformas antiguas.
        const descMonto = l.descuentoMonto != null ? Number(l.descuentoMonto) : bruto * descPct / 100;
        const descPctLabel = Math.min(100, Math.max(0, Number(l.descuentoPct) || 0));
        let descLabel;
        if (descPctLabel > 0) {
            descLabel = `Desc. ${descPctLabel}% (- ${bs(descMonto)})`;
        } else if (l.descuentoMonto != null) {
            descLabel = `Desc. - ${bs(descMonto)}`;
        } else {
            descLabel = `Desc. ${descPct}% (- ${bs(descMonto)})`;
        }
        return `<tr>
            <td class="d"><b>${esc(l.nombre)}</b><br><span class="q">${cant} × ${bs(l.precio)}</span>${descMonto > 0 ? `<br><span class="q desc">${descLabel}</span>` : ''}</td>
            <td class="r">${bs(bruto - descMonto)}</td>
        </tr>`;
    }).join('');
    const montoDesc = Number(doc.montoDesc) || 0;
    const descPctDoc = Math.min(100, Math.max(0, Number(doc.descuentoPct) || 0));
    const esProforma = doc.descLineas != null;
    const descLineas = Number(doc.descLineas) || 0;
    const descTotLabel = descPctDoc > 0 ? `Descuento (${descPctDoc}%)` : 'Descuento';
    const filasDesc = esProforma
        ? `${descLineas > 0 ? `<div class="row"><span>Descuento</span><span>- ${bs(descLineas)}</span></div>` : ''}${montoDesc > 0 ? `<div class="row"><span>Descuento total${descPctDoc > 0 ? ` (${descPctDoc}%)` : ''}</span><span>- ${bs(montoDesc)}</span></div>` : ''}`
        : (montoDesc > 0 ? `<div class="row"><span>${descTotLabel}</span><span>- ${bs(montoDesc)}</span></div>` : '');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.numero || 'Comprobante')}</title>${TICKET80_CSS}</head><body><div class="ticket">
        <div class="t-head">
            <div class="t-brand">${esc(cfg.nombre)}</div>
            ${cfg.propietario ? `<div class="t-sub">${esc(cfg.propietario)}</div>` : ''}
            ${cfg.direccion ? `<div class="t-sub">${esc(cfg.direccion)}</div>` : ''}
            ${cfg.ci ? `<div class="t-sub">CI: ${esc(cfg.ci)}</div>` : ''}
            ${cfg.nit ? `<div class="t-sub">NIT: ${esc(cfg.nit)}</div>` : ''}
            ${cfg.telefono ? `<div class="t-sub">Tel: ${esc(cfg.telefono)}</div>` : ''}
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
            ${filasDesc}
            <div class="row total"><span>TOTAL</span><span>${bs(doc.total)}</span></div>
        </div>
        ${doc.obs ? `<div class="obs"><b>Obs.:</b> ${esc(doc.obs)}</div>` : ''}
        <div class="pie">
            <div class="gracias">¡Gracias por su preferencia!</div>
            ${esc(doc.nota || '')}
        </div>
    </div></body></html>`;
    return html;
}

// Comprobante en hoja carta: diseño de documento (encabezado, tabla de ítems,
// totales destacados, observaciones y firmas).
function imprimirTicketCarta(doc) {
    imprimirHTML(htmlTicketCarta(doc), { width: '216mm' });
}

function htmlTicketCarta(doc) {
    const filas = doc.items.map((l, i) => {
        const cant = l.unidad ? `${l.cantidad} ${esc(l.unidad)}` : `${l.cantidad}`;
        const bruto = l.cantidad * l.precio;
        const descPctRaw = Math.min(100, Math.max(0, Number(l.descuento) || 0));
        const descMonto = l.descuentoMonto != null ? Number(l.descuentoMonto) : bruto * descPctRaw / 100;
        let pctLabel = '';
        if (descMonto > 0) {
            const p = l.descuentoPct != null ? Number(l.descuentoPct)
                : (l.descuentoMonto == null ? descPctRaw : (bruto > 0 ? (descMonto / bruto) * 100 : 0));
            if (p > 0) pctLabel = `${p.toLocaleString('es-BO', { maximumFractionDigits: 1 })}%`;
        }
        return `<tr>
            <td class="c">${i + 1}</td>
            <td class="desc"><b>${esc(l.nombre)}</b></td>
            <td class="c">${cant}</td>
            <td class="r">${bs(l.precio)}</td>
            <td class="r">${descMonto > 0 ? `<span class="neg">- ${bs(descMonto)}</span>${pctLabel ? `<br><span class="pct">${pctLabel}</span>` : ''}` : '—'}</td>
            <td class="r strong">${bs(bruto - descMonto)}</td>
        </tr>`;
    }).join('');
    const montoDesc = Number(doc.montoDesc) || 0;
    const descPctDoc = Math.min(100, Math.max(0, Number(doc.descuentoPct) || 0));
    const esProforma = doc.descLineas != null;
    const descLineas = Number(doc.descLineas) || 0;
    let descRow = '';
    if (esProforma) {
        if (descLineas > 0) descRow += `<div class="row"><span>Descuento</span><span>- ${bs(descLineas)}</span></div>`;
        if (montoDesc > 0) descRow += `<div class="row"><span>Descuento total${descPctDoc > 0 ? ` (${descPctDoc}%)` : ''}</span><span>- ${bs(montoDesc)}</span></div>`;
    } else if (montoDesc > 0) {
        descRow = `<div class="row"><span>Descuento${descPctDoc > 0 ? ` (${descPctDoc}%)` : ''}</span><span>- ${bs(montoDesc)}</span></div>`;
    }
    const obsHtml = doc.obs
        ? `<div class="obs"><div class="k">Observaciones</div><div>${esc(doc.obs)}</div></div>`
        : '';
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.numero || 'Comprobante')}</title>
    <style id="page-size">@page{size:letter;margin:0}</style>
    <style>
        *{box-sizing:border-box}
        html,body{margin:0;padding:0}
        body{font-family:'Segoe UI',Arial,sans-serif;font-size:12.5px;line-height:1.5;color:#18242e;background:#fff}
        .sheet{width:216mm;min-height:279mm;padding:15mm 17mm 14mm;display:flex;flex-direction:column}
        .doc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding-bottom:14px;border-bottom:2px solid #0e4a52}
        .brand{display:flex;gap:12px;align-items:flex-start}
        .logo{width:46px;height:46px;border-radius:10px;background:#0e4a52;display:flex;align-items:center;justify-content:center;flex-shrink:0}
        .logo svg{width:26px;height:26px;fill:none;stroke:#fff;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
        .brand-name{font-size:22px;font-weight:700;color:#101c26;letter-spacing:.2px;line-height:1.15}
        .brand-meta{font-size:11px;color:#61707a;margin-top:3px;line-height:1.55}
        .doc-box{border:1px solid #dce2e1;border-radius:10px;padding:10px 14px;min-width:196px;text-align:right;background:#f7f9f8}
        .doc-box .tipo{font-size:11px;font-weight:700;letter-spacing:1.2px;color:#b0873a;text-transform:uppercase}
        .doc-box .numero{font-size:20px;font-weight:700;color:#101c26;line-height:1.2;margin:2px 0}
        .doc-box .meta{font-size:11px;color:#61707a;line-height:1.55}
        .doc-box .meta b{color:#18242e;font-weight:600}
        .client{margin-top:14px;display:flex;gap:14px}
        .client-field{flex:1;border:1px solid #e3e8e7;border-radius:9px;padding:9px 12px}
        .client-field .k{font-size:9.5px;text-transform:uppercase;letter-spacing:.8px;color:#61707a;font-weight:600}
        .client-field .v{font-size:13px;font-weight:600;color:#18242e;margin-top:1px;word-break:break-word}
        table{width:100%;border-collapse:collapse;margin-top:16px}
        thead th{background:#0e4a52;color:#fff;font-size:10px;text-transform:uppercase;letter-spacing:.6px;font-weight:600;padding:8px 9px;text-align:left}
        thead th.r{text-align:right}
        thead th.c{text-align:center}
        tbody td{padding:8px 9px;border-bottom:1px solid #e8edec;vertical-align:top;font-size:12px}
        tbody tr:nth-child(even){background:#fafbfb}
        tbody td.desc{width:40%;word-break:break-word}
        tbody td.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
        tbody td.c{text-align:center;white-space:nowrap}
        tbody td.strong{font-weight:700;color:#101c26}
        .neg{color:#b3402f;font-weight:600}
        .pct{font-size:10px;color:#61707a}
        .bottom{display:flex;justify-content:flex-end;align-items:flex-start;gap:20px;margin-top:16px}
        .obs{flex:1;border:1px solid #e3e8e7;border-radius:9px;padding:9px 12px;font-size:11.5px;color:#3e4f59;min-height:54px;word-break:break-word}
        .obs .k{font-size:9.5px;text-transform:uppercase;letter-spacing:.8px;color:#61707a;font-weight:600;margin-bottom:2px}
        .totals{width:240px;flex-shrink:0}
        .totals .row{display:flex;justify-content:space-between;padding:5px 2px;font-size:12px;color:#3e4f59}
        .totals .row.total{margin-top:5px;padding:9px 12px;background:#0e4a52;color:#fff;border-radius:8px;font-size:15px;font-weight:700}
        .totals .row.total span:last-child{font-variant-numeric:tabular-nums}
        .signs{display:flex;gap:40px;margin-top:44px}
        .sign{flex:1;border-top:1px solid #9aa8ae;padding-top:5px;font-size:10px;color:#61707a;text-align:center}
        .foot{margin-top:auto;padding-top:14px;border-top:1px dashed #c9d2d1;text-align:center;font-size:10px;color:#61707a}
        .foot .gracias{font-size:12px;font-weight:600;color:#0e4a52;margin-bottom:2px}
    </style></head><body><div class="sheet">
        <div class="doc-head">
            <div class="brand">
                <div class="logo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg></div>
                <div>
                    <div class="brand-name">${esc(cfg.nombre)}</div>
                    <div class="brand-meta">
                        ${cfg.propietario ? `<div>${esc(cfg.propietario)}</div>` : ''}
                        ${cfg.direccion ? `<div>${esc(cfg.direccion)}</div>` : ''}
                        ${cfg.ci ? `<div>CI: ${esc(cfg.ci)}</div>` : ''}
                        ${cfg.nit ? `<div>NIT: ${esc(cfg.nit)}</div>` : ''}
                        ${cfg.telefono ? `<div>Tel: ${esc(cfg.telefono)}</div>` : ''}
                    </div>
                </div>
            </div>
            <div class="doc-box">
                <div class="tipo">${esc(doc.tipo)}</div>
                ${doc.numero ? `<div class="numero">${esc(doc.numero)}</div>` : ''}
                <div class="meta">
                    <div>Fecha: <b>${fmtDia(doc.fecha)}</b></div>
                    ${doc.vence ? `<div>Válida hasta: <b>${fmtDia(doc.vence)}</b></div>` : ''}
                </div>
            </div>
        </div>
        <div class="client">
            <div class="client-field"><div class="k">Cliente</div><div class="v">${esc(doc.cliente || 'Consumidor final')}</div></div>
            ${doc.contacto ? `<div class="client-field"><div class="k">Contacto</div><div class="v">${esc(doc.contacto)}</div></div>` : ''}
        </div>
        <table>
            <thead><tr><th class="c" style="width:34px">#</th><th>Descripción</th><th class="c">Cant.</th><th class="r">P. unit.</th><th class="r">Descuento</th><th class="r">Importe</th></tr></thead>
            <tbody>${filas}</tbody>
        </table>
        <div class="bottom">
            ${obsHtml}
            <div class="totals">
                <div class="row"><span>Subtotal</span><span>${bs(doc.subtotal)}</span></div>
                ${descRow}
                <div class="row total"><span>TOTAL</span><span>${bs(doc.total)}</span></div>
            </div>
        </div>
        <div class="signs">
            <div class="sign">Entregado por</div>
            <div class="sign">Recibido conforme</div>
        </div>
        <div class="foot">
            <div class="gracias">¡Gracias por su preferencia!</div>
            ${esc(doc.nota || '')}
        </div>
    </div></body></html>`;
    return html;
}

// =====================================================
// PROFORMA EN HOJA CARTA (diseño del taller)
// Hoja vertical, fondo blanco, letra negra sans serif y bordes finos.
// =====================================================
let logoImprenta = '';

// Guarda el logo como data URL para que salga también sin internet.
async function cargarLogoImprenta() {
    if (logoImprenta || typeof fetch !== 'function') return;
    try {
        const r = await fetch('assets/logo-favio.png');
        if (!r.ok) return;
        const b = await r.blob();
        logoImprenta = await new Promise(res => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result || ''));
            fr.onerror = () => res('');
            fr.readAsDataURL(b);
        });
    } catch { /* sin logo: se imprime el nombre */ }
}

function fechaLarga(val) {
    const d = parseFecha(val);
    if (!d) return '—';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return dd + '/' + mm + '/' + d.getFullYear();
}

function cantidadTxt(n) {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? String(v) : v.toLocaleString('es-BO', { maximumFractionDigits: 3 });
}

function dosDec(n) {
    const v = Number(n) || 0;
    return v.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function htmlProformaCarta(doc) {
    const ahora = new Date();
    const hora = ahora.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false });
    const logo = logoImprenta || (typeof location !== 'undefined' ? new URL('assets/logo-favio.png', location.href).href : '');

    const filas = (doc.items || []).map((l, i) => {
        const cant = Number(l.cantidad) || 0;
        const precio = Number(l.precio) || 0;
        const total = cant * precio;
        const dscto = Math.max(0, Number(l.descuentoMonto) || 0);
        const importe = total - dscto;
        return `<tr>
            <td class="c">${i + 1}</td>
            <td class="cod">${esc(l.codigo || '')}</td>
            <td class="prod">${esc(l.nombre || '')}</td>
            <td class="c">${esc(l.unidad || '')}</td>
            <td class="c">${esc(l.marca || '')}</td>
            <td class="c">${cantidadTxt(cant)}</td>
            <td class="r">${dosDec(precio)}</td>
            <td class="r">${dosDec(total)}</td>
            <td class="r">${dscto > 0 ? dosDec(dscto) : '0.00'}</td>
            <td class="r">${dosDec(importe)}</td>
        </tr>`;
    }).join('');

    const descuento = Math.max(0, Number(doc.descLineas) || 0) + Math.max(0, Number(doc.montoDesc) || 0);
    const datoCliente = (k, v) => `<div><b>${k}:</b><span>${esc(v || '')}</span></div>`;

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.numero || 'PROFORMA')}</title>
    <style id="page-size">@page{size:letter portrait;margin:0}</style>
    <style>
        *{box-sizing:border-box}
        html,body{margin:0;padding:0;background:#fff;color:#000}
        body{font-family:Calibri,Arial,Helvetica,sans-serif;font-size:10px;line-height:1.35}
        .sheet{width:216mm;min-height:279mm;padding:12mm 12mm 10mm;background:#fff}
        .title{text-align:center;font-size:16px;font-weight:700;letter-spacing:2.5px;margin:0 0 10px}
        .head{display:grid;grid-template-columns:1fr 1.5fr 1fr;gap:8px;align-items:stretch;border:1px solid #000;padding:6px}
        .logo-box{border:1px solid #000;height:48px;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:2px}
        .logo-box img{max-width:100%;max-height:100%;object-fit:contain;display:block}
        .logo-box span{font-size:12px;font-weight:700;text-align:center;padding:2px 4px}
        .center{text-align:center;font-size:9.5px;line-height:1.5}
        .center strong{display:block;font-size:11px;letter-spacing:.2px}
        .cot{width:100%;border-collapse:collapse;font-size:9px;height:100%}
        .cot td{border:1px solid #000;padding:2px 4px}
        .cot td:first-child{width:46%;font-weight:600}
        .cot td:last-child{text-align:right;font-weight:700;white-space:nowrap}
        .cliente{border:1px solid #000;margin-top:8px;padding:6px 8px;display:grid;grid-template-columns:1fr 1fr;gap:1px 18px;font-size:9.5px}
        .cliente div{display:flex;gap:4px;align-items:baseline;min-height:13px}
        .cliente b{white-space:nowrap}
        .linea{border-top:1px solid #000;margin:8px 0 5px}
        .vend{font-size:9.5px;line-height:1.55}
        .vend .fila{display:flex;gap:26px;flex-wrap:wrap}
        table.items{width:100%;border-collapse:collapse;margin-top:8px;table-layout:fixed}
        table.items thead{display:table-header-group}
        table.items thead th{border-top:1px solid #000;border-bottom:1px solid #000;padding:3px 2px;font-size:8.5px;font-weight:700;text-align:center}
        table.items thead th.r{text-align:right}
        table.items thead th.l{text-align:left}
        table.items tbody td{padding:3px 2px;font-size:9.5px;vertical-align:top}
        table.items tbody td.c{text-align:center}
        table.items tbody td.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
        table.items tbody td.prod{word-wrap:break-word;white-space:normal;line-height:1.25;padding-right:6px}
        table.items tbody td.cod{text-align:center;word-break:break-all;font-size:8.5px}
        table.items tbody tr{page-break-inside:avoid}
        .tot{margin-top:8px;display:flex;justify-content:flex-end}
        .tot table{border-collapse:collapse;min-width:215px;font-size:10px}
        .tot td{padding:2px 4px}
        .tot td.lbl{text-align:right}
        .tot td.val{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;min-width:92px}
        .tot tr.grand td{border-top:1px solid #000;font-weight:700;font-size:11.5px;padding-top:4px}
        .pie{margin-top:7mm;border-top:1px solid #000;padding-top:4px;font-size:9px}
        .obs{margin-top:6px;font-size:9px}
    </style></head><body><div class="sheet">
        <div class="title">PROFORMA</div>

        <div class="head">
            <div class="logo-box">
                ${logo ? `<img src="${logo}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"><span style="display:none">${esc(cfg.nombre)}</span>` : `<span>${esc(cfg.nombre)}</span>`}
            </div>
            <div class="center">
                <strong>${esc(cfg.nombre)}</strong>
                ${cfg.propietario ? `${esc(cfg.propietario)}<br>` : ''}
                ${cfg.direccion ? `${esc(cfg.direccion)}<br>` : ''}
                ${cfg.telefono ? `Telf.: ${esc(cfg.telefono)}<br>` : ''}
                ${cfg.nit ? `NIT: ${esc(cfg.nit)}` : ''}
            </div>
            <table class="cot">
                <tr><td>N° Cotización</td><td>${esc(doc.numero || '')}</td></tr>
                <tr><td>Fecha</td><td>${fechaLarga(doc.fecha)}</td></tr>
                <tr><td>Moneda</td><td>${esc(doc.moneda || 'BOLIVIANOS')}</td></tr>
            </table>
        </div>

        <div class="cliente">
            ${datoCliente('Cliente', doc.cliente)}
            ${datoCliente('ATN', doc.clienteAtn)}
            ${datoCliente('Dirección', doc.clienteDireccion)}
            ${datoCliente('NIT', doc.clienteNit)}
            ${datoCliente('Ciudad', doc.clienteCiudad)}
            ${datoCliente('Zona', doc.clienteZona)}
            ${datoCliente('Teléfono', doc.clienteTelefono || doc.contacto)}
            ${datoCliente('Email', doc.clienteEmail)}
        </div>

        <div class="linea"></div>
        <div class="vend">
            <div class="fila"><span><b>Usuario:</b> ${esc(doc.usuario || leerUsuarioSesion() || '')}</span></div>
            <div class="fila">
                <span><b>Vendedor:</b> ${esc(doc.vendedor || '')}</span>
                <span><b>Cel:</b> ${esc(doc.vendedorCel || '')}</span>
                <span><b>Email:</b> ${esc(doc.vendedorEmail || '')}</span>
            </div>
        </div>

        <table class="items">
            <colgroup>
                <col style="width:4%"><col style="width:10%"><col style="width:30%"><col style="width:5%">
                <col style="width:11%"><col style="width:6%"><col style="width:9%"><col style="width:9%">
                <col style="width:8%"><col style="width:8%">
            </colgroup>
            <thead><tr>
                <th>N°</th><th>Código</th><th class="l">Producto</th><th>U.M.</th><th>Marca</th>
                <th>Cant.</th><th class="r">Precio</th><th class="r">Total</th><th class="r">Dscto.</th><th class="r">Importe</th>
            </tr></thead>
            <tbody>${filas}</tbody>
        </table>

        <div class="tot">
            <table>
                <tr><td class="lbl">Subtotal</td><td class="val">${dosDec(doc.subtotal)}</td></tr>
                <tr><td class="lbl">Descuento</td><td class="val">${dosDec(descuento)}</td></tr>
                <tr class="grand"><td class="lbl">TOTAL</td><td class="val">${dosDec(doc.total)}</td></tr>
            </table>
        </div>

        ${doc.obs ? `<div class="obs"><b>Obs.:</b> ${esc(doc.obs)}</div>` : ''}

        <div class="pie">Fecha: ${fechaLarga(doc.fecha)} &nbsp; Hora: ${hora} &nbsp; Usuario: ${esc(leerUsuarioSesion() || doc.usuario || '')}</div>
    </div></body></html>`;
}

// Proforma en ticket térmico de 80 mm: mismo diseño que la nota de venta.
function htmlProforma80(doc) {
    const filas = (doc.items || []).map(l => {
        const cant = Number(l.cantidad) || 0;
        const precio = Number(l.precio) || 0;
        const bruto = cant * precio;
        const dscto = Math.max(0, Number(l.descuentoMonto) || 0);
        const importe = bruto - dscto;
        const cantTxt = l.unidad ? `${cantidadTxt(cant)} ${esc(l.unidad)}` : `${cantidadTxt(cant)}`;
        const cod = l.codigo ? ` <span class="q">(${esc(l.codigo)})</span>` : '';
        const marca = l.marca ? `<br><span class="q">${esc(l.marca)}</span>` : '';
        return `<tr>
            <td class="d"><b>${esc(l.nombre || '')}</b>${cod}${marca}<br><span class="q">${cantTxt} × ${dosDec(precio)}</span>${dscto > 0 ? `<br><span class="q desc">Desc. - ${dosDec(dscto)}</span>` : ''}</td>
            <td class="r">${dosDec(importe)}</td>
        </tr>`;
    }).join('');

    const descuento = Math.max(0, Number(doc.descLineas) || 0) + Math.max(0, Number(doc.montoDesc) || 0);
    const tel = doc.clienteTelefono || doc.contacto || '';
    const datosCliente = [
        doc.clienteAtn ? `<div><b>ATN:</b> ${esc(doc.clienteAtn)}</div>` : '',
        doc.clienteNit ? `<div><b>NIT:</b> ${esc(doc.clienteNit)}</div>` : '',
        tel ? `<div><b>Tel:</b> ${esc(tel)}</div>` : '',
        doc.clienteDireccion ? `<div><b>Dir.:</b> ${esc(doc.clienteDireccion)}</div>` : '',
        doc.clienteCiudad ? `<div><b>Ciudad:</b> ${esc(doc.clienteCiudad)}</div>` : '',
        doc.clienteEmail ? `<div><b>Email:</b> ${esc(doc.clienteEmail)}</div>` : ''
    ].filter(Boolean).join('');
    const usuario = leerUsuarioSesion() || doc.usuario || '';

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.numero || 'PROFORMA')}</title>${TICKET80_CSS}</head><body><div class="ticket">
        <div class="t-head">
            <div class="t-brand">${esc(cfg.nombre)}</div>
            ${cfg.propietario ? `<div class="t-sub">${esc(cfg.propietario)}</div>` : ''}
            ${cfg.direccion ? `<div class="t-sub">${esc(cfg.direccion)}</div>` : ''}
            ${cfg.telefono ? `<div class="t-sub">Tel: ${esc(cfg.telefono)}</div>` : ''}
            ${cfg.nit ? `<div class="t-sub">NIT: ${esc(cfg.nit)}</div>` : ''}
        </div>
        <div class="t-doc">
            <div class="tipo">PROFORMA</div>
            <div class="meta">
                ${doc.numero ? `<div><b>${esc(doc.numero)}</b></div>` : ''}
                <div>${fmtDia(doc.fecha)}</div>
                ${doc.vence ? `<div>Válida hasta: ${fmtDia(doc.vence)}</div>` : ''}
                <div>${esc(doc.moneda || 'BOLIVIANOS')}</div>
            </div>
        </div>
        <div class="t-cli">
            <div><b>Cliente:</b> ${esc(doc.cliente || 'Consumidor final')}</div>
            ${datosCliente}
        </div>
        <table>
            <thead><tr><th>Descripción</th><th class="r">Importe</th></tr></thead>
            <tbody>${filas}</tbody>
        </table>
        <div class="tot">
            <div class="row"><span>Subtotal</span><span>${dosDec(doc.subtotal)}</span></div>
            ${descuento > 0 ? `<div class="row"><span>Descuento</span><span>- ${dosDec(descuento)}</span></div>` : ''}
            <div class="row total"><span>TOTAL</span><span>${dosDec(doc.total)}</span></div>
        </div>
        ${doc.obs ? `<div class="obs"><b>Obs.:</b> ${esc(doc.obs)}</div>` : ''}
        <div class="obs">
            ${doc.vendedor ? `<div><b>Vendedor:</b> ${esc(doc.vendedor)}</div>` : ''}
            ${doc.vendedorCel ? `<div><b>Cel.:</b> ${esc(doc.vendedorCel)}</div>` : ''}
            ${doc.vendedorEmail ? `<div><b>Email:</b> ${esc(doc.vendedorEmail)}</div>` : ''}
            ${usuario ? `<div><b>Usuario:</b> ${esc(usuario)}</div>` : ''}
        </div>
        <div class="pie">
            <div class="gracias">¡Gracias por su preferencia!</div>
            ${esc(doc.nota || '')}
        </div>
    </div></body></html>`;
}

async function reimprimirProforma(id) {
    const pf = proformas.find(p => p.id === id);
    if (pf) await imprimirProforma(pf);
}

// Los datos del taller ya no tienen formulario en pantalla: se imprimen los que
// están guardados. En Proformas solo queda el selector de tamaño de impresión.
function cargarDatosTaller() {
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    set('cfgNombre', cfg.nombre || '');
    set('cfgPropietario', cfg.propietario || '');
    set('cfgTelefono', cfg.telefono || '');
    set('cfgDireccion', cfg.direccion || '');
    set('cfgCi', cfg.ci || '');
    set('cfgNit', cfg.nit || '');
    set('cfgImpresora', cfg.tamanoImpresion === 'carta' ? 'carta' : '80mm');
}

function guardarDatosTaller() {
    if (soloAdmin()) return;
    const val = id => { const el = $(id); return el ? String(el.value || '').trim() : ''; };
    const nombre = val('cfgNombre');
    if (nombre) cfg.nombre = nombre;
    if ($('cfgPropietario')) cfg.propietario = val('cfgPropietario');
    if ($('cfgTelefono')) cfg.telefono = val('cfgTelefono');
    if ($('cfgDireccion')) cfg.direccion = val('cfgDireccion');
    if ($('cfgCi')) cfg.ci = val('cfgCi');
    if ($('cfgNit')) cfg.nit = val('cfgNit');
    if ($('cfgImpresora')) cfg.tamanoImpresion = val('cfgImpresora') === 'carta' ? 'carta' : '80mm';
    persistir();
    const brandNombre = $('brandNombre');
    if (brandNombre && cfg.nombre) brandNombre.textContent = cfg.nombre;
    toast('success', $('cfgNombre') ? 'Datos del taller guardados' : 'Tamaño de impresión guardado');
}

// ---------- Respaldo completo (JSON) ----------
// ---------- Roles ----------
var rolActual = 'admin';

function soloAdmin() {
    if (rolActual !== 'empleado') return false;
    if (typeof Swal !== 'undefined') {
        Swal.fire({ icon: 'warning', title: 'Solo administrador', text: 'Tu usuario no tiene permiso para esta acción.' });
    }
    return true;
}

function aplicarRol() {
    const empleado = rolActual === 'empleado';
    if (document.body && document.body.classList) document.body.classList.toggle('rol-empleado', empleado);
    document.querySelectorAll('[data-solo-admin]').forEach(el => { el.hidden = empleado; });
}

// ---------- Usuarios (Neon Auth) ----------
async function cargarUsuarios() {
    const cont = $('listaUsuarios');   // la sección de usuarios ya no está en pantalla
    try {
        const r = await fetch('api/usuarios', { cache: 'no-store', headers: await encabezadosAuth() });
        if (!r.ok) { if (cont) cont.innerHTML = '<span class="hint">No se pudieron cargar los usuarios.</span>'; return; }
        const d = await r.json();
        rolActual = d.rolActual === 'empleado' ? 'empleado' : 'admin';
        aplicarRol();
        if (!cont) return;
        const lista = d.usuarios || [];
        const editable = rolActual !== 'empleado';
        cont.innerHTML = lista.length
            ? lista.map(u => `<div class="usuario-fila"><b>${esc(u.nombre || u.email)}</b><span>${esc(u.email)}</span>${editable
                ? `<select onchange="cambiarRolUsuario('${esc(u.id)}', this.value)" aria-label="Rol">${['admin', 'empleado'].map(x => `<option value="${x}"${u.rol === x ? ' selected' : ''}>${x}</option>`).join('')}</select>`
                : `<em>${esc(u.rol)}</em>`}${u.sesiones ? `<small>${u.sesiones} sesión(es)</small>` : ''}</div>`).join('')
            : '<span class="hint">Todav\u00eda no hay usuarios.</span>';
    } catch {
        if (cont) cont.innerHTML = '<span class="hint">Sin conexión.</span>';
    }
}

async function cambiarRolUsuario(id, rol) {
    if (soloAdmin()) return;
    try {
        const r = await fetch('api/usuarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await encabezadosAuth()) },
            body: JSON.stringify({ action: 'rol', id, rol })
        });
        if (!r.ok) { const j = await r.json().catch(() => ({})); Swal.fire({ icon: 'error', title: 'No se pudo cambiar el rol', text: j.error || '' }); return; }
        toast('success', 'Rol actualizado');
        cargarUsuarios();
    } catch { toast('error', 'Sin conexión'); }
}

async function crearUsuarioApp() {
    if (soloAdmin()) return;
    const nombre = $('uNombre').value.trim();
    const email = $('uEmail').value.trim();
    const clave = $('uClave').value;
    if (!nombre || !email || clave.length < 8) {
        Swal.fire({ icon: 'warning', title: 'Datos incompletos', text: 'Completá nombre, correo y una contraseña de al menos 8 caracteres.' });
        return;
    }
    try {
        const r = await fetch('api/usuarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await encabezadosAuth()) },
            body: JSON.stringify({ nombre, email, clave })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
            Swal.fire({ icon: 'error', title: 'No se pudo crear el usuario', text: j.error || '' });
            return;
        }
        $('uNombre').value = ''; $('uEmail').value = ''; $('uClave').value = '';
        toast('success', 'Usuario creado');
        cargarUsuarios();
    } catch {
        Swal.fire({ icon: 'error', title: 'Sin conexión', text: 'No se pudo contactar con el servidor.' });
    }
}

function exportarRespaldo() {
    if (soloAdmin()) return;
    const respaldo = {
        app: 'sistema-taller-motos',
        version: 2,
        exportadoEn: new Date().toISOString(),
        inventario, servicios, ventas, gastos, trabajos, trabajadores, historial, proformas, cfg
    };
    const blob = new Blob([JSON.stringify(respaldo, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Respaldo_Taller_${hoyISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('success', 'Respaldo exportado');
}

function importarRespaldo(input) {
    if (soloAdmin()) return;
    const archivo = input.files[0]; if (!archivo) return;
    const lector = new FileReader();
    lector.onload = async e => {
        input.value = '';
        let db;
        try { db = JSON.parse(e.target.result); } catch {
            Swal.fire({ icon: 'error', title: 'Archivo inválido', text: 'El respaldo no es un JSON válido.' });
            return;
        }
        if (!db || typeof db !== 'object' || !Array.isArray(db.inventario)) {
            Swal.fire({ icon: 'error', title: 'Respaldo inválido', text: 'El archivo no tiene el formato de respaldo del taller.' });
            return;
        }
        const ok = await confirmar('¿Restaurar respaldo?', 'Se reemplazarán TODOS los datos actuales (inventario, ventas, gastos, trabajos, proformas e historial) por los del archivo.');
        if (!ok) return;

        inventario = normalizarInventario(db.inventario);
        servicios = comoArray(db.servicios);
        ventas = comoArray(db.ventas);
        gastos = comoArray(db.gastos);
        trabajos = comoArray(db.trabajos);
        trabajadores = normalizarTrabajadores(db.trabajadores);
        {
            const vistos = new Set(trabajadores.map(t => t.nombre.toLowerCase()));
            trabajos.forEach(j => {
                const n = String(j.empleado || '').trim();
                if (n && !vistos.has(n.toLowerCase())) {
                    vistos.add(n.toLowerCase());
                    trabajadores.push({ id: uid('EMP'), nombre: n });
                }
            });
        }
        historial = comoArray(db.historial);
        proformas = comoArray(db.proformas);
        cfg = Object.assign({ ...DEFAULT_CFG }, db.cfg && typeof db.cfg === 'object' ? db.cfg : {});
        lineasProforma = [];
        mov('sistema', 'Respaldo restaurado desde archivo');
        persistir();
        cargarDatosTaller();
        render();
        calcSplitTrabajo();
        toast('success', 'Respaldo restaurado');
    };
    lector.readAsText(archivo, 'UTF-8');
}
async function anularProforma(id) {
    if (soloAdmin()) return;
    const pf = proformas.find(p => p.id === id); if (!pf) return;
    if (pf.anulada) { toast('info', 'Esta proforma ya fue anulada'); return; }
    const ventaIds = Array.isArray(pf.ventaIds) ? pf.ventaIds : [];
    const vinculadas = ventas.filter(v => ventaIds.includes(v.id) || v.proforma === pf.numero);
    const texto = vinculadas.length
        ? `${pf.numero} — ${pf.cliente}. Se anularán ${vinculadas.length} venta(s) asociada(s) y se devolverá el stock.`
        : `${pf.numero} — ${pf.cliente}`;
    if (!await confirmar('¿Anular proforma?', texto)) return;
    await animarProceso('Anulando proforma...');
    for (const v of vinculadas) {
        if (v.tipo === 'producto') {
            const p = inventario.find(x => x.id === v.itemId);
            if (p) { p.cantidadActual = Math.round((p.cantidadActual + v.cantidad) * 1000) / 1000; recalcularImporteProducto(p); }
        }
        mov('venta', `Venta anulada: ${v.cantidad} × "${v.nombre}"`, -v.total);
    }
    if (vinculadas.length) {
        const ids = new Set(vinculadas.map(v => v.id));
        ventas = ventas.filter(v => !ids.has(v.id));
    }
    pf.anulada = true;
    pf.anuladaEn = new Date().toISOString();
    pf.convertida = false;
    delete pf.convertidaEn;
    delete pf.ventaIds;
    delete pf.anuladas;
    mov('proforma', `Proforma ${pf.numero} anulada`);
    persistir(); render();
    Swal.close();
    toast('success', 'Proforma anulada exitosamente');
}
async function eliminarProforma(id) {
    if (soloAdmin()) return;
    const pf = proformas.find(p => p.id === id); if (!pf) return;
    if (!await confirmar('¿Eliminar proforma?', `${pf.numero} — ${pf.cliente}`)) return;
    await animarProceso('Eliminando proforma...');
    proformas = proformas.filter(p => p.id !== id);
    mov('proforma', `Proforma ${pf.numero} eliminada`);
    persistir(); render();
    Swal.close();
    toast('success', 'Proforma eliminada exitosamente');
}
function renderProformas() {
    $('tablaProformas').innerHTML = proformas.length
        ? proformas.map(p => {
            const estado = p.anulada
                ? `<br><small style="color:var(--red);font-weight:600">Anulada</small>`
                : p.convertida
                    ? `<br><small style="color:#12805c;font-weight:600">Convertida en venta${p.anuladas ? ` (${p.anuladas} venta(s) anulada(s))` : ''}</small>`
                    : '';
            const acciones = [
                !p.anulada && !p.convertida ? `<button class="icon-btn" title="Convertir a venta" onclick="convertirProformaAVenta('${p.id}')">${ic('cart')}</button>` : '',
                `<button class="icon-btn" title="Imprimir" onclick="reimprimirProforma('${p.id}')">${ic('printer')}</button>`,
                !p.anulada ? `<button class="icon-btn" title="Anular proforma" onclick="anularProforma('${p.id}')">${ic('undo')}</button>` : '',
                `<button class="icon-btn" title="Eliminar" onclick="eliminarProforma('${p.id}')">${ic('trash')}</button>`
            ].join('');
            return `<tr>
            <td><b>${esc(p.numero)}</b>${estado}</td><td data-label="Fecha" class="date-cell">${fmtDia(p.fecha)}</td><td>${esc(p.cliente)}</td>
            <td data-label="Total" class="num"><b>${bs(p.total)}</b></td>
            <td style="white-space:nowrap">${acciones}</td></tr>`;
        }).join('')
        : '<tr><td colspan="5" class="empty">Aún no se emitieron proformas.</td></tr>';
}

// Convierte una proforma en venta (MANUAL: solo al pulsar el botón).
// Descuenta stock de los productos, registra las ventas y deja la proforma marcada.
function resolverItemLinea(l) {
    if (l.itemId) { const it = obtenerItem(l.itemId); if (it) return it; }
    const n = String(l.nombre || '').toLowerCase();
    return inventario.find(p => p.nombre.toLowerCase() === n)
        || servicios.find(s => s.nombre.toLowerCase() === n)
        || null;
}

async function convertirProformaAVenta(id) {
    const pf = proformas.find(p => p.id === id); if (!pf) return;
    if (pf.anulada) { toast('info', 'Esta proforma está anulada'); return; }
    if (pf.convertida) { toast('info', 'Esta proforma ya fue convertida en venta'); return; }
    if (!await confirmar('¿Convertir proforma en venta?', `${pf.numero} — ${pf.cliente} — Total ${bs(pf.total)}. Se descontará el stock de los productos.`)) return;

    const lineas = pf.items.map(l => ({ l, it: resolverItemLinea(l) }));

    // Validar stock agregado por producto (una misma referencia puede repetirse).
    const demanda = new Map();
    lineas.forEach(({ l, it }) => {
        if (it && !String(it.id).startsWith('SERV-')) demanda.set(it.id, (demanda.get(it.id) || 0) + num(l.cantidad));
    });
    const faltantes = [];
    demanda.forEach((cant, iid) => {
        const p = inventario.find(x => x.id === iid);
        if (p && cant > p.cantidadActual) faltantes.push(`${p.nombre}: pedís ${cant}, hay ${p.cantidadActual}`);
    });
    if (faltantes.length) {
        await Swal.fire({ icon: 'error', title: 'Stock insuficiente', html: faltantes.map(esc).join('<br>'), confirmButtonColor: '#0b1f3a' });
        return;
    }

    // Reparte el descuento adicional (global) de forma proporcional entre las líneas,
    // para que la suma de las ventas coincida con el total de la proforma.
    const base = sum(lineas, ({ l }) => Math.max(0, l.cantidad * l.precio - Math.min(l.cantidad * l.precio, num(l.descuentoMonto))));
    const gDesc = Math.min(base, Math.max(0, num(pf.montoDesc != null ? pf.montoDesc : pf.descuento)));
    const ventaIds = [];
    let acumulado = 0;

    lineas.forEach(({ l, it }, idx) => {
        const bruto = l.cantidad * l.precio;
        const lineDesc = Math.min(bruto, Math.max(0, num(l.descuentoMonto)));
        const neto = bruto - lineDesc;
        let share = idx === lineas.length - 1 ? (gDesc - acumulado) : (base > 0 ? gDesc * (neto / base) : 0);
        share = Math.min(neto, Math.max(0, share));
        acumulado += share;
        const descuentoMonto = lineDesc + share;
        const total = bruto - descuentoMonto;
        const esServ = l.esServicio != null ? !!l.esServicio : (it ? String(it.id).startsWith('SERV-') : true);
        // Usa el costo congelado al agregar la línea a la proforma; si es antigua, el costo actual.
        const costoUnit = esServ ? 0 : (l.costoUnit != null ? Number(l.costoUnit) || 0 : (it ? Number(it.precioCompra) || 0 : 0));
        const vid = uid('V');
        ventas.unshift({
            id: vid, fecha: new Date().toISOString(), tipo: esServ ? 'servicio' : 'producto',
            itemId: it ? it.id : null, nombre: l.nombre, unidad: l.unidad || '',
            cantidad: l.cantidad, precioUnit: l.precio, descuento: descuentoMonto, descuentoTipo: 'monto',
            descuentoMonto, costoUnit, total, costoTotal: costoUnit * l.cantidad, cliente: pf.cliente, proforma: pf.numero
        });
        ventaIds.push(vid);
        if (it && !esServ) { it.cantidadActual = Math.round((it.cantidadActual - l.cantidad) * 1000) / 1000; recalcularImporteProducto(it); }
    });

    pf.convertida = true;
    pf.convertidaEn = new Date().toISOString();
    pf.ventaIds = ventaIds;
    mov('venta', `Proforma ${pf.numero} convertida en venta (${pf.cliente})`, pf.total);
    persistir(); render();
    toast('success', 'Proforma convertida en venta');
}

// =====================================================
// IMPRESIÓN (iframe oculto)
// =====================================================
function imprimirHTML(html, opts = {}) {
    // En el celular el truco del iframe oculto no sirve: Safari de iOS y Chrome de
    // Android imprimen la pantalla que está a la vista, no el iframe, y sale la
    // app o una hoja vieja. Se abre el documento en una pestaña nueva y se pide
    // imprimir desde ahí.
    if (esDispositivoMovil() && !opts.forzarIframe) {
        let v = null;
        try { v = window.open('', '_blank'); } catch { v = null; }
        if (v && v.document) {
            try {
                const script = `<script>window.addEventListener('load', function () { setTimeout(function () { try { window.print(); } catch (e) {} }, 350); }); if (document.readyState === 'complete') { setTimeout(function () { try { window.print(); } catch (e) {} }, 350); }<\/script>`;
                const doc = html + script;
                v.document.open();
                v.document.write(doc);
                v.document.close();
                setTimeout(() => { try { v.focus(); } catch { /* ya cerrada */ } }, 50);
                return;
            } catch { /* si falla, sigue con el iframe */ }
        }
    }
    const auto = !!opts.autoHeight;
    const width = opts.width || '80mm';
    const conTamano = auto || !!opts.width;
    const f = document.createElement('iframe');
    f.style.cssText = conTamano
        ? `position:fixed;left:-9999px;top:0;width:${width};height:3000px;border:0;visibility:hidden`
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
                page.textContent = `@page{size:${width} ${Math.ceil(mm + 2)}mm;margin:0}`;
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
    $('listaHistorial').innerHTML = renderUltimosMovimientos(lista.slice(0, 300));
}
function exportarHistorial() {
    const lista = historialFiltrado();
    if (!lista.length) { toast('info', 'No hay datos para exportar'); return; }
    let csv = '\uFEFFFecha,Tipo,Detalle,Monto\n';
    lista.forEach(h => {
        csv += [csvCampo(fmtFecha(h.fecha)), csvCampo(h.tipo), csvCampo(h.detalle), h.monto ?? ''].join(',') + '\n';
    });
    descargarCSV(csv, 'Historial_Taller.csv');
}
// Borra el historial de verdad: se vacía en pantalla y se guarda el estado sin
// movimientos en la base (Neon) y en el navegador. Antes la acción dejaba un
// movimiento «Historial reiniciado» y no esperaba a que la base confirmara, así
// que al recargar los movimientos viejos volvían a aparecer.
async function limpiarHistorial() {
    if (soloAdmin()) return;
    const cuantos = historial.length;
    if (!cuantos) { toast('info', 'El historial ya está vacío'); return; }
    const r = await Swal.fire({
        icon: 'warning',
        title: '¿Eliminar todo el historial?',
        html: `Se borrarán <b>${cuantos}</b> movimiento(s) de la base de datos. Esta acción no se puede deshacer.`,
        showCancelButton: true,
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#b3402f'
    });
    if (!r.isConfirmed) return;

    Swal.fire({ title: 'Eliminando historial...', allowOutsideClick: false, allowEscapeKey: false, didOpen: () => Swal.showLoading() });
    historial = [];
    // Se cancela cualquier envío pendiente y se manda el estado vacío ahora mismo,
    // esperando la respuesta de la base antes de dar la tarea por terminada.
    if (typeof temporizadorEnvio !== 'undefined' && temporizadorEnvio) { clearTimeout(temporizadorEnvio); temporizadorEnvio = null; }
    const guardado = await enviarEstadoNeon();
    render();
    if (guardado) {
        toast('success', 'Historial eliminado', 2200);
    } else {
        Swal.fire({
            icon: 'warning',
            title: 'Eliminado en este dispositivo',
            text: 'No se pudo confirmar el guardado en la base. Se reintentará solo; si recargas y vuelven los movimientos, revisa la conexión.',
            confirmButtonText: 'Entendido'
        });
    }
}

// =====================================================
// IMPORTAR / EXPORTAR EXCEL (CSV)
// =====================================================
function descargarArchivo(blob, nombre) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function descargarCSV(csv, nombre) {
    descargarArchivo(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), nombre);
}

// Escapa un campo CSV respetando comillas, comas, punto y coma y saltos de línea.
function csvCampo(v) {
    const s = String(v ?? '');
    return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function detectarSeparadorCSV(texto) {
    let enComillas = false, coma = 0, puntoYComa = 0;
    for (let i = 0; i < texto.length; i++) {
        const c = texto[i];
        if (c === '"') { if (enComillas && texto[i + 1] === '"') i++; else enComillas = !enComillas; }
        else if (!enComillas && c === '\n') break;
        else if (!enComillas && c === ',') coma++;
        else if (!enComillas && c === ';') puntoYComa++;
    }
    return puntoYComa > coma ? ';' : ',';
}
// Parser CSV por caracteres: soporta campos entrecomillados, comillas dobles escapadas y CRLF.
function parsearCSV(texto, sep) {
    const filas = [];
    let fila = [], campo = '', enComillas = false;
    for (let i = 0; i < texto.length; i++) {
        const c = texto[i];
        if (enComillas) {
            if (c === '"') {
                if (texto[i + 1] === '"') { campo += '"'; i++; }
                else enComillas = false;
            } else campo += c;
        } else if (c === '"') enComillas = true;
        else if (c === sep) { fila.push(campo); campo = ''; }
        else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
        else if (c !== '\r') campo += c;
    }
    if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
    return filas;
}

// ---------- Exportación a Excel real (.xlsx) con estilos ----------
// ZIP mínimo (método "store", sin compresión) para armar el paquete OOXML.
function crc32Bytes(datos) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < datos.length; i++) {
        crc ^= datos[i];
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function empaquetarZip(archivos) {
    const enc = new TextEncoder();
    const ahora = new Date();
    const hora = ((ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1)) & 0xFFFF;
    const fecha = (((Math.max(1980, ahora.getFullYear()) - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate()) & 0xFFFF;
    const u16 = v => [v & 0xFF, (v >>> 8) & 0xFF];
    const u32 = v => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];

    const partes = [];
    const directorio = [];
    let offset = 0;
    archivos.forEach(a => {
        const nombre = enc.encode(a.nombre);
        const datos = enc.encode(a.contenido);
        const crc = crc32Bytes(datos);
        const local = new Uint8Array([
            ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(hora), ...u16(fecha),
            ...u32(crc), ...u32(datos.length), ...u32(datos.length), ...u16(nombre.length), ...u16(0)
        ]);
        partes.push(local, nombre, datos);
        directorio.push({ nombre, crc, tamano: datos.length, offset });
        offset += local.length + nombre.length + datos.length;
    });

    const centrales = [];
    let tamCentral = 0;
    directorio.forEach(d => {
        const reg = new Uint8Array([
            ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(hora), ...u16(fecha),
            ...u32(d.crc), ...u32(d.tamano), ...u32(d.tamano), ...u16(d.nombre.length), ...u16(0), ...u16(0),
            ...u16(0), ...u16(0), ...u32(0), ...u32(d.offset)
        ]);
        centrales.push(reg, d.nombre);
        tamCentral += reg.length + d.nombre.length;
    });

    const fin = new Uint8Array([
        ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(directorio.length), ...u16(directorio.length),
        ...u32(tamCentral), ...u32(offset), ...u16(0)
    ]);
    return new Blob([...partes, ...centrales, fin], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function xmlEsc(v) {
    return String(v ?? '')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function crearLibroInventarioXLSX() {
    const encabezados = ['Nombre', 'Cantidad', 'Precio compra', 'Precio venta', 'Categoría', 'Ubicación', 'Unidad', 'Código', 'Valor compra', 'Valor venta', 'Ganancia potencial'];
    const anchos = [36, 11, 15, 15, 15, 17, 9, 15, 16, 16, 18];
    const col = i => String.fromCharCode(65 + i);
    const ref = (i, f) => `${col(i)}${f}`;
    const cTexto = (r, v, s) => `<c r="${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    const cNumero = (r, v, s) => `<c r="${r}" s="${s}"><v>${Number.isFinite(v) ? v : 0}</v></c>`;

    const filaEnc = encabezados.map((h, i) => cTexto(ref(i, 1), h, 1)).join('');

    const filasXML = [];
    let totalCantidad = 0, totalCompra = 0, totalVenta = 0, totalGanancia = 0;
    inventario.forEach((r, idx) => {
        const n = idx + 2;
        const par = idx % 2 === 0; // primera fila blanca, siguiente bandeada
        const cantidad = Math.round(num(r.cantidadActual) * 1000) / 1000;
        const pc = Math.round(num(r.precioCompra) * 100) / 100;
        const pv = Math.round(num(r.precioVenta) * 100) / 100;
        const vc = Math.round(cantidad * pc * 100) / 100;
        const vv = Math.round(cantidad * pv * 100) / 100;
        const gan = Math.round((vv - vc) * 100) / 100;
        totalCantidad += cantidad; totalCompra += vc; totalVenta += vv; totalGanancia += gan;

        const sTexto = par ? 2 : 3;
        const sNumero = par ? 4 : 5;
        const sMoneda = par ? 6 : 7;
        const sGanancia = gan >= 0 ? (par ? 8 : 9) : (par ? 10 : 11);

        filasXML.push(`<row r="${n}">${[
            cTexto(ref(0, n), r.nombre, sTexto),
            cNumero(ref(1, n), cantidad, sNumero),
            cNumero(ref(2, n), pc, sMoneda),
            cNumero(ref(3, n), pv, sMoneda),
            cTexto(ref(4, n), r.categoria || '', sTexto),
            cTexto(ref(5, n), r.ubicacion || '', sTexto),
            cTexto(ref(6, n), r.unidad || '', sTexto),
            cTexto(ref(7, n), r.codigo || '', sTexto),
            cNumero(ref(8, n), vc, sMoneda),
            cNumero(ref(9, n), vv, sMoneda),
            cNumero(ref(10, n), gan, sGanancia)
        ].join('')}</row>`);
    });

    const nTotal = inventario.length + 2;
    const redondear2 = v => Math.round(v * 100) / 100;
    const filaTotal = [
        cTexto(ref(0, nTotal), 'TOTAL', 12),
        cNumero(ref(1, nTotal), Math.round(totalCantidad * 1000) / 1000, 13),
        `<c r="${ref(2, nTotal)}" s="12"/>`, `<c r="${ref(3, nTotal)}" s="12"/>`,
        `<c r="${ref(4, nTotal)}" s="12"/>`, `<c r="${ref(5, nTotal)}" s="12"/>`,
        `<c r="${ref(6, nTotal)}" s="12"/>`, `<c r="${ref(7, nTotal)}" s="12"/>`,
        cNumero(ref(8, nTotal), redondear2(totalCompra), 14),
        cNumero(ref(9, nTotal), redondear2(totalVenta), 14),
        cNumero(ref(10, nTotal), redondear2(totalGanancia), 14)
    ].join('');

    const colsXML = anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const ultimaFila = nTotal;
    const hojaXML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:K${ultimaFila}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${colsXML}</cols>
<sheetData>
<row r="1" ht="30" customHeight="1">${filaEnc}</row>
${filasXML.join('\n')}
<row r="${nTotal}" ht="22" customHeight="1">${filaTotal}</row>
</sheetData>
<autoFilter ref="A1:K${inventario.length + 1}"/>
<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
</worksheet>`;

    const estilosXML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2">
<numFmt numFmtId="164" formatCode="&quot;Bs &quot;#,##0.00"/>
<numFmt numFmtId="165" formatCode="#,##0.###"/>
</numFmts>
<fonts count="5">
<font><sz val="11"/><color rgb="FF1B2B33"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF0F4A52"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FF1F7A55"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FFB83A2F"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F4A52"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4F7F6"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8EFEE"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="4">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFDDE3E2"/></left><right style="thin"><color rgb="FFDDE3E2"/></right><top style="thin"><color rgb="FFDDE3E2"/></top><bottom style="thin"><color rgb="FFDDE3E2"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFDDE3E2"/></left><right style="thin"><color rgb="FFDDE3E2"/></right><top style="medium"><color rgb="FF0F4A52"/></top><bottom style="thin"><color rgb="FFDDE3E2"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFDDE3E2"/></left><right style="thin"><color rgb="FFDDE3E2"/></right><top style="thin"><color rgb="FFDDE3E2"/></top><bottom style="medium"><color rgb="FFB08639"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="165" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

    const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inventario" sheetId="1" r:id="rId1"/></sheets></workbook>`;

    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

    return empaquetarZip([
        { nombre: '[Content_Types].xml', contenido: contentTypes },
        { nombre: '_rels/.rels', contenido: rels },
        { nombre: 'xl/workbook.xml', contenido: workbook },
        { nombre: 'xl/_rels/workbook.xml.rels', contenido: workbookRels },
        { nombre: 'xl/styles.xml', contenido: estilosXML },
        { nombre: 'xl/worksheets/sheet1.xml', contenido: hojaXML }
    ]);
}

function exportarExcel() {
    if (!inventario.length) { toast('info', 'No hay productos para exportar'); return; }
    descargarArchivo(crearLibroInventarioXLSX(), 'Inventario_Taller.xlsx');
    toast('success', 'Inventario exportado a Excel');
}

function importarCSV(input) {
    const archivo = input.files[0]; if (!archivo) return;
    const lector = new FileReader();
    lector.onload = e => {
        input.value = '';
        const texto = String(e.target.result || '').replace(/^\uFEFF/, '');
        const sep = detectarSeparadorCSV(texto);
        const filas = parsearCSV(texto, sep).filter(f => f.some(c => String(c).trim() !== ''));
        if (!filas.length) { toast('warning', 'El archivo está vacío'); return; }
        const esEncabezado = f => {
            const c1 = String(f[1] ?? '').trim();
            return !c1 || isNaN(parseFloat(c1)) || /^cantidad$/i.test(c1);
        };
        const inicio = esEncabezado(filas[0]) ? 1 : 0;
        let conteo = 0, omitidos = 0;
        for (let i = inicio; i < filas.length; i++) {
            const c = filas[i];
            if (c.length < 2) { omitidos++; continue; }
            const nombre = String(c[0] ?? '').trim();
            const cantidad = parseFloat(String(c[1] ?? '').trim());
            if (!nombre || !isFinite(cantidad) || cantidad < 0) { omitidos++; continue; }
            const pc = Math.max(0, num(c[2]));
            const pv = Math.max(0, num(c[3]));
            const cat = String(c[4] ?? '').trim() || 'Mecánica';
            const ubi = String(c[5] ?? '').trim() || 'Sin asignar';
            const uni = String(c[6] ?? '').trim() || 'u.';
            let cod = String(c[7] ?? '').trim();
            const exist = inventario.find(r => r.nombre.toLowerCase() === nombre.toLowerCase());
            if (exist) {
                exist.cantidadActual = Math.round((exist.cantidadActual + cantidad) * 1000) / 1000;
                if (pc) exist.precioCompra = pc;
                if (pv) exist.precioVenta = pv;
                recalcularImporteProducto(exist);
            } else {
                if (cod && inventario.some(r => r.codigo && r.codigo.toLowerCase() === cod.toLowerCase())) cod = generarCodigo();
                const nuevo = {
                    id: uid('PROD'), nombre, cantidadActual: cantidad, unidad: uni,
                    precioCompra: pc, precioVenta: pv || pc, categoria: cat, ubicacion: ubi,
                    codigo: cod || generarCodigo(), foto: '', descuento: 0
                };
                inventario.push(recalcularImporteProducto(nuevo));
            }
            conteo++;
        }
        if (conteo > 0) {
            mov('stock', `Importación masiva: ${conteo} producto(s) cargados desde archivo${omitidos ? ` (${omitidos} fila(s) omitida(s))` : ''}`);
            persistir(); render();
            toast('success', `${conteo} producto(s) importados${omitidos ? ` · ${omitidos} omitidos` : ''}`);
        } else {
            toast('warning', 'No se encontraron filas válidas');
        }
    };
    lector.readAsText(archivo, 'UTF-8');
}