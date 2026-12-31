'use strict';

// Pruebas de humo sin dependencias externas: ejecutan app.js en un DOM simulado.
// Uso: node tests/smoke.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_SRC = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function boot(seed = {}, sessionSeed = {}, swalHandler = null, fetchStub = null) {
    const storage = new Map(Object.entries(seed));
    const sessionMap = new Map(Object.entries(sessionSeed));
    const elements = new Map();
    const docListeners = {};
    const prints = [];
    const swalCalls = [];
    let exportedBlob = null;

    const makeEl = id => {
        const classes = new Set();
        const attrs = {};
        const el = {
            id: id || '', value: '', textContent: '', innerHTML: '', checked: false, files: [],
            style: {}, dataset: {}, options: [],
            classList: {
                toggle(c, force) {
                    const on = force === undefined ? !classes.has(c) : !!force;
                    if (on) classes.add(c); else classes.delete(c);
                    return on;
                },
                add(...cs) { cs.forEach(c => classes.add(c)); },
                remove(...cs) { cs.forEach(c => classes.delete(c)); },
                contains(c) { return classes.has(c); }
            },
            addEventListener() {}, removeEventListener() {}, focus() {}, click() {}, remove() {},
            setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
            appendChild() {},
            querySelector() { return null; }, getBoundingClientRect() { return { height: 0 }; }
        };
        return el;
    };

    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, makeEl(id));
            return elements.get(id);
        },
        querySelectorAll() { return []; },
        createElement(tag) {
            const el = makeEl(tag);
            if (tag === 'iframe') {
                el.contentWindow = {
                    document: {
                        open() {}, write(html) { prints.push(html); }, close() {},
                        getElementById() { return makeEl('page-size'); },
                        querySelector() { return null; }
                    },
                    focus() {}, print() {}
                };
            }
            return el;
        },
        createElementNS() { return makeEl('svg'); },
        addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
        body: makeEl('body')
    };

    class FakeFileReader {
        readAsText(file) {
            FakeFileReader.last = this.onload({ target: { result: file.text } });
        }
    }

    const localStorage = {
        getItem(k) { return storage.has(k) ? storage.get(k) : null; },
        setItem(k, v) { storage.set(k, String(v)); },
        removeItem(k) { storage.delete(k); }
    };
    const sessionStorage = {
        getItem(k) { return sessionMap.has(k) ? sessionMap.get(k) : null; },
        setItem(k, v) { sessionMap.set(k, String(v)); },
        removeItem(k) { sessionMap.delete(k); }
    };

    const sandbox = {
        console, document, localStorage, sessionStorage,
        fetch: fetchStub || undefined,
        navigator: { mediaDevices: {} },
        Swal: {
            fire(opts) { swalCalls.push(opts); return Promise.resolve(swalHandler ? swalHandler(opts) : { isConfirmed: true }); },
            showLoading() {}, close() {}
        },
        FileReader: FakeFileReader,
        Blob, TextEncoder, TextDecoder,
        URL: {
            createObjectURL(blob) { exportedBlob = blob; return 'blob:test'; },
            revokeObjectURL() {}
        },
        setTimeout(fn) { try { fn(); } catch { /* stub */ } return 0; }, clearTimeout() {},
        window: { addEventListener() {}, scrollTo() {}, location: { href: '' } },
        JsBarcode() {}
    };
    sandbox.window.document = document;
    sandbox.window.localStorage = localStorage;
    sandbox.window.sessionStorage = sessionStorage;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(APP_SRC, ctx, { filename: 'app.js' });
    vm.runInContext(`
        globalThis.__t = {
            get inventario() { return inventario; }, set inventario(v) { inventario = v; },
            get ventas() { return ventas; }, set ventas(v) { ventas = v; },
            get proformas() { return proformas; }, set proformas(v) { proformas = v; },
            get trabajos() { return trabajos; }, set trabajos(v) { trabajos = v; },
            get trabajadores() { return trabajadores; }, set trabajadores(v) { trabajadores = v; },
            get historial() { return historial; }, set historial(v) { historial = v; },
            get cfg() { return cfg; }, set cfg(v) { cfg = v; },
            get lineasProforma() { return lineasProforma; },
            get borradorProforma() { return borradorProforma; },
            get fotoTemp() { return fotoTemp; }, set fotoTemp(v) { fotoTemp = v; },
            get lineasVenta() { return lineasVenta; },
            persistir, cargarDatosTaller, calcSplitTrabajo, calcMargenForm, toggleMenu, cerrarMenu, render, mov,
            actualizarUsuarioEncabezado, leerUsuarioSesion, cerrarSesionApp,
            agregarRepuesto, renderInventario, renderTrabajadores, agregarTrabajador, cambiarFiltroTrabajador,
            renderTrabajos, cambiarEstadoTrabajo, registrarTrabajo,
            agregarProductoACarrito, registrarVentaCarrito, totalesCarritoVenta,
            cambiarDescuentoLineaVenta, cambiarDescuentoLineaProforma, renderLineasVenta,
            irA, capturarEscaneoGlobal,
            agregarProductoVenta, renderProductosVenta, cambiarPaginaVenta, buscarVentaPagina,
            agregarProductoProformaVenta, renderProductosProforma, cambiarPaginaProforma, buscarProformaPagina,
            procesarCodigo, procesarCodigoProforma, escanearAProforma,
            codigoEscaneableValido, crearDetectorEstable, digitoControlEanOk,
            cajaVideoAPantalla, opcionesCamaraHtml5, hayDetectorNativo,
            guardarBorradorProforma, restaurarBorradorProforma, descartarBorradorProforma, limpiarFormularioProforma,
            agregarProductoAProforma, convertirProformaAVenta, anularVenta, anularProforma,
            totalesProforma, parsearCSV, csvCampo, detectarSeparadorCSV,
            exportarRespaldo, importarRespaldo, cargarEstado, exportarExcel,
            guardarDatosTaller, imprimirProforma, imprimirNotaVenta,
            reimprimirProforma,
            eliminarVenta, eliminarTrabajo, eliminarProforma,
            limpiarHistorial,
            productosSinStock, aplicarReposicionStock, mostrarAlertaStockDiaria
        };
    `, ctx);

    // Los datos viven solo en la base: para las pruebas se cargan en memoria
    // con el mismo formato que devuelve /api/estado (seed.tallerBD).
    if (seed.tallerBD) {
        vm.runInContext(`(() => {
            const d = JSON.parse(${JSON.stringify(String(seed.tallerBD))});
            inventario = normalizarInventario(d.inventario);
            servicios = comoArray(d.servicios);
            ventas = comoArray(d.ventas);
            gastos = comoArray(d.gastos);
            trabajos = comoArray(d.trabajos);
            trabajadores = normalizarTrabajadores(d.trabajadores);
            historial = comoArray(d.historial);
            proformas = comoArray(d.proformas);
            clientes = comoArray(d.clientes);
            cfg = Object.assign({ ...DEFAULT_CFG }, d.cfg && typeof d.cfg === 'object' ? d.cfg : {});
            borradorProforma = (d.borradorProforma && typeof d.borradorProforma === 'object') ? d.borradorProforma : {};
        })()`, ctx);
    }

    // Ejecuta el arranque de la app (equivale a DOMContentLoaded).
    (docListeners['DOMContentLoaded'] || []).forEach(fn => fn());

    return {
        t: sandbox.__t,
        storage,
        sessionStorage,
        window: sandbox.window,
        document: sandbox.document,
        elements,
        prints,
        swalCalls,
        FakeFileReader,
        getExportedBlob: () => exportedBlob
    };
}

const tick = () => new Promise(r => setTimeout(r, 0));

// Lee un ZIP "store" (sin compresión) y devuelve { nombre: contenido } validando CRC.
function leerZip(buf) {
    const entradas = {};
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    assert.ok(eocd >= 0, 'el ZIP debe tener EOCD');
    const total = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < total; k++) {
        assert.equal(buf.readUInt32LE(p), 0x02014b50, 'firma de entrada central');
        assert.equal(buf.readUInt16LE(p + 10), 0, 'método store');
        const crc = buf.readUInt32LE(p + 16);
        const tamano = buf.readUInt32LE(p + 24);
        const largoNombre = buf.readUInt16LE(p + 28);
        const largoExtra = buf.readUInt16LE(p + 30);
        const largoComentario = buf.readUInt16LE(p + 32);
        const offsetLocal = buf.readUInt32LE(p + 42);
        const nombre = buf.slice(p + 46, p + 46 + largoNombre).toString('utf8');
        assert.equal(buf.readUInt32LE(offsetLocal), 0x04034b50, 'firma local: ' + nombre);
        const lNombre = buf.readUInt16LE(offsetLocal + 26);
        const lExtra = buf.readUInt16LE(offsetLocal + 28);
        const inicio = offsetLocal + 30 + lNombre + lExtra;
        const datos = buf.slice(inicio, inicio + tamano);
        const esperado = require('node:zlib').crc32 ? require('node:zlib').crc32(datos) : null;
        if (esperado !== null) assert.equal(crc, esperado >>> 0, 'CRC de ' + nombre);
        entradas[nombre] = datos.toString('utf8');
        p += 46 + largoNombre + largoExtra + largoComentario;
    }
    return entradas;
}

(async () => {
    let passed = 0;
    const test = async (name, fn) => {
        try { await fn(); passed++; console.log(`ok - ${name}`); }
        catch (err) { console.error(`FAIL - ${name}`); throw err; }
    };

    await test('no se guarda nada en el navegador: los datos van solo a la base', () => {
        const { t, storage, sessionStorage } = boot();
        t.inventario.push({ id: 'P1', nombre: 'Filtro', cantidadActual: 5, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C1', foto: '' });
        t.persistir();
        assert.equal(storage.size, 0, 'el estado no se escribe en el navegador');
    });

    await test('el estado viejo del navegador ya no se usa ni se pisa con la foto inválida', () => {
        const seed = {
            inventarioMotos: JSON.stringify([{ id: 'P1', nombre: 'Filtro', cantidadActual: 5, precioCompra: 10, precioVenta: 20, codigo: 'C1' }]),
            ventasMotos: JSON.stringify([{ id: 'V0', tipo: 'producto', nombre: 'Filtro', cantidad: 1, precioUnit: 20, total: 20 }]),
            configMotos: JSON.stringify({ nombre: 'Mi Taller', proformaN: 4 })
        };
        const { t } = boot(seed);
        // Sin la base, el sistema arranca vacío: ya no hay datos locales.
        assert.equal(t.inventario.length, 0);
        assert.equal(t.ventas.length, 0);
    });

    await test('alerta diaria: avisa una vez por día solo por productos sin stock', () => {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        const hoy = d.toISOString().slice(0, 10);
        const base = {
            version: 2, servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [],
            historial: [], proformas: [], cfg: {}
        };
        const sinStock = {
            id: 'P0', nombre: 'Filtro', cantidadActual: 0, precioCompra: 10, precioVenta: 20,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C0', foto: ''
        };
        const conStock = {
            id: 'P1', nombre: 'Aceite', cantidadActual: 5, precioCompra: 10, precioVenta: 20,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C1', foto: ''
        };
        const db = { ...base, inventario: [sinStock, conStock] };
        const seed = { tallerBD: JSON.stringify(db) };
        const alertasDe = r => r.swalCalls.filter(c => c.customClass && c.customClass.popup === 'stock-alert-popup');

        const primero = boot(seed);
        const alertas = alertasDe(primero);
        assert.equal(alertas.length, 1);
        assert.equal(alertas[0].title, 'Productos sin stock');
        assert.match(alertas[0].html, /Filtro/);
        assert.doesNotMatch(alertas[0].html, /Aceite/);
        // El aviso no se repite en la misma sesión (se recuerda en memoria, no en el navegador).
        assert.equal(primero.t.mostrarAlertaStockDiaria(), false);
        assert.equal(alertasDe(primero).length, 1);

        const todoConStock = boot({ tallerBD: JSON.stringify({ ...base, inventario: [conStock] }) });
        assert.equal(alertasDe(todoConStock).length, 0, 'no debe avisar si hay stock');
    });

    await test('reposición de stock: suma cantidades, registra movimiento y persiste', () => {
        const { t, storage } = boot();
        const prod = {
            id: 'P0', nombre: 'Filtro', cantidadActual: 0, precioCompra: 10, precioVenta: 20,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C0', foto: ''
        };
        t.inventario.push(prod);
        const n = t.aplicarReposicionStock([
            { id: 'P0', cantidad: 4 },
            { id: 'P0', cantidad: 1.5 },
            { id: 'NO-EXISTE', cantidad: 3 },
            { id: 'P0', cantidad: 0 }
        ]);
        assert.equal(n, 2);
        assert.equal(prod.cantidadActual, 5.5);
        assert.ok(t.historial.some(h => h.tipo === 'stock' && /Reposición/.test(h.detalle)));
        assert.equal(t.inventario[0].cantidadActual, 5.5);
    });

    await test('registro de producto: costo total, descuento y importe', () => {
        const { t, document } = boot();
        const campo = id => document.getElementById(id).value;
        document.getElementById('cantidadActual').value = '4';
        document.getElementById('precioCompra').value = '10';
        document.getElementById('precioVenta').value = '25';
        document.getElementById('descuentoProducto').value = '0';
        t.calcMargenForm();
        assert.match(campo('importeCosto'), /40[,.]00/, 'costo total 4 × 10');
        assert.match(campo('importeVenta'), /100[,.]00/, 'importe 4 × 25');
        assert.match(document.getElementById('margenForm').textContent, /Margen: 60\.0%/);

        // Descuento por defecto: se resta del importe.
        document.getElementById('descuentoProducto').value = '5';
        t.calcMargenForm();
        assert.match(campo('importeVenta'), /95[,.]00/, 'importe con descuento');
        document.getElementById('descuentoProducto').value = '0';
        t.calcMargenForm();

        // La tarjeta del inventario muestra todos los campos del producto.
        t.inventario.push({ id: 'P1', nombre: 'Filtro', cantidadActual: 2, precioCompra: 10, precioVenta: 25, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C1', marca: 'NGK', codigoInterno: 'REP-1', descuento: 5, foto: '' });
        t.renderInventario();
        const html = document.getElementById('listaInventario').innerHTML;
        assert.match(html, /Marca NGK/);
        assert.match(html, /Cód\. interno REP-1/);
        assert.match(html, /Costo total<\/span><span class="val">Bs 20/);
        assert.match(html, /Descuento<\/span><span class="val">Bs 5/);
        assert.match(html, /Importe<\/span><span class="val">Bs 45/);
    });

    await test('historial: el botón Limpiar lo borra por completo, sin dejar movimientos', async () => {
        const { t, swalCalls } = boot();
        t.historial.push({ id: 'H1', fecha: new Date().toISOString(), tipo: 'venta', detalle: 'Venta de prueba', monto: 10 });
        t.historial.push({ id: 'H2', fecha: new Date().toISOString(), tipo: 'gasto', detalle: 'Gasto de prueba', monto: 5 });
        await t.limpiarHistorial();
        assert.equal(t.historial.length, 0, 'el historial queda vacío (no deja un movimiento «Historial reiniciado»)');
        assert.ok(swalCalls.some(c => /eliminar todo el historial/i.test(String(c.title || ''))), 'pide confirmación antes de borrar');
    });

    await test('registro de producto: si falta un campo avisa cuál y no lo guarda', async () => {
        const { t, document, swalCalls } = boot();
        const campo = (id, v) => { document.getElementById(id).value = v; };
        // Nombre, código, marca, precio compra y precio venta cargados: falta Ubicación.
        campo('nombreRepuesto', 'Sin ubicación');
        campo('codigoRepuesto', '7590000000031');
        campo('marcaRepuesto', 'NGK');
        campo('cantidadActual', '4');
        campo('unidadRepuesto', 'PZA');
        campo('precioCompra', '10');
        campo('precioVenta', '25');
        await t.agregarRepuesto();
        assert.equal(t.inventario.length, 0, 'no se registra el producto con campos vacíos');
        assert.ok(swalCalls.some(c => /Falta el campo: Ubicación/.test(String(c.title || ''))), 'la alerta nombra el campo que falta');

        // Varios campos vacíos: la alerta los enumera todos.
        const otro = boot();
        await otro.t.agregarRepuesto();
        const alerta = otro.swalCalls.find(c => /Faltan \d+ campos/.test(String(c.title || '')));
        assert.ok(alerta, 'avisa cuando faltan varios campos');
        assert.match(String(alerta.html), /Nombre del producto/);
        assert.match(String(alerta.html), /Código de barras/);
        assert.match(String(alerta.html), /Precio de venta/);
        assert.equal(otro.t.inventario.length, 0, 'no guarda nada');
    });

    await test('registro de producto: guarda costo total, descuento e importe (y aplica el descuento por defecto)', async () => {
        const { t, document } = boot();
        const campo = (id, v) => { document.getElementById(id).value = v; };
        campo('nombreRepuesto', 'Bujía con descuento');
        campo('codigoRepuesto', '7590000000017');
        campo('marcaRepuesto', 'NGK');
        campo('cantidadActual', '4');
        campo('unidadRepuesto', 'PZA');
        campo('precioCompra', '10');
        campo('precioVenta', '25');
        campo('descuentoProducto', '5');
        campo('ubicacionRepuesto', 'Caja');
        await t.agregarRepuesto();

        const p = t.inventario[0];
        assert.equal(p.descuento, 5, 'descuento por defecto');
        assert.equal(p.costoTotal, 40, 'costo total 4 × 10');
        assert.equal(p.importe, 95, 'importe 4 × 25 − 5');

        // El descuento por defecto se aplica al agregar el producto al carrito.
        t.agregarProductoACarrito(p);
        assert.equal(t.lineasVenta[0].descuentoMonto, 5);
        assert.equal(t.totalesCarritoVenta().total, 20);
    });

    await test('registro de producto: la foto elegida se guarda en el producto', async () => {
        const { t, document } = boot();
        const campo = (id, v) => { document.getElementById(id).value = v; };
        const foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
        t.fotoTemp = foto;
        campo('nombreRepuesto', 'Producto con foto');
        campo('codigoRepuesto', '7590000000024');
        campo('marcaRepuesto', 'BOSCH');
        campo('cantidadActual', '3');
        campo('unidadRepuesto', 'PZA');
        campo('precioCompra', '10');
        campo('precioVenta', '25');
        campo('ubicacionRepuesto', 'Caja 1');
        await t.agregarRepuesto();
        assert.equal(t.inventario[0].foto, foto, 'la foto queda guardada en el producto');
        // En la tarjeta del catálogo se muestra como imagen y con respaldo de icono.
        t.renderInventario();
        const html = document.getElementById('listaInventario').innerHTML;
        assert.match(html, /class="item-thumb has-foto"/);
        assert.match(html, /<img src="data:image\/jpeg;base64,/);
        // Al guardar, el campo de foto se limpia para el próximo producto.
        assert.equal(t.fotoTemp, '', 'la foto temporal se limpia');
    });

    await test('panel: alertas de stock muestran anillo, aviso y botón Reponer', () => {
        const { t, elements } = boot();
        const base = { precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', foto: '' };
        t.inventario = [
            { ...base, id: 'P1', nombre: 'Pastillas', cantidadActual: 1, codigo: 'C1' },
            { ...base, id: 'P0', nombre: 'Filtro', cantidadActual: 0, codigo: 'C0' },
            { ...base, id: 'P2', nombre: 'Aceite', cantidadActual: 8, codigo: 'C2' }
        ];
        t.render();
        const html = elements.get('listaAlertas').innerHTML;
        assert.match(html, /class="producto"/);
        assert.match(html, /--nivel:0/);
        assert.match(html, /--nivel:33/);
        assert.match(html, /Agotado · mínimo 3 u\./);
        assert.match(html, /Queda 1 u\. · mínimo 3 u\./);
        assert.match(html, /reponerProducto\('P0'\)/);
        assert.doesNotMatch(html, /Aceite/);
        assert.ok(html.indexOf('Filtro') < html.indexOf('Pastillas'), 'los agotados deben mostrarse primero');

        t.inventario = [{ ...base, id: 'P2', nombre: 'Aceite', cantidadActual: 8, codigo: 'C2' }];
        t.render();
        assert.match(elements.get('listaAlertas').innerHTML, /class="alertas-vacio"/);
    });

    await test('panel: últimos movimientos agrupan por día, marcan eliminados y muestran montos', () => {
        const { t, elements } = boot();
        t.historial = [
            { id: 'H3', fecha: '2026-12-23T22:19:00', tipo: 'venta', detalle: 'Venta eliminada: 1 × "Bujía para moto"', monto: -25 },
            { id: 'H2', fecha: '2026-12-19T18:48:00', tipo: 'venta', detalle: 'Venta: 1 × "Bujía para moto" a Bs 25,00', monto: 25 },
            { id: 'H1', fecha: '2026-12-19T18:33:00', tipo: 'venta', detalle: 'Venta: 1 × "Aro de llanta" a Bs 280,00 (desc. Bs 4,00) · Cliente: Noelia', monto: 280 }
        ];
        t.render();
        const html = elements.get('listaUltimos').innerHTML;
        assert.match(html, /class="dia">23 de diciembre<\/h3>/);
        assert.match(html, /class="dia">19 de diciembre<\/h3>/);
        assert.match(html, /class="mov eliminada"/);
        assert.match(html, /<span class="marca" aria-hidden="true">×<\/span>/);
        assert.match(html, /<time datetime="2026-12-23T22:19">10:19/);
        assert.match(html, /<h3>Bujía para moto<\/h3>/);
        assert.match(html, /<b>Venta eliminada<\/b> · 1 unidad/);
        assert.match(html, /<b>Venta<\/b> · 1 unidad · desc\. Bs 4,00 · Cliente: Noelia/);
        assert.match(html, /<span class="monto">Bs 25,00<\/span>/);
        assert.match(html, /<span class="monto">—<\/span>/);

        const histHtml = elements.get('listaHistorial').innerHTML;
        assert.match(histHtml, /class="dia">23 de diciembre<\/h3>/);
        assert.match(histHtml, /class="mov eliminada"/);
        assert.match(histHtml, /<b>Venta<\/b> · 1 unidad · desc\. Bs 4,00 · Cliente: Noelia/);

        t.historial = [];
        t.render();
        assert.match(elements.get('listaUltimos').innerHTML, /class="movs-vacio"/);
    });

    await test('panel: ventas de 7 días muestran resumen, barras y mejor día', () => {
        const { t, elements } = boot();
        const dia = (daysAgo, total, id) => {
            const d = new Date();
            d.setHours(12, 0, 0, 0);
            d.setDate(d.getDate() - daysAgo);
            const fecha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return { id, fecha, total };
        };
        t.ventas = [
            dia(0, 50, 'V1'),
            dia(1, 100, 'V2'),
            dia(2, 100, 'V3'),
            dia(2, 55, 'V4')
        ];
        t.render();
        const html = elements.get('chartSemana').innerHTML;
        assert.match(html, /Total de la semana/);
        assert.match(html, /Promedio por día/);
        assert.match(html, /Mejor día/);
        assert.match(html, /<strong>Bs 305,00<\/strong>/);
        assert.match(html, /<strong>Bs 43,57<\/strong>/);
        assert.match(html, /<ul class="dias" style="--max:155">/);
        assert.equal((html.match(/<li/g) || []).length, 7);
        assert.equal((html.match(/class="mejor"/g) || []).length, 1);
        assert.match(html, /<li class="mejor">[\s\S]*?style="--v:155"[\s\S]*?<b>Bs 155<\/b>\s*<\/li>/);
        assert.match(html, /style="--v:155"/);

        t.ventas = [];
        t.render();
        assert.match(elements.get('chartSemana').innerHTML, /class="plain-empty"/);
    });

    await test('CSV: comillas, comas, comillas escapadas y separador ;', () => {
        const { t } = boot();
        assert.equal(t.csvCampo('a,b'), '"a,b"');
        assert.equal(t.csvCampo('x "y"'), '"x ""y"""');
        assert.equal(t.csvCampo('simple'), 'simple');
        assert.equal(t.detectarSeparadorCSV('a;b;c\nd;e;f'), ';');
        assert.equal(t.detectarSeparadorCSV('"a;b",c\nd,e'), ',');
        const filas = t.parsearCSV('Nombre,Cantidad\n"A, b",2\n"x ""y""",3\n', ',')
            .map(f => Array.from(f));
        assert.deepEqual(filas[0], ['Nombre', 'Cantidad']);
        assert.deepEqual(filas[1], ['A, b', '2']);
        assert.deepEqual(filas[2], ['x "y"', '3']);
    });

    await test('proforma: costo histórico y anulación revierte stock/proforma', async () => {
        const { t } = boot();
        const prod = {
            id: 'PROD-1', nombre: 'Plato', cantidadActual: 10, precioCompra: 100, precioVenta: 200,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'X', foto: ''
        };
        t.inventario.push(prod);
        t.agregarProductoAProforma(prod, 2);
        const linea = t.lineasProforma[0];
        assert.equal(linea.costoUnit, 100);
        assert.equal(linea.esServicio, false);
        const pf = {
            id: 'PF-1', numero: 'PR-001', cliente: 'Cliente', fecha: new Date().toISOString(),
            items: [{ ...linea, total: 400 }], subtotal: 400, descLineas: 0, pctDesc: 0,
            montoDesc: 0, total: 400
        };
        t.proformas.push(pf);
        // Cambia el costo actual: la conversión debe usar el costo congelado (100).
        prod.precioCompra = 999;

        await t.convertirProformaAVenta('PF-1');
        assert.equal(t.ventas.length, 1);
        assert.equal(t.ventas[0].costoUnit, 100);
        assert.equal(t.ventas[0].costoTotal, 200);
        assert.equal(t.ventas[0].total, 400);
        assert.equal(prod.cantidadActual, 8);
        assert.equal(pf.convertida, true);
        assert.equal(pf.ventaIds.length, 1);

        await t.anularVenta(t.ventas[0].id);
        assert.equal(t.ventas.length, 0);
        assert.equal(prod.cantidadActual, 10);
        assert.equal(pf.convertida, false);
        assert.equal(pf.ventaIds, undefined);
    });

    await test('proforma: anular proforma anula sus ventas y devuelve stock', async () => {
        const { t, elements } = boot();
        const prod = {
            id: 'PROD-1', nombre: 'Plato', cantidadActual: 10, precioCompra: 100, precioVenta: 200,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'X', foto: ''
        };
        t.inventario.push(prod);
        t.agregarProductoAProforma(prod, 2);
        const linea = t.lineasProforma[0];
        const pf = {
            id: 'PF-1', numero: 'PR-001', cliente: 'Cliente', fecha: new Date().toISOString(),
            items: [{ ...linea, total: 400 }], subtotal: 400, descLineas: 0, pctDesc: 0,
            montoDesc: 0, total: 400
        };
        t.proformas.push(pf);

        await t.convertirProformaAVenta('PF-1');
        assert.equal(t.ventas.length, 1);
        assert.equal(prod.cantidadActual, 8);

        await t.anularProforma('PF-1');
        assert.equal(t.ventas.length, 0);
        assert.equal(prod.cantidadActual, 10);
        assert.equal(pf.anulada, true);
        assert.equal(pf.convertida, false);
        assert.equal(pf.ventaIds, undefined);
        assert.ok(t.historial.some(h => /Proforma PR-001 anulada/.test(h.detalle)));
        assert.ok(t.historial.some(h => /Venta anulada: 2 × "Plato"/.test(h.detalle)));

        // La tabla muestra la proforma como Anulada y sin botón para volver a anularla.
        const html = elements.get('tablaProformas').innerHTML;
        assert.match(html, /Anulada/);
        assert.doesNotMatch(html, /title="Anular proforma" onclick="anularProforma\('PF-1'\)"/);

        // Una proforma anulada no puede volver a convertirse en venta.
        await t.convertirProformaAVenta('PF-1');
        assert.equal(t.ventas.length, 0);
        assert.equal(pf.anulada, true);

        // Anular una proforma sin convertir no toca ventas y la deja marcada.
        const sinConvertir = {
            id: 'PF-2', numero: 'PR-002', cliente: 'Otro', fecha: new Date().toISOString(),
            items: [], subtotal: 0, descLineas: 0, pctDesc: 0, montoDesc: 0, total: 0
        };
        t.proformas.push(sinConvertir);
        await t.anularProforma('PF-2');
        assert.equal(sinConvertir.anulada, true);
        assert.equal(t.ventas.length, 0);
    });

    await test('respaldo: exportar e importar reemplaza el estado', async () => {
        const { t, storage, FakeFileReader, getExportedBlob } = boot();
        t.inventario.push({ id: 'PROD-A', nombre: 'Bujía', cantidadActual: 3, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' });
        t.persistir();
        t.exportarRespaldo();
        const blob = getExportedBlob();
        assert.ok(blob, 'debe generar un blob');
        const json = JSON.parse(await blob.text());
        assert.equal(json.version, 2);
        assert.equal(json.inventario[0].nombre, 'Bujía');

        // Importar el mismo respaldo sobre una base reiniciada con otro producto.
        const destino = boot();
        destino.t.inventario.push({ id: 'PROD-B', nombre: 'Aceite', cantidadActual: 1, precioCompra: 1, precioVenta: 2, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' });
        destino.t.importarRespaldo({ files: [{ text: JSON.stringify(json) }], value: 'x' });
        await destino.FakeFileReader.last;
        assert.equal(destino.t.inventario.length, 1);
        assert.equal(destino.t.inventario[0].nombre, 'Bujía');
    });

    await test('ventas: eliminar venta devuelve stock, revierte proforma y muestra animación/éxito', async () => {
        const { t, swalCalls } = boot();
        const prod = {
            id: 'PROD-2', nombre: 'Cadena', cantidadActual: 5, precioCompra: 50, precioVenta: 90,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C2', foto: ''
        };
        t.inventario.push(prod);
        t.agregarProductoAProforma(prod, 2);
        const pf = {
            id: 'PF-2', numero: 'PF-0002', cliente: 'Cliente', fecha: new Date().toISOString(),
            items: [{ ...t.lineasProforma[0], total: 180 }], subtotal: 180, descLineas: 0,
            montoDesc: 0, total: 180
        };
        t.proformas.push(pf);
        await t.convertirProformaAVenta('PF-2');
        assert.equal(prod.cantidadActual, 3);
        await t.eliminarVenta(t.ventas[0].id);
        assert.equal(t.ventas.length, 0);
        assert.equal(prod.cantidadActual, 5);
        assert.equal(pf.convertida, false);
        assert.ok(swalCalls.some(c => c.title === 'Eliminando venta...'), 'debe mostrar el estado de carga');
        assert.ok(swalCalls.some(c => c.toast === true && c.title === 'Venta eliminada exitosamente'), 'debe mostrar el toast de éxito');
    });

    await test('trabajos: eliminar trabajo muestra animación y toast de éxito', async () => {
        const { t, swalCalls } = boot();
        t.trabajos.push({ id: 'JOB-1', fecha: new Date().toISOString(), empleado: 'Juan', descripcion: 'Cambio de aceite', costo: 50, estado: 'Pendiente', pctTrabajador: 0 });
        await t.eliminarTrabajo('JOB-1');
        assert.equal(t.trabajos.length, 0);
        assert.ok(swalCalls.some(c => c.title === 'Eliminando trabajo...'), 'debe mostrar el estado de carga');
        assert.ok(swalCalls.some(c => c.toast === true && c.title === 'Trabajo eliminado exitosamente'), 'debe mostrar el toast de éxito');
    });

    await test('venta normal: se puede anular, devuelve stock y muestra el movimiento', async () => {
        const { t, elements } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(a);
        t.agregarProductoACarrito(a);
        await t.registrarVentaCarrito();
        assert.equal(t.ventas.length, 1);
        assert.equal(a.cantidadActual, 4);

        // La tabla de Ventas ofrece el botón para anular la venta hecha.
        const ventaId = t.ventas[0].id;
        assert.match(elements.get('tablaVentas').innerHTML, new RegExp(`title="Anular venta" onclick="anularVenta\\('${ventaId}'\\)"`));

        await t.anularVenta(ventaId);
        assert.equal(t.ventas.length, 0);
        assert.equal(a.cantidadActual, 5);
        assert.ok(t.historial.some(h => /^Venta anulada: 1 × "Bujía"/.test(h.detalle)));
        assert.match(elements.get('tablaVentas').innerHTML, /Aún no se registraron ventas/);
    });

    await test('ventas: todas las ventas listadas se pueden anular (sin límite de 25)', async () => {
        const { t, elements } = boot();
        const lista = Array.from({ length: 30 }, (_, i) => ({
            id: `V-${i}`, fecha: new Date().toISOString(), tipo: 'servicio', itemId: 'SERV-X',
            nombre: `Servicio ${i}`, unidad: '', cantidad: 1, precioUnit: 10, total: 10, costoUnit: 0, costoTotal: 0
        }));
        t.ventas = lista;
        t.render();
        const html = elements.get('tablaVentas').innerHTML;
        assert.match(html, /anularVenta\('V-0'\)/);
        assert.match(html, /anularVenta\('V-29'\)/);
    });

    await test('proformas: eliminar proforma muestra animación y toast de éxito', async () => {
        const { t, swalCalls } = boot();
        t.proformas.push({ id: 'PF-9', numero: 'PF-0009', cliente: 'Cliente', fecha: new Date().toISOString(), items: [], subtotal: 0, total: 0 });
        await t.eliminarProforma('PF-9');
        assert.equal(t.proformas.length, 0);
        assert.ok(swalCalls.some(c => c.title === 'Eliminando proforma...'), 'debe mostrar el estado de carga');
        assert.ok(swalCalls.some(c => c.toast === true && c.title === 'Proforma eliminada exitosamente'), 'debe mostrar el toast de éxito');
    });

    await test('impresión: la nota respeta el formato elegido (80mm o carta)', async () => {
        const { t, elements, prints, storage } = boot();
        const venta = {
            id: 'V-1', fecha: new Date().toISOString(), tipo: 'producto', nombre: 'Filtro',
            unidad: 'u.', cantidad: 1, precioUnit: 20, descuentoMonto: 0, total: 20, costoUnit: 10, costoTotal: 10
        };
        t.ventas.push(venta);

        await t.imprimirNotaVenta('V-1', '80mm');
        assert.match(prints[0], /class="ticket"/);
        assert.doesNotMatch(prints[0], /class="sheet"/);

        // El select guarda la configuración por defecto (onchange="guardarDatosTaller()").
        elements.get('cfgNombre').value = 'Mi Taller';
        elements.get('cfgImpresora').value = 'carta';
        t.guardarDatosTaller();
        assert.equal(t.cfg.tamanoImpresion, 'carta');

        await t.imprimirNotaVenta('V-1', 'carta');
        assert.match(prints[1], /class="sheet"/);
        assert.doesNotMatch(prints[1], /class="ticket"/);
    });

    await test('impresión: pregunta el formato y usa la opción elegida (hoja carta)', async () => {
        const { t, prints, swalCalls } = boot({}, {}, opts => (opts && opts.showDenyButton ? { isDenied: true } : { isConfirmed: true }));
        t.ventas.push({
            id: 'V-2', fecha: new Date().toISOString(), tipo: 'servicio', nombre: 'Cambio de aceite',
            unidad: '', cantidad: 1, precioUnit: 50, descuentoMonto: 0, total: 50, costoUnit: 0, costoTotal: 0
        });

        await t.imprimirNotaVenta('V-2');
        assert.ok(swalCalls.some(c => c.showDenyButton && /imprimir/i.test(String(c.title || ''))), 'debe preguntar el formato');
        assert.match(prints[0], /class="sheet"/);
        assert.doesNotMatch(prints[0], /class="ticket"/);
    });

    await test('impresión: cancelar el formato no imprime nada', async () => {
        const { t, prints } = boot({}, {}, () => ({}));
        t.ventas.push({
            id: 'V-3', fecha: new Date().toISOString(), tipo: 'servicio', nombre: 'Alineación',
            unidad: '', cantidad: 1, precioUnit: 30, descuentoMonto: 0, total: 30, costoUnit: 0, costoTotal: 0
        });
        await t.imprimirNotaVenta('V-3');
        assert.equal(prints.length, 0);
    });

    await test('impresión: la proforma sale en hoja carta con su diseño', async () => {
        const { t, prints, swalCalls } = boot();
        const pf = {
            id: 'PF-1', numero: 'PF-0001', fecha: new Date().toISOString(), validez: 7,
            cliente: 'Ana', contacto: '', obs: '', items: [{ id: 'PROD-A', nombre: 'Bujía', unidad: 'u.', cantidad: 2, precio: 25, descuentoMonto: 0, codigo: '7591234567890', marca: 'NGK' }],
            subtotal: 50, descLineas: 0, montoDesc: 0, descuentoPct: 0, descuentoTotal: 0, total: 50
        };
        // Sin formato explícito se pregunta (el Swal de prueba responde “Ticket 80 mm”).
        await t.imprimirProforma(pf);
        assert.ok(swalCalls.some(c => c.showDenyButton && /proforma/i.test(String(c.title || ''))), 'debe preguntar el formato');
        assert.match(prints[0], /class="ticket"/);

        await t.imprimirProforma(pf, 'carta');
        const idx = prints.length - 1;
        assert.match(prints[idx], /size:letter portrait/, 'hoja carta vertical');
        prints.splice(0, idx);
        assert.match(prints[0], /class="title">PROFORMA</, 'titulo PROFORMA');
        assert.match(prints[0], /N° Cotización/, 'recuadro de cotizacion');
        assert.match(prints[0], /BOLIVIANOS/, 'moneda');
        assert.match(prints[0], /NGK/, 'marca del producto');
        assert.match(prints[0], /Importe/, 'columna importe');
    });

    await test('impresión: la proforma sale en ticket de 80 mm y respeta el formato', async () => {
        const { t, prints } = boot();
        const pf = {
            id: 'PF-2', numero: 'PF-0002', fecha: new Date().toISOString(), validez: 7,
            cliente: 'Ana', contacto: '4441234', obs: 'Entrega en taller',
            vendedor: 'Favio', vendedorCel: '70012345',
            items: [
                { id: 'PROD-A', nombre: 'Bujía', unidad: 'u.', cantidad: 2, precio: 25, descuentoMonto: 5, codigo: '7591234567890', marca: 'NGK' },
                { id: 'PROD-B', nombre: 'Aceite', unidad: 'L', cantidad: 1, precio: 40, descuentoMonto: 0, codigo: '', marca: '' }
            ],
            subtotal: 90, descLineas: 5, montoDesc: 0, descuentoPct: 0, descuentoTotal: 5, total: 85
        };

        await t.imprimirProforma(pf, '80mm');
        assert.match(prints[0], /class="ticket"/, 'ticket térmico');
        assert.doesNotMatch(prints[0], /class="sheet"/, 'no usa la hoja carta');
        assert.match(prints[0], /@page\{size:80mm/, 'tamaño de página 80mm');
        assert.match(prints[0], /PROFORMA/);
        assert.match(prints[0], /PF-0002/);
        assert.match(prints[0], /Válida hasta:/);
        assert.match(prints[0], /NGK/, 'marca del producto');
        assert.match(prints[0], /2 u\. × 25,00/, 'cantidad y precio');
        assert.match(prints[0], /Desc\. - 5,00/, 'descuento por línea');
        assert.match(prints[0], /TOTAL/, 'total');
        assert.match(prints[0], /85,00/, 'importe total');
        assert.match(prints[0], /45,00/, 'importe de la línea con descuento');
        assert.match(prints[0], /Entrega en taller/, 'observaciones');
        assert.match(prints[0], /Vendedor:/, 'vendedor');

        // Cancelar el diálogo de formato no imprime nada.
        const cancel = boot({}, {}, () => ({}));
        await cancel.t.imprimirProforma(pf);
        assert.equal(cancel.prints.length, 0);
    });

    await test('proformas emitidas: imprimir pregunta el formato y no hay vista previa', async () => {
        const { t, elements, prints, swalCalls } = boot({}, {}, opts => (opts && opts.showDenyButton ? { isDenied: true } : { isConfirmed: true }));
        t.proformas.push({
            id: 'PF-E1', numero: 'PF-0007', fecha: new Date().toISOString(), validez: 7,
            cliente: 'María López', contacto: '4449876', obs: '',
            items: [{ id: 'PROD-A', nombre: 'Bujía', unidad: 'u.', cantidad: 1, precio: 30, descuentoMonto: 0, codigo: 'A1', marca: 'NGK' }],
            subtotal: 30, descLineas: 0, montoDesc: 0, descuentoPct: 0, descuentoTotal: 0, total: 30
        });
        t.render();
        const fila = elements.get('tablaProformas').innerHTML;
        assert.match(fila, /title="Imprimir"/, 'botón de imprimir en la lista');
        assert.doesNotMatch(fila, /Vista previa/, 'ya no hay botón de vista previa');

        // El botón de imprimir pregunta el formato, igual que la nota de venta.
        await t.reimprimirProforma('PF-E1');
        assert.ok(swalCalls.some(c => c.showDenyButton && /proforma/i.test(String(c.title || ''))), 'pregunta el formato');
        assert.match(prints[prints.length - 1], /size:letter portrait/, 'la opción elegida (carta) manda');
    });

    await test('respaldo: rechaza JSON inválido sin borrar datos', async () => {
        const { t } = boot();
        t.inventario.push({ id: 'PROD-A', nombre: 'Bujía', cantidadActual: 3, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' });
        t.importarRespaldo({ files: [{ text: '{invalido' }], value: 'x' });
        await tick();
        assert.equal(t.inventario.length, 1);
    });

    await test('búsqueda: filtra productos por código y por nombre sin tildes', () => {
        const { t, elements } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        const b = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 2, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' };
        t.inventario.push(a, b);

        elements.get('buscadorRepuestos').value = 'B1';
        t.renderInventario();
        const porCodigo = elements.get('listaInventario').innerHTML;
        assert.match(porCodigo, /Aceite/);
        assert.doesNotMatch(porCodigo, /Bujía/);

        elements.get('buscadorRepuestos').value = 'bujia';
        t.renderInventario();
        const porNombre = elements.get('listaInventario').innerHTML;
        assert.match(porNombre, /Bujía/);
        assert.doesNotMatch(porNombre, /Aceite/);
    });

    await test('búsqueda: filtra empleados por nombre sin tildes', () => {
        const { t, elements } = boot();
        t.trabajadores.push({ id: 'EMP-1', nombre: 'José Pérez' }, { id: 'EMP-2', nombre: 'Ana Gómez' });
        t.renderTrabajadores();
        elements.get('filtroTrabajador').value = 'perez';
        t.renderTrabajadores();
        const html = elements.get('listaTrabajadores').innerHTML;
        assert.match(html, /José Pérez/);
        assert.doesNotMatch(html, /Ana Gómez/);
    });

    await test('encabezado: muestra el usuario de la sesión y el botón de cerrar sesión', () => {
        const sinSesion = boot();
        const usuarioVacio = sinSesion.elements.get('usuarioActual');
        assert.equal(usuarioVacio.textContent, 'Invitado');
        assert.equal(usuarioVacio.classList.contains('sin-sesion'), true);

        const conAdmin = boot({ tm_login_admin_v1: JSON.stringify({ usuario: 'admin' }) });
        const usuarioAdmin = conAdmin.elements.get('usuarioActual');
        assert.equal(usuarioAdmin.textContent, 'admin');
        assert.equal(usuarioAdmin.classList.contains('sin-sesion'), false);

        const conSesion = boot(
            { tm_login_admin_v1: JSON.stringify({ usuario: 'admin' }) },
            { tm_login_session_v1: JSON.stringify({ usuario: 'favio' }) }
        );
        assert.equal(conSesion.elements.get('usuarioActual').textContent, 'favio');

        conSesion.t.cerrarSesionApp();
        assert.equal(conSesion.sessionStorage.getItem('tm_login_session_v1'), null);
        assert.equal(conSesion.window.location.href, 'login/index.html?cerrado=1');
    });

    await test('menú mobile: toggleMenu abre, cierra y actualiza aria-expanded', () => {
        const { t, elements } = boot();
        t.toggleMenu();
        const nav = elements.get('navPrincipal');
        const btn = elements.get('navToggle');
        assert.equal(nav.classList.contains('open'), true);
        assert.equal(btn.classList.contains('open'), true);
        assert.equal(btn.getAttribute('aria-expanded'), 'true');
        t.toggleMenu();
        assert.equal(nav.classList.contains('open'), false);
        assert.equal(btn.classList.contains('open'), false);
        assert.equal(btn.getAttribute('aria-expanded'), 'false');
    });

    await test('venta: descuento exacto con un producto y descuento total (%) con dos o más', () => {
        const { t, document } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        const b = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 2, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' };
        t.inventario.push(a, b);

        // Un solo producto: el descuento es el monto exacto de su fila.
        t.agregarProductoACarrito(a);
        assert.match(document.getElementById('tablaLineasVenta').innerHTML, /class="cart-desc"/, 'la fila permite descuento');
        t.cambiarDescuentoLineaVenta(0, '1.5');
        assert.equal(t.totalesCarritoVenta().total, 6.5);
        assert.equal(document.getElementById('carritoDescWrap').style.display, 'none', 'el descuento total (%) no se muestra con un solo producto');

        // Dos productos: el descuento de la fila no aplica y va el % del total.
        t.agregarProductoACarrito(b);
        document.getElementById('carritoDescuento').value = '10';
        assert.equal(t.totalesCarritoVenta().total, 25.2, '28 menos 10%');
        t.renderLineasVenta();
        assert.equal(document.getElementById('carritoDescWrap').style.display, '', 'aparece el descuento total (%)');
    });

    await test('proformas: lista de productos de a 5 con paginador y toque para agregar', () => {
        const { t, elements, document } = boot();
        const mk = n => ({ id: 'P' + n, nombre: 'Producto ' + n, cantidadActual: 5, precioCompra: 3, precioVenta: 10, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C' + n, marca: 'Yamaha', descuento: n === 2 ? 3 : 0, foto: '' });
        for (let i = 1; i <= 8; i++) t.inventario.push(mk(i));

        t.renderProductosProforma();
        const lista = document.getElementById('listaProductosProforma');
        assert.match(document.getElementById('paginacionProforma').innerHTML, /Página 1 de 2/);
        assert.equal((lista.innerHTML.match(/class="picker-row[^"]*"/g) || []).length, 5, 'muestra 5 por página');
        assert.match(lista.innerHTML, /picker-codigo">C1<\/td>/);
        assert.match(lista.innerHTML, /<td data-label="Marca">Yamaha<\/td>/);
        assert.match(lista.innerHTML, /<td data-label="U\.M\.">u\.<\/td>/);
        // Encabezados del picker: todas las columnas de la imagen de referencia.
        assert.match(lista.innerHTML, /<th class="num">Nº<\/th><th>Código<\/th><th>Producto<\/th><th>U\.M\.<\/th><th>Marca<\/th><th class="num">Cant\.<\/th><th class="num">Precio<\/th><th class="num">Total<\/th><th class="num">Dscto\.<\/th><th class="num">Importe<\/th>/);
        // Cant. × Precio = Total; Dscto. es el monto fijo guardado; Importe = Total − Dscto.
        assert.match(lista.innerHTML, /class="num">5<\/td><td data-label="Precio" class="num picker-precio">Bs 10,00<\/td><td data-label="Total" class="num">Bs 50,00<\/td><td data-label="Dscto\." class="num">Bs 0,00<\/td><td data-label="Importe" class="num picker-importe">Bs 50,00<\/td>/);
        assert.match(lista.innerHTML, /class="num">5<\/td><td data-label="Precio" class="num picker-precio">Bs 10,00<\/td><td data-label="Total" class="num">Bs 50,00<\/td><td data-label="Dscto\." class="num">Bs 3,00<\/td><td data-label="Importe" class="num picker-importe">Bs 47,00<\/td>/, 'el descuento guardado (Producto 2) se resta del total');

        t.cambiarPaginaProforma(2);
        assert.match(document.getElementById('paginacionProforma').innerHTML, /Página 2 de 2/);
        assert.match(elements.get('listaProductosProforma').innerHTML, /Producto 6/);

        // Tocar un producto lo suma a la proforma; repetir acumula cantidad.
        t.agregarProductoProformaVenta('P1');
        assert.equal(t.lineasProforma.length, 1);
        assert.equal(t.lineasProforma[0].itemId, 'P1');
        // La fila del detalle muestra los mismos campos que la proforma impresa.
        const detalle = document.getElementById('tablaLineasProforma').innerHTML;
        assert.match(detalle, /<td>C1<\/td>/, 'código');
        assert.match(detalle, /<td>Yamaha<\/td>/, 'marca');
        assert.match(detalle, /<td>u\.<\/td>/, 'unidad de medida');
        assert.match(detalle, /class="num">1<\/td>/, 'número de línea');
        t.agregarProductoProformaVenta('P1');
        assert.equal(t.lineasProforma[0].cantidad, 2);
        assert.equal(t.totalesProforma().total, 20);

        // Buscador: filtra y vuelve a la página 1.
        document.getElementById('buscadorProforma').value = 'Producto 8';
        t.buscarProformaPagina(1);
        assert.match(elements.get('listaProductosProforma').innerHTML, /Producto 8/);
        assert.match(document.getElementById('paginacionProforma').innerHTML, /Página 1 de 1/);
    });

    await test('proforma: con un solo producto el descuento se carga en su fila', () => {
        const { t, elements } = boot();
        const p = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(p);
        t.agregarProductoAProforma(p);
        assert.match(elements.get('tablaLineasProforma').innerHTML, /class="pf-desc"/, 'la fila permite descuento');
        t.cambiarDescuentoLineaProforma(0, '2');
        assert.equal(t.totalesProforma().total, 6);
        assert.equal(t.lineasProforma[0].descuentoMonto, 2);

        // Con dos productos el descuento de la fila se muestra como texto, no como casilla.
        t.agregarProductoAProforma(p);
        assert.doesNotMatch(elements.get('tablaLineasProforma').innerHTML, /class="pf-desc"/);
    });

    await test('trabajos: la tarjeta de empleado usa el diseño nuevo y conserva acciones', () => {
        const { t, elements } = boot();
        t.trabajadores.push({ id: 'EMP-1', nombre: 'José Pérez' });
        t.trabajos.push({ id: 'JOB-1', fecha: new Date().toISOString(), empleado: 'José Pérez', descripcion: 'Rectificado', costo: 100, estado: 'Pendiente', pctTrabajador: 30 });
        t.renderTrabajadores();
        const html = elements.get('listaTrabajadores').innerHTML;
        assert.match(html, /class="empleado"/);
        assert.match(html, /Editar/);
        assert.match(html, /Eliminar/);
        assert.match(html, /Pendientes/);
        assert.match(html, /cambiarFiltroTrabajador\('EMP-1'/);
        assert.doesNotMatch(html, /class="rapido"/, 'la tarjeta de empleado no repite el formulario de trabajo');
        assert.doesNotMatch(html, /agregarTrabajoTrabajador/, 'solo se registra trabajo en el panel de Registrar trabajo');
    });

    await test('trabajos: el formulario elige entre los empleados ya registrados', () => {
        const { t, elements, document } = boot();
        t.trabajadores.push({ id: 'EMP-1', nombre: 'José Pérez' }, { id: 'EMP-2', nombre: 'Ana Ruiz' });
        t.renderTrabajos();
        const html = elements.get('trabEmpleado').innerHTML;
        assert.match(html, /<option value="José Pérez">José Pérez<\/option>/);
        assert.match(html, /<option value="Ana Ruiz">Ana Ruiz<\/option>/);
        assert.match(html, /Seleccione un empleado/);

        // Registrar con el empleado elegido en la lista.
        const campo = id => document.getElementById(id);
        campo('trabEmpleado').value = 'Ana Ruiz';
        campo('trabDescripcion').value = 'Cambio de aceite';
        campo('trabCosto').value = '100';
        campo('trabEstado').value = 'Pendiente';
        campo('trabPct').value = '30';
        t.registrarTrabajo();
        assert.equal(t.trabajos.length, 1);
        assert.equal(t.trabajos[0].empleado, 'Ana Ruiz');

        // Sin empleados registrados, el selector lo avisa.
        const vacio = boot();
        vacio.t.renderTrabajos();
        assert.match(vacio.elements.get('trabEmpleado').innerHTML, /Sin empleados registrados/);
    });

    await test('trabajos: el estado Adelanto está disponible y se puede cambiar', () => {
        const { t, elements } = boot();
        t.trabajadores.push({ id: 'EMP-1', nombre: 'José Pérez' });
        t.trabajos.push({ id: 'JOB-1', fecha: new Date().toISOString(), empleado: 'José Pérez', descripcion: 'Rectificado', costo: 100, estado: 'Pendiente', pctTrabajador: 30 });
        t.renderTrabajadores();
        const html = elements.get('listaTrabajadores').innerHTML;
        assert.match(html, /<option value="Adelanto"/, 'el selector de estado ofrece Adelanto');
        assert.match(html, /Adelantos/, 'hay filtro de adelantos');

        t.cambiarEstadoTrabajo('JOB-1', 'Adelanto');
        assert.equal(t.trabajos[0].estado, 'Adelanto');
        t.cambiarEstadoTrabajo('JOB-1', 'Inventado');
        assert.equal(t.trabajos[0].estado, 'Adelanto', 'no acepta estados inválidos');

        // Resumen por estado en la franja de trabajos.
        t.renderTrabajos();
        assert.match(elements.get('resAdelanto').textContent, /100/);
        // Sigue contando como trabajo activo para el reparto tienda/trabajador.
        assert.match(elements.get('resSplitTotal').textContent, /100/);
    });

    await test('carrito: escanear varios productos acumula líneas y registra la venta', async () => {
        const { t } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        const b = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 2, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' };
        t.inventario.push(a, b);

        t.agregarProductoACarrito(a);
        t.agregarProductoACarrito(b);
        t.agregarProductoACarrito(a); // El mismo producto suma cantidad.
        assert.equal(t.lineasVenta.length, 2);
        assert.equal(t.lineasVenta[0].cantidad, 2);
        assert.equal(t.totalesCarritoVenta().total, 36);

        await t.registrarVentaCarrito();
        assert.equal(t.ventas.length, 2);
        assert.ok(t.ventas.every(v => v.grupoId), 'las ventas del carrito comparten grupo');
        assert.equal(a.cantidadActual, 3);
        assert.equal(b.cantidadActual, 1);
        assert.equal(t.lineasVenta.length, 0);
    });

    await test('ventas: lista de productos de a 5 con paginador y toque para agregar al carrito', () => {
        const { t, elements, document } = boot();
        const mk = n => ({ id: 'P' + n, nombre: 'Producto ' + n, cantidadActual: 10, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C' + n, marca: 'NGK', descuento: n === 1 ? 5 : 0, foto: '' });
        for (let i = 1; i <= 12; i++) t.inventario.push(mk(i));

        t.renderProductosVenta();
        const lista = document.getElementById('listaProductosVenta');
        // 12 productos → 3 páginas de 5.
        assert.match(document.getElementById('paginacionVenta').innerHTML, /Página 1 de 3/);
        assert.equal((lista.innerHTML.match(/class="picker-row[^"]*"/g) || []).length, 5, 'muestra 5 productos');
        assert.match(lista.innerHTML, /Producto 1/);
        assert.doesNotMatch(lista.innerHTML, /Producto 6/);
        // Cada fila muestra todos los campos: código, marca, U.M., Cant., Precio, Total, Dscto. e Importe.
        assert.match(lista.innerHTML, /picker-codigo">C1<\/td>/);
        assert.match(lista.innerHTML, /<td data-label="Marca">NGK<\/td>/);
        assert.match(lista.innerHTML, /<td data-label="U\.M\.">u\.<\/td>/);
        assert.match(lista.innerHTML, /<th class="num">Nº<\/th><th>Código<\/th><th>Producto<\/th><th>U\.M\.<\/th><th>Marca<\/th><th class="num">Cant\.<\/th><th class="num">Precio<\/th><th class="num">Total<\/th><th class="num">Dscto\.<\/th><th class="num">Importe<\/th>/);
        // Producto 1: Cant. 10 × Precio Bs 8,00 = Bs 80,00; Dscto. guardado Bs 5,00; Importe Bs 75,00.
        assert.match(lista.innerHTML, /class="num">10<\/td><td data-label="Precio" class="num picker-precio">Bs 8,00<\/td><td data-label="Total" class="num">Bs 80,00<\/td><td data-label="Dscto\." class="num">Bs 5,00<\/td><td data-label="Importe" class="num picker-importe">Bs 75,00<\/td>/);

        // Página 2: los siguientes 5.
        t.cambiarPaginaVenta(2);
        assert.match(document.getElementById('paginacionVenta').innerHTML, /Página 2 de 3/);
        assert.match(lista.innerHTML, /Producto 6/);
        assert.doesNotMatch(lista.innerHTML, /Producto 1<|Producto 1 ·/);

        // Última página: los 2 que quedan.
        t.cambiarPaginaVenta(3);
        assert.match(document.getElementById('paginacionVenta').innerHTML, /Página 3 de 3/);
        assert.equal((lista.innerHTML.match(/class="picker-row[^"]*"/g) || []).length, 2);

        // Tocar un producto lo suma al carrito.
        t.agregarProductoVenta('P1');
        // La fila del carrito muestra las mismas columnas que el detalle de la proforma.
        const filaCarrito = document.getElementById('tablaLineasVenta').innerHTML;
        assert.match(filaCarrito, /<td>C1<\/td>/, 'código');
        assert.match(filaCarrito, /<td>NGK<\/td>/, 'marca');
        assert.match(filaCarrito, /<td>u\.<\/td>/, 'unidad de medida');
        assert.match(filaCarrito, /class="num">1<\/td>/, 'número de línea');
        assert.equal(t.lineasVenta.length, 1);
        assert.equal(t.lineasVenta[0].itemId, 'P1');
        assert.equal(t.lineasVenta[0].cantidad, 1);
        t.agregarProductoVenta('P1');
        assert.equal(t.lineasVenta[0].cantidad, 2, 'repetir suma cantidad');

        // El buscador filtra y vuelve a la página 1.
        document.getElementById('buscadorVenta').value = 'Producto 12';
        t.buscarVentaPagina(1);
        assert.match(lista.innerHTML, /Producto 12/);
        assert.match(document.getElementById('paginacionVenta').innerHTML, /Página 1 de 1/);
        assert.equal(elements.get('ventaProdCount').textContent, '1 producto');
    });

    await test('venta: productos de la lista y escaneados se suman a la misma venta', async () => {
        const { t, elements } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', marca: 'NGK', foto: '' };
        const b = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 5, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', marca: 'Yamaha', foto: '' };
        t.inventario.push(a, b);

        t.agregarProductoVenta('PROD-A');        // lista: Bujía x1
        t.agregarProductoVenta('PROD-A');        // lista: Bujía x2
        await t.procesarCodigo('B1');            // escaneo: Aceite x1
        assert.equal(t.lineasVenta.length, 2);
        assert.equal(t.lineasVenta[0].cantidad, 2);
        assert.equal(t.lineasVenta[1].itemId, 'PROD-B');

        await t.registrarVentaCarrito();
        assert.equal(t.ventas.length, 2);
        assert.equal(a.cantidadActual, 3);
        assert.equal(b.cantidadActual, 4);
        assert.equal(t.lineasVenta.length, 0);

        // Costo total e importe del producto se recalculan con el stock nuevo.
        assert.equal(a.costoTotal, 15, '3 × 5 de compra');
        assert.equal(a.importe, 24, '3 × 8 de venta');

        // Ventas recientes muestra los mismos campos que las otras tablas.
        const recientes = elements.get('tablaVentas').innerHTML;
        assert.match(recientes, /<td data-label="Código">A1<\/td>/, 'código');
        assert.match(recientes, /Bujía/, 'producto');
        assert.match(recientes, /<td data-label="Marca">NGK<\/td>/, 'marca');
        assert.match(recientes, /<td data-label="Código">B1<\/td>/, 'código del escaneado');
    });

    await test('escáner: el lector físico agrega el producto aunque el foco no esté en el campo', async () => {
        const { t } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'TM1234567890', foto: '' };
        t.inventario.push(a);
        t.irA('ventas');

        // El lector USB "teclea" el código y cierra con Enter, sin foco en el input.
        'TM1234567890'.split('').forEach(k => t.capturarEscaneoGlobal({ key: k }));
        t.capturarEscaneoGlobal({ key: 'Enter' });
        await tick();

        assert.equal(t.lineasVenta.length, 1, 'el producto escaneado entra al carrito');
        assert.equal(t.lineasVenta[0].itemId, 'PROD-A');
        assert.equal(t.lineasVenta[0].cantidad, 1);

        // Un código inexistente no debe agregar nada al carrito.
        'NOEXISTE1'.split('').forEach(k => t.capturarEscaneoGlobal({ key: k }));
        t.capturarEscaneoGlobal({ key: 'Enter' });
        await tick();
        assert.equal(t.lineasVenta.length, 1);
    });

    await test('escáner: el producto entra aunque el cursor esté en cliente, cantidad o descuento', async () => {
        const { t, document: doc } = boot();
        const a = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 4, precioCompra: 10, precioVenta: 15, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'TM9999999999', foto: '' };
        t.inventario.push(a);
        t.irA('ventas');

        // El cursor quedó en el campo Cliente y el lector escribe el código ahí.
        const cliente = doc.getElementById('carritoCliente');
        cliente.value = '';
        doc.activeElement = cliente;
        'TM9999999999'.split('').forEach(k => t.capturarEscaneoGlobal({ key: k }));
        t.capturarEscaneoGlobal({ key: 'Enter' });
        await tick();
        assert.equal(t.lineasVenta.length, 1, 'el producto escaneado entra al carrito con el foco en Cliente');
        assert.equal(cliente.value, '', 'el código no queda pegado en el campo Cliente');

        // Escrito a mano (lento) y con Enter: no es un escaneo, el campo queda como está.
        cliente.value = '';
        doc.activeElement = cliente;
        'Juan'.split('').forEach(k => { cliente.value += k; t.capturarEscaneoGlobal({ key: k }); });
        t.capturarEscaneoGlobal({ key: 'Enter' });
        await tick();
        assert.equal(t.lineasVenta.length, 1, 'lo escrito a mano no se toma como escaneo');
        assert.equal(cliente.value, 'Juan', 'el nombre del cliente se conserva');
    });

    await test('escáner: un producto sin stock igual entra a la lista de venta', async () => {
        const { t } = boot();
        const a = { id: 'PROD-C', nombre: 'Agotado', cantidadActual: 0, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'TM7777777777', foto: '' };
        t.inventario.push(a);
        t.irA('ventas');

        await t.procesarCodigo('TM7777777777');
        await tick();
        assert.equal(t.lineasVenta.length, 1, 'el producto agotado se agrega al carrito');
        assert.equal(t.lineasVenta[0].itemId, 'PROD-C');
    });

    await test('impresión: la nota del carrito incluye todas las líneas vendidas', async () => {
        const { t, prints } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        const b = { id: 'PROD-B', nombre: 'Aceite', cantidadActual: 2, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' };
        t.inventario.push(a, b);
        t.agregarProductoACarrito(a);
        t.agregarProductoACarrito(b);
        await t.registrarVentaCarrito();
        await t.imprimirNotaVenta(t.ventas[0].id);
        assert.match(prints[0], /Bujía/);
        assert.match(prints[0], /Aceite/);
    });

    await test('impresión: la nota lleva los datos del taller (propietario, dirección, CI y NIT)', async () => {
        const { t, prints } = boot();
        const a = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(a);
        t.agregarProductoACarrito(a);
        await t.registrarVentaCarrito();
        await t.imprimirNotaVenta(t.ventas[0].id);
        assert.match(prints[0], /Fabio Pinto Talamas/);
        assert.match(prints[0], /23 de Diciembre/);
        assert.match(prints[0], /8985629/);
        assert.match(prints[0], /8985629015/);
    });

    await test('proforma: escanear el mismo producto suma cantidad en una sola línea', () => {
        const { t } = boot();
        const p = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(p);
        t.agregarProductoAProforma(p);
        t.agregarProductoAProforma(p);
        assert.equal(t.lineasProforma.length, 1);
        assert.equal(t.lineasProforma[0].cantidad, 2);
    });

    await test('proforma: escanear con lector o cámara agrega el producto a la proforma', async () => {
        const { t, elements } = boot();
        const p = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(p);
        t.irA('proformas');
        await t.procesarCodigoProforma('A1');
        assert.equal(t.lineasProforma.length, 1, 'el código escaneado entra a la proforma');
        assert.equal(t.lineasProforma[0].itemId, 'PROD-A');
        // El estado se muestra en la tarjeta de escaneo de la proforma.
        const estado = elements.get('pfScanEstado');
        assert.match(estado.textContent, /agregado/);
        assert.match(estado.className, /ok/);
        // Un código inexistente avisa y no suma líneas.
        await t.procesarCodigoProforma('NOEXISTE');
        assert.equal(t.lineasProforma.length, 1);
    });

    await test('proforma: lo cargado (borrador) viaja en el estado y se recupera al abrir', async () => {
        const { t, document } = boot();
        const p = { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 5, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'A1', foto: '' };
        t.inventario.push(p);
        t.agregarProductoAProforma(p);
        document.getElementById('pfCliente').value = 'Juan Pérez';
        document.getElementById('pfObs').value = 'Entrega mañana';
        t.guardarBorradorProforma();

        // El borrador vive en el estado que se manda a la base (no en el navegador).
        assert.equal(t.borradorProforma.items.length, 1);
        assert.equal(t.borradorProforma.items[0].nombre, 'Bujía');
        assert.equal(t.borradorProforma.pfCliente, 'Juan Pérez');
        assert.equal(t.borradorProforma.pfObs, 'Entrega mañana');

        // Al abrir de nuevo la app con lo que devuelve la base, la proforma vuelve cargada.
        const desdeBase = JSON.stringify({ inventario: t.inventario, borradorProforma: t.borradorProforma });
        const { t: t2, document: d2 } = boot({ tallerBD: desdeBase });
        assert.equal(t2.lineasProforma.length, 1, 'la línea vuelve a la proforma');
        assert.equal(t2.lineasProforma[0].itemId, 'PROD-A');
        assert.equal(d2.getElementById('pfCliente').value, 'Juan Pérez');
        assert.equal(d2.getElementById('pfObs').value, 'Entrega mañana');

        // Al vaciar la proforma el borrador también se limpia.
        t.limpiarFormularioProforma();
        t.guardarBorradorProforma();
        assert.equal(Object.keys(t.borradorProforma).length, 0, 'el borrador queda vacío');
    });

    await test('base vacía manda: el navegador no revive datos borrados', async () => {
        const dbViejo = {
            version: 2,
            inventario: [{ id: 'P1', nombre: 'Producto viejo', cantidadActual: 1, precioCompra: 1, precioVenta: 2, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'C1', foto: '' }],
            servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {}
        };
        const baseVacia = { version: 7, inventario: [], servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {} };
        const envios = [];
        const fetchStub = async (url, opts) => {
            if (opts && opts.method === 'POST') {
                envios.push(JSON.parse(opts.body));
                return { ok: true, status: 200, json: async () => ({ ok: true, version: 8 }) };
            }
            return { ok: true, status: 200, json: async () => baseVacia };
        };
        // Aunque el navegador tenga datos viejos guardados, al leer la base vacía
        // la pantalla queda vacía y no se reenvía nada.
        const viejo = boot({ tallerBD: JSON.stringify(dbViejo) }, {}, null, fetchStub);
        await tick();
        assert.equal(viejo.t.inventario.length, 0, 'los datos borrados en la base no vuelven');
        assert.equal(envios.length, 0, 'no se reenvía nada a la base');
    });

    await test('conflicto: guardar acá no borra la foto que subió otro admin', async () => {
        const producto = (extra) => ({
            id: 'P1', nombre: 'Bujía NGK', cantidadActual: 2, precioCompra: 5, precioVenta: 9,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '', ...extra
        });
        const fotoRemota = 'https://storage.example/fotos/productos/foto.jpg';
        const base = { version: 5, inventario: [producto()], servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {} };
        const remoto = { version: 6, inventario: [producto({ foto: fotoRemota })], servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {} };
        let versionActual = 5;
        let yaGuardoElOtro = false;
        const envios = [];
        const fetchStub = async (url, opts) => {
            if (opts && opts.method === 'POST') {
                const body = JSON.parse(opts.body);
                envios.push(body);
                // La primera vez, otro admin guardó justo antes (subió la foto).
                if (!yaGuardoElOtro) { yaGuardoElOtro = true; versionActual = 6; }
                if (body.version !== versionActual) return { ok: false, status: 409, json: async () => ({ error: 'conflicto', version: versionActual }) };
                versionActual++;
                return { ok: true, status: 200, json: async () => ({ ok: true, version: versionActual }) };
            }
            return { ok: true, status: 200, json: async () => (versionActual >= 6 ? remoto : base) };
        };

        const app = boot({ tallerBD: JSON.stringify(base) }, {}, null, fetchStub);
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(app.t.inventario[0].foto, '', 'al inicio la foto todavía no está');

        // Este admin agrega stock (su copia tiene la foto vacía).
        app.t.inventario[0].cantidadActual = 7;
        app.t.persistir();
        for (let i = 0; i < 20 && envios.length < 2; i++) await tick();

        assert.equal(envios.length, 2, 'se reenvía después del conflicto');
        const final = envios[1].inventario[0];
        assert.equal(final.foto, fotoRemota, 'la foto que subió el otro admin se conserva');
        assert.equal(final.cantidadActual, 7, 'el cambio de stock hecho acá también queda');
        assert.equal(envios[1].version, 6, 'se guarda sobre la versión nueva de la base');
        assert.equal(app.t.inventario[0].foto, fotoRemota, 'en pantalla ya se ve la foto');
    });

    await test('conflicto: quitar la foto a propósito sí la borra de la base', async () => {
        const producto = (extra) => ({
            id: 'P1', nombre: 'Bujía NGK', cantidadActual: 2, precioCompra: 5, precioVenta: 9,
            unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '', ...extra
        });
        const fotoRemota = 'https://storage.example/fotos/productos/foto.jpg';
        const base = { version: 5, inventario: [producto({ foto: fotoRemota })], servicios: [], ventas: [], gastos: [], trabajos: [], trabajadores: [], historial: [], proformas: [], clientes: [], cfg: {} };
        let versionActual = 5;
        const envios = [];
        const fetchStub = async (url, opts) => {
            if (opts && opts.method === 'POST') {
                const body = JSON.parse(opts.body);
                envios.push(body);
                versionActual++;
                return { ok: true, status: 200, json: async () => ({ ok: true, version: versionActual }) };
            }
            return { ok: true, status: 200, json: async () => base };
        };

        const app = boot({ tallerBD: JSON.stringify(base) }, {}, null, fetchStub);
        for (let i = 0; i < 5; i++) await tick();
        app.t.inventario[0].foto = '';
        app.t.inventario[0].fotoQuitada = true;
        app.t.persistir();
        for (let i = 0; i < 20 && !envios.length; i++) await tick();
        assert.ok(envios.length, 'se envió el estado');
        assert.equal(envios[0].inventario[0].foto, '', 'la foto quedó quitada');
        assert.equal(envios[0].inventario[0].fotoQuitada, true, 'se avisa que el borrado fue a propósito');
    });

    await test('servidor: una foto ya subida no se borra con datos viejos', () => {
        const { protegerFotos } = require('../api/estado.js');
        const previas = new Map([['P1', 'https://storage/fotos/p1.jpg'], ['P2', 'https://storage/fotos/p2.jpg']]);

        // Un dispositivo viejo manda los productos sin foto: se conserva la de la base.
        let filas = protegerFotos([{ id: 'P1', foto: '' }, { id: 'P2', foto: '' }], previas, new Set());
        assert.deepEqual(filas.map(p => p.foto), ['https://storage/fotos/p1.jpg', 'https://storage/fotos/p2.jpg']);

        // Una foto nueva reemplaza a la anterior.
        filas = protegerFotos([{ id: 'P1', foto: 'https://storage/fotos/nueva.jpg' }], previas, new Set());
        assert.equal(filas[0].foto, 'https://storage/fotos/nueva.jpg');

        // Si el usuario quitó la foto a propósito, sí se borra.
        filas = protegerFotos([{ id: 'P1', foto: '' }], previas, new Set(['P1']));
        assert.equal(filas[0].foto, '');

        // Un producto nuevo sin foto queda sin foto.
        filas = protegerFotos([{ id: 'P9', foto: '' }], previas, new Set());
        assert.equal(filas[0].foto, '');
    });

    await test('excel: genera un .xlsx válido con estilos, totales y escape XML', async () => {
        const { t, getExportedBlob } = boot();
        t.inventario.push(
            { id: 'PROD-A', nombre: 'Bujía', cantidadActual: 3, precioCompra: 5, precioVenta: 8, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B1', foto: '' },
            { id: 'PROD-B', nombre: 'Filtro <"Aceite"> & más', cantidadActual: 2, precioCompra: 10, precioVenta: 20, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'Caja', codigo: 'B2', foto: '' }
        );
        t.exportarExcel();
        const blob = getExportedBlob();
        assert.ok(blob, 'debe generar un blob');
        assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const buf = Buffer.from(await blob.arrayBuffer());
        assert.equal(buf.slice(0, 4).toString('latin1'), 'PK\x03\x04');

        const zip = leerZip(buf);
        for (const nombre of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) {
            assert.ok(zip[nombre], 'falta ' + nombre);
        }
        assert.match(zip['xl/workbook.xml'], /<sheet name="Inventario"/);
        assert.match(zip['xl/styles.xml'], /formatCode="&quot;Bs &quot;#,##0.00"/);
        assert.match(zip['xl/styles.xml'], /formatCode="#,##0\.###"/);

        const hoja = zip['xl/worksheets/sheet1.xml'];
        assert.match(hoja, /showGridLines="0"/);
        assert.match(hoja, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
        assert.match(hoja, /<autoFilter ref="A1:K3"\/>/);
        assert.match(hoja, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Nombre<\/t><\/is><\/c>/);
        assert.match(hoja, /<c r="K1" s="1" t="inlineStr"><is><t xml:space="preserve">Ganancia potencial<\/t><\/is><\/c>/);
        // Fila 1: Bujía x3, compra 5, venta 8 → vc 15, vv 24, ganancia 9 (verde, fondo blanco)
        assert.match(hoja, /<c r="A2" s="2" t="inlineStr"><is><t xml:space="preserve">Bujía<\/t><\/is><\/c>/);
        assert.match(hoja, /<c r="B2" s="4"><v>3<\/v><\/c>/);
        assert.match(hoja, /<c r="C2" s="6"><v>5<\/v><\/c>/);
        assert.match(hoja, /<c r="I2" s="6"><v>15<\/v><\/c>/);
        assert.match(hoja, /<c r="J2" s="6"><v>24<\/v><\/c>/);
        assert.match(hoja, /<c r="K2" s="8"><v>9<\/v><\/c>/);
        // Fila 2: banda clara (s 3/5/7), nombre escapado
        assert.match(hoja, /<c r="A3" s="3" t="inlineStr"><is><t xml:space="preserve">Filtro &lt;&quot;Aceite&quot;&gt; &amp; más<\/t><\/is><\/c>/);
        assert.match(hoja, /<c r="B3" s="5"><v>2<\/v><\/c>/);
        assert.match(hoja, /<c r="K3" s="9"><v>20<\/v><\/c>/);
        // TOTAL: cant 5, vc 35, vv 64, ganancia 29
        assert.match(hoja, /<c r="A4" s="12" t="inlineStr"><is><t xml:space="preserve">TOTAL<\/t><\/is><\/c>/);
        assert.match(hoja, /<c r="B4" s="13"><v>5<\/v><\/c>/);
        assert.match(hoja, /<c r="I4" s="14"><v>35<\/v><\/c>/);
        assert.match(hoja, /<c r="J4" s="14"><v>64<\/v><\/c>/);
        assert.match(hoja, /<c r="K4" s="14"><v>29<\/v><\/c>/);
    });

    await test('excel: ganancia negativa usa estilo rojo', async () => {
        const { t, getExportedBlob } = boot();
        t.inventario.push({ id: 'PROD-C', nombre: 'Yerro', cantidadActual: 1, precioCompra: 10, precioVenta: 4, unidad: 'u.', categoria: 'X', ubicacion: 'Y', codigo: 'C1', foto: '' });
        t.exportarExcel();
        const zip = leerZip(Buffer.from(await getExportedBlob().arrayBuffer()));
        assert.match(zip['xl/worksheets/sheet1.xml'], /<c r="K2" s="10"><v>-6<\/v><\/c>/);
    });

    await test('escáner: el recuadro del código se ubica bien sobre la vista de la cámara', () => {
        const { t } = boot();
        // Caja del detector en píxeles del video (1920x1080) pasada a la pantalla (360 px de ancho).
        const caja = t.cajaVideoAPantalla({ x: 192, y: 108, width: 960, height: 540 }, 1920, 1080, 360);
        assert.ok(Math.abs(caja.x - 36) < 0.001, 'x escalado');
        assert.ok(Math.abs(caja.y - 20.25) < 0.001, 'y escalado');
        assert.ok(Math.abs(caja.w - 180) < 0.001, 'ancho escalado');
        assert.ok(Math.abs(caja.h - 101.25) < 0.001, 'alto escalado');
        // Nunca se sale por abajo de la vista.
        const abajo = t.cajaVideoAPantalla({ x: 0, y: 1000, width: 100, height: 500 }, 1920, 1080, 360);
        assert.ok(abajo.y + abajo.h <= 1080 * 360 / 1920 + 0.001, 'recortada a la vista');
        // El cuadro de lectura de html5-qrcode cubre casi toda la vista (leer de lejos).
        const qr = t.opcionesCamaraHtml5().qrbox(400, 300);
        assert.ok(qr.width >= 380 && qr.height >= 270, 'cuadro grande: ' + JSON.stringify(qr));
    });

    await test('escáner: una lectura borrosa de la cámara no se toma como código de producto', async () => {
        const { t } = boot();
        t.inventario.push({ id: 'P2', nombre: 'Filtro', cantidadActual: 5, precioCompra: 2, precioVenta: 4, codigo: '123456', unidad: 'u.' });

        // Códigos de barras reales con dígito verificador correcto: sirven.
        assert.equal(t.digitoControlEanOk('4006381333931'), true);
        assert.equal(t.digitoControlEanOk('96385074'), true);
        assert.equal(t.codigoEscaneableValido('4006381333931'), true);
        // Dígito verificador malo, números cortos y texto basura: se descartan.
        assert.equal(t.codigoEscaneableValido('4006381333932'), false);
        assert.equal(t.codigoEscaneableValido('4821'), false);
        assert.equal(t.codigoEscaneableValido('abc\u0001def'), false);
        // Un código propio del taller que está en el inventario se acepta igual.
        assert.equal(t.codigoEscaneableValido('123456'), true);

        // La cámara debe leer el mismo código dos veces seguidas para darlo por bueno.
        const vistos = [];
        const leer = t.crearDetectorEstable(c => vistos.push(c));
        leer('4006381333931');
        assert.deepEqual(vistos, [], 'una sola lectura no alcanza');
        leer('4006381333931');
        assert.deepEqual(vistos, ['4006381333931'], 'la segunda lectura confirma el código');
        leer('4006381333932');
        leer('4006381333932');
        assert.deepEqual(vistos, ['4006381333931'], 'una lectura falsa nunca confirma');
    });

    await test('inventario y ventas: los productos se muestran en orden alfabético', () => {
        const { t, document } = boot();
        const mk = (nombre, i) => ({ id: 'P' + i, nombre, cantidadActual: 5, precioCompra: 2, precioVenta: 4, unidad: 'u.', categoria: 'Mecánica', ubicacion: 'A1', codigo: 'C' + i, marca: '', foto: '' });
        ['Zapata de freno', 'Aceite 15W40', 'Bujía NGK', 'Filtro de aire'].forEach((n, i) => t.inventario.push(mk(n, i + 1)));
        const orden = ['Aceite 15W40', 'Bujía NGK', 'Filtro de aire', 'Zapata de freno'];

        const comprobar = (html, donde) => {
            let anterior = 0;
            orden.forEach(n => {
                const pos = html.indexOf(n);
                assert.ok(pos > anterior, `${donde}: ${n} debe salir después del anterior`);
                anterior = pos;
            });
        };
        t.renderInventario();
        comprobar(document.getElementById('listaInventario').innerHTML, 'inventario');
        t.renderProductosVenta();
        comprobar(document.getElementById('listaProductosVenta').innerHTML, 'ventas');
    });

    console.log(`\n${passed} prueba(s) de humo pasaron.`);
})().catch(err => {
    console.error(err);
    process.exit(1);
});
