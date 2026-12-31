'use strict';

// GET  /api/estado -> datos completos del taller desde PostgreSQL (Neon).
// POST /api/estado -> reemplaza los datos completos (transacción atómica).

const { sql, enviar, leerCuerpo } = require('./_lib/auth-core');
const { exigirSesion } = require('./_lib/auth-guard');

const TIPOS_HISTORIAL = ['venta', 'stock', 'gasto', 'trabajo', 'proforma', 'sistema'];
const ESTADOS_TRABAJO = ['Pendiente', 'Adelanto', 'Pagado', 'Cancelado'];

const num = v => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
const texto = v => (v === null || v === undefined ? '' : String(v));
const iso = v => {
    if (!v) return new Date().toISOString();
    const d = new Date(v);
    return isNaN(d) ? new Date().toISOString() : d.toISOString();
};
const dia = v => {
    const s = texto(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date().toISOString().slice(0, 10);
};
const jsonArray = s => {
    try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
};
const bool = v => v === true || v === 'true' || v === 1 || v === '1';

// Borrador de la proforma que se está cargando (para no perderlo si se cierra
// la app o se cambia de dispositivo): se guarda en la fila de configuración.
const CAMPOS_BORRADOR = ['pfCliente', 'pfContacto', 'pfObs', 'pfDireccion', 'pfCiudad', 'pfTelefono',
    'pfAtn', 'pfNit', 'pfZona', 'pfEmail', 'pfVendedor', 'pfVendedorCel', 'pfVendedorEmail',
    'pfDescuento', 'pfValidez'];
function normalizarBorrador(v) {
    if (!v || typeof v !== 'object') return null;
    const out = {};
    for (const k of CAMPOS_BORRADOR) {
        if (v[k] !== undefined && v[k] !== null) out[k] = texto(v[k]);
    }
    const items = (Array.isArray(v.items) ? v.items : []).map(it => ({
        itemId: texto(it.itemId),
        nombre: texto(it.nombre) || 'Ítem',
        unidad: texto(it.unidad),
        cantidad: num(it.cantidad),
        precio: Math.max(0, num(it.precio)),
        descuentoMonto: Math.max(0, num(it.descuentoMonto)),
        costoUnit: Math.max(0, num(it.costoUnit)),
        esServicio: bool(it.esServicio),
        codigo: texto(it.codigo),
        marca: texto(it.marca)
    })).filter(it => it.cantidad > 0);
    if (!items.length && !Object.values(out).some(x => x.trim())) return null;
    out.items = items;
    return out;
}

// ------------------------------------------------------------
// Lectura
// ------------------------------------------------------------
async function leerEstado() {
    const q = sql();
    const [cfg, productos, servicios, trabajadores, proformas, items, ventas, trabajos, gastos, historial, clientes] = await Promise.all([
        q`SELECT nombre, propietario, telefono, direccion, ci, nit, tamano_impresion, proforma_n, version, borrador_proforma FROM configuracion_taller WHERE id = 1`,
        q`SELECT id, nombre, cantidad_actual, unidad, precio_compra, precio_venta, categoria, ubicacion, codigo, foto, marca, codigo_interno, descuento, costo_total, importe FROM productos ORDER BY creado_en`,
        q`SELECT id, nombre, precio FROM servicios ORDER BY creado_en`,
        q`SELECT id, nombre FROM trabajadores ORDER BY nombre`,
        q`SELECT id, numero, fecha, validez_dias, cliente, contacto, observaciones, subtotal, desc_lineas, descuento_pct, monto_desc, descuento_total, total, convertida, convertida_en, anulada, anuladas, venta_ids,
                 cliente_id, cliente_direccion, cliente_ciudad, cliente_telefono, cliente_atn, cliente_nit, cliente_zona, cliente_email,
                 vendedor, vendedor_cel, vendedor_email, moneda, usuario FROM proformas ORDER BY fecha DESC`,
        q`SELECT proforma_id, orden, item_id, nombre, unidad, cantidad, precio, descuento_monto, costo_unit, es_servicio, codigo, marca FROM proforma_items ORDER BY proforma_id, orden`,
        q`SELECT id, grupo_id, fecha, tipo, item_id, nombre, unidad, cantidad, precio_unit, descuento, descuento_tipo, descuento_monto, costo_unit, total, costo_total, cliente, proforma_numero FROM ventas ORDER BY fecha DESC`,
        q`SELECT j.id, j.fecha, t.nombre AS empleado, j.descripcion, j.costo, j.estado, j.pct_trabajador, j.venta_id
           FROM trabajos j LEFT JOIN trabajadores t ON t.id = j.trabajador_id ORDER BY j.fecha DESC`,
        q`SELECT id, fecha, concepto, categoria, monto, nota FROM gastos ORDER BY fecha DESC`,
        q`SELECT id, fecha, tipo, detalle, monto FROM historial ORDER BY fecha DESC`,
        q`SELECT id, nombre, direccion, ciudad, telefono, atn, nit, zona, email FROM clientes ORDER BY nombre`
    ]);

    const itemsPorProforma = new Map();
    for (const it of items) {
        const lista = itemsPorProforma.get(it.proforma_id) || [];
        lista.push({
            itemId: it.item_id,
            nombre: it.nombre,
            unidad: it.unidad,
            cantidad: num(it.cantidad),
            precio: num(it.precio),
            descuentoMonto: num(it.descuento_monto),
            costoUnit: num(it.costo_unit),
            esServicio: !!it.es_servicio,
            codigo: it.codigo || '',
            marca: it.marca || ''
        });
        itemsPorProforma.set(it.proforma_id, lista);
    }

    const c = cfg[0] || {};
    return {
        cfg: {
            nombre: c.nombre || 'Taller de Motos',
            propietario: c.propietario || '',
            telefono: c.telefono || '',
            direccion: c.direccion || '',
            ci: c.ci || '',
            nit: c.nit || '',
            tamanoImpresion: c.tamano_impresion === 'carta' ? 'carta' : '80mm',
            proformaN: num(c.proforma_n)
        },
        version: num(c.version),
        borradorProforma: normalizarBorrador(c.borrador_proforma),
        inventario: productos.map(p => ({
            id: p.id,
            nombre: p.nombre,
            cantidadActual: num(p.cantidad_actual),
            unidad: p.unidad,
            precioCompra: num(p.precio_compra),
            precioVenta: num(p.precio_venta),
            categoria: p.categoria,
            ubicacion: p.ubicacion,
            codigo: p.codigo,
            marca: p.marca || '',
            codigoInterno: p.codigo_interno || '',
            descuento: num(p.descuento),
            costoTotal: num(p.costo_total),
            importe: num(p.importe),
            foto: p.foto || ''
        })),
        servicios: servicios.map(s => ({ id: s.id, nombre: s.nombre, precio: num(s.precio) })),
        trabajadores: trabajadores.map(t => ({ id: t.id, nombre: t.nombre })),
        proformas: proformas.map(pf => {
            const total = num(pf.total);
            const item = {
                id: pf.id,
                numero: pf.numero,
                fecha: iso(pf.fecha),
                validez: num(pf.validez_dias) || 7,
                cliente: pf.cliente,
                contacto: pf.contacto,
                obs: pf.observaciones,
                items: itemsPorProforma.get(pf.id) || [],
                subtotal: num(pf.subtotal),
                descLineas: num(pf.desc_lineas),
                descuento: num(pf.monto_desc),
                montoDesc: num(pf.monto_desc),
                descuentoPct: num(pf.descuento_pct),
                descuentoTotal: num(pf.descuento_total),
                total,
                ventaIds: jsonArray(pf.venta_ids),
                clienteId: pf.cliente_id || '',
                clienteDireccion: pf.cliente_direccion || '',
                clienteCiudad: pf.cliente_ciudad || '',
                clienteTelefono: pf.cliente_telefono || '',
                clienteAtn: pf.cliente_atn || '',
                clienteNit: pf.cliente_nit || '',
                clienteZona: pf.cliente_zona || '',
                clienteEmail: pf.cliente_email || '',
                vendedor: pf.vendedor || '',
                vendedorCel: pf.vendedor_cel || '',
                vendedorEmail: pf.vendedor_email || '',
                moneda: pf.moneda || 'BOLIVIANOS',
                usuario: pf.usuario || ''
            };
            if (pf.convertida) item.convertida = true;
            if (pf.convertida_en) item.convertidaEn = iso(pf.convertida_en);
            if (pf.anulada) item.anulada = true;
            if (num(pf.anuladas) > 0) item.anuladas = num(pf.anuladas);
            return item;
        }),
        ventas: ventas.map(v => ({
            id: v.id,
            grupoId: v.grupo_id || null,
            fecha: iso(v.fecha),
            tipo: v.tipo,
            itemId: v.item_id,
            nombre: v.nombre,
            unidad: v.unidad,
            cantidad: num(v.cantidad),
            precioUnit: num(v.precio_unit),
            descuento: num(v.descuento),
            descuentoTipo: v.descuento_tipo,
            descuentoMonto: num(v.descuento_monto),
            costoUnit: num(v.costo_unit),
            total: num(v.total),
            costoTotal: num(v.costo_total),
            cliente: v.cliente,
            proforma: v.proforma_numero || undefined
        })),
        trabajos: trabajos.map(j => ({
            id: j.id,
            fecha: iso(j.fecha),
            empleado: j.empleado || '',
            descripcion: j.descripcion,
            costo: num(j.costo),
            estado: j.estado,
            pctTrabajador: num(j.pct_trabajador),
            ventaId: j.venta_id || undefined
        })),
        gastos: gastos.map(g => ({
            id: g.id,
            fecha: String(g.fecha instanceof Date ? g.fecha.toISOString().slice(0, 10) : g.fecha).slice(0, 10),
            concepto: g.concepto,
            categoria: g.categoria,
            monto: num(g.monto),
            nota: g.nota
        })),
        historial: historial.map(h => ({
            id: h.id,
            fecha: iso(h.fecha),
            tipo: h.tipo,
            detalle: h.detalle,
            monto: h.monto === null || h.monto === undefined ? null : num(h.monto)
        })),

        clientes: clientes.map(c => ({
            id: c.id,
            nombre: c.nombre,
            direccion: c.direccion || '',
            ciudad: c.ciudad || '',
            telefono: c.telefono || '',
            atn: c.atn || '',
            nit: c.nit || '',
            zona: c.zona || '',
            email: c.email || ''
        }))
    };
}

// ------------------------------------------------------------
// Escritura: reemplaza todo el estado en una transacción
// ------------------------------------------------------------
function preparar(datos) {
    const inventario = Array.isArray(datos.inventario) ? datos.inventario : [];
    const servicios = Array.isArray(datos.servicios) ? datos.servicios : [];
    const ventas = Array.isArray(datos.ventas) ? datos.ventas : [];
    const gastos = Array.isArray(datos.gastos) ? datos.gastos : [];
    const trabajos = Array.isArray(datos.trabajos) ? datos.trabajos : [];
    let trabajadores = (Array.isArray(datos.trabajadores) ? datos.trabajadores : [])
        .map(t => ({ id: texto(t.id), nombre: texto(t.nombre).trim() }))
        .filter(t => t.nombre);
    const historial = Array.isArray(datos.historial) ? datos.historial : [];
    const proformas = Array.isArray(datos.proformas) ? datos.proformas : [];
    const cfg = datos.cfg && typeof datos.cfg === 'object' ? datos.cfg : {};
    // Si un dispositivo con la versión vieja guarda sin borrador, no se borra el que hay.
    const tocaBorrador = datos.borradorProforma !== undefined;
    const borrador = normalizarBorrador(datos.borradorProforma);

    // Productos: el código es único y no nulo en la base.
    const codigos = new Set();
    const productos = inventario.map(p => {
        let cod = texto(p.codigo).trim();
        if (!cod) cod = 'SIN-' + texto(p.id).slice(-8);
        let candidato = cod, n = 2;
        while (codigos.has(candidato.toLowerCase())) candidato = cod + '-' + (n++);
        codigos.add(candidato.toLowerCase());
        return {
            id: texto(p.id),
            nombre: texto(p.nombre) || 'Producto',
            cantidad_actual: num(p.cantidadActual),
            unidad: texto(p.unidad) || 'u.',
            precio_compra: num(p.precioCompra),
            precio_venta: num(p.precioVenta),
            categoria: texto(p.categoria) || 'Mecánica',
            ubicacion: texto(p.ubicacion) || 'Sin asignar',
            codigo: candidato,
            marca: texto(p.marca),
            codigo_interno: texto(p.codigoInterno || p.codigo_interno),
            descuento: Math.max(0, num(p.descuento)),
            costo_total: Math.max(0, num(p.costoTotal)),
            importe: Math.max(0, num(p.importe)),
            foto: texto(p.foto)
        };
    });

    // Registro de clientes: el nombre es único.
    const clientes = (Array.isArray(datos.clientes) ? datos.clientes : [])
        .map(c => ({
            id: texto(c.id),
            nombre: texto(c.nombre).trim(),
            direccion: texto(c.direccion),
            ciudad: texto(c.ciudad),
            telefono: texto(c.telefono),
            atn: texto(c.atn),
            nit: texto(c.nit),
            zona: texto(c.zona),
            email: texto(c.email)
        }))
        .filter(c => c.nombre);
    // Se quitan repetidos por nombre (gana el primero) y los ids vacíos.
    const nombresCli = new Set();
    const clienteRows = [];
    for (const c of clientes) {
        const clave = c.nombre.toLowerCase();
        if (nombresCli.has(clave)) continue;
        nombresCli.add(clave);
        if (!c.id) c.id = 'CLI-' + Math.random().toString(36).slice(2, 10);
        clienteRows.push(c);
    }

    // Trabajadores: nombre único; también se agregan los que aparecen en trabajos.
    const nombres = new Set();
    trabajadores.forEach(t => {
        let nombre = t.nombre, i = 2;
        while (nombres.has(nombre.toLowerCase())) nombre = t.nombre + ' ' + (i++);
        t.nombre = nombre;
        nombres.add(nombre.toLowerCase());
    });
    const porNombre = new Map(trabajadores.map(t => [t.nombre.toLowerCase(), t.id]));
    const idPorEmpleado = nombre => {
        const clave = texto(nombre).trim().toLowerCase();
        if (!clave) return trabajadores.length ? trabajadores[0].id : null;
        if (porNombre.has(clave)) return porNombre.get(clave);
        const id = 'EMP-' + Math.random().toString(36).slice(2, 10);
        trabajadores.push({ id, nombre: texto(nombre).trim() });
        porNombre.set(clave, id);
        return id;
    };

    const numerosProforma = new Set(proformas.map(pf => texto(pf.numero)));

    const pfRows = proformas.map(pf => ({
        id: texto(pf.id),
        numero: texto(pf.numero),
        fecha: iso(pf.fecha),
        validez_dias: Math.max(1, Math.round(num(pf.validez)) || 7),
        cliente: texto(pf.cliente) || 'Sin cliente',
        contacto: texto(pf.contacto),
        observaciones: texto(pf.obs),
        subtotal: num(pf.subtotal),
        desc_lineas: Math.max(0, num(pf.descLineas)),
        descuento_pct: Math.min(100, Math.max(0, num(pf.descuentoPct))),
        monto_desc: Math.max(0, num(pf.montoDesc != null ? pf.montoDesc : pf.descuento)),
        descuento_total: Math.max(0, num(pf.descuentoTotal)),
        total: num(pf.total),
        convertida: bool(pf.convertida),
        convertida_en: pf.convertidaEn ? iso(pf.convertidaEn) : null,
        anulada: bool(pf.anulada),
        anuladas: Math.max(0, Math.round(num(pf.anuladas))),
        venta_ids: JSON.stringify(Array.isArray(pf.ventaIds) ? pf.ventaIds : []),
        cliente_id: texto(pf.clienteId),
        cliente_direccion: texto(pf.clienteDireccion),
        cliente_ciudad: texto(pf.clienteCiudad),
        cliente_telefono: texto(pf.clienteTelefono),
        cliente_atn: texto(pf.clienteAtn),
        cliente_nit: texto(pf.clienteNit),
        cliente_zona: texto(pf.clienteZona),
        cliente_email: texto(pf.clienteEmail),
        vendedor: texto(pf.vendedor),
        vendedor_cel: texto(pf.vendedorCel),
        vendedor_email: texto(pf.vendedorEmail),
        moneda: texto(pf.moneda) || 'BOLIVIANOS',
        usuario: texto(pf.usuario)
    }));

    const itemRows = [];
    proformas.forEach(pf => {
        (Array.isArray(pf.items) ? pf.items : []).forEach((it, i) => {
            if (num(it.cantidad) <= 0) return;
            itemRows.push({
                proforma_id: texto(pf.id),
                orden: i + 1,
                item_id: texto(it.itemId),
                nombre: texto(it.nombre) || 'Ítem',
                unidad: texto(it.unidad),
                cantidad: num(it.cantidad),
                precio: Math.max(0, num(it.precio)),
                descuento_monto: Math.max(0, num(it.descuentoMonto)),
                costo_unit: Math.max(0, num(it.costoUnit)),
                es_servicio: bool(it.esServicio),
                codigo: texto(it.codigo),
                marca: texto(it.marca)
            });
        });
    });

    const ventaRows = ventas
        .filter(v => num(v.cantidad) > 0)
        .map(v => ({
            id: texto(v.id),
            grupo_id: v.grupoId ? texto(v.grupoId) : null,
            fecha: iso(v.fecha),
            tipo: v.tipo === 'servicio' ? 'servicio' : 'producto',
            item_id: v.itemId ? texto(v.itemId) : null,
            nombre: texto(v.nombre) || 'Venta',
            unidad: texto(v.unidad),
            cantidad: num(v.cantidad),
            precio_unit: Math.max(0, num(v.precioUnit)),
            descuento: Math.max(0, num(v.descuento)),
            descuento_tipo: v.descuentoTipo === 'porcentaje' ? 'porcentaje' : 'monto',
            descuento_monto: Math.max(0, num(v.descuentoMonto)),
            costo_unit: Math.max(0, num(v.costoUnit)),
            total: num(v.total),
            costo_total: Math.max(0, num(v.costoTotal)),
            cliente: texto(v.cliente),
            proforma_numero: v.proforma && numerosProforma.has(v.proforma) ? texto(v.proforma) : null
        }));

    const trabajoRows = trabajos.map(j => ({
        id: texto(j.id),
        fecha: iso(j.fecha),
        trabajador_id: idPorEmpleado(j.empleado),
        descripcion: texto(j.descripcion) || 'Trabajo',
        costo: Math.max(0, num(j.costo)),
        estado: ESTADOS_TRABAJO.includes(j.estado) ? j.estado : 'Pendiente',
        pct_trabajador: Math.min(100, Math.max(0, num(j.pctTrabajador))),
        venta_id: j.ventaId ? texto(j.ventaId) : null
    })).filter(j => j.trabajador_id);

    const gastoRows = gastos
        .filter(g => num(g.monto) > 0)
        .map(g => ({
            id: texto(g.id),
            fecha: dia(g.fecha),
            concepto: texto(g.concepto) || 'Gasto',
            categoria: texto(g.categoria),
            monto: num(g.monto),
            nota: texto(g.nota)
        }));

    const historialRows = historial.map(h => ({
        id: texto(h.id),
        fecha: iso(h.fecha),
        tipo: TIPOS_HISTORIAL.includes(h.tipo) ? h.tipo : 'sistema',
        detalle: texto(h.detalle),
        monto: h.monto === null || h.monto === undefined ? null : num(h.monto)
    }));

    return {
        productos, servicios, trabajadores, pfRows, itemRows, ventaRows, trabajoRows, gastoRows, historialRows, clienteRows,
        tocaBorrador, borrador,
        cfg: {
            nombre: texto(cfg.nombre).trim() || 'Taller de Motos',
            propietario: texto(cfg.propietario).trim(),
            telefono: texto(cfg.telefono).trim(),
            direccion: texto(cfg.direccion).trim(),
            ci: texto(cfg.ci).trim(),
            nit: texto(cfg.nit).trim(),
            tamano: cfg.tamanoImpresion === 'carta' ? 'carta' : '80mm',
            proforma_n: Math.max(0, Math.round(num(cfg.proformaN)))
        }
    };
}

// Si el producto llega sin foto pero en la base tiene una, se conserva la de
// la base (un dispositivo desactualizado no debe borrar una foto recién subida).
// Solo se quita cuando el cliente marca el producto con fotoQuitada.
function protegerFotos(productos, fotosPrevias, quitadas) {
    for (const p of productos) {
        const previa = fotosPrevias.get(p.id);
        if (!p.foto && previa && !quitadas.has(p.id)) p.foto = previa;
    }
    return productos;
}

class ConflictoVersion extends Error {
    constructor(version) { super('conflicto'); this.version = version; }
}

async function guardarEstado(datos) {
    const d = preparar(datos || {});
    const q = sql();
    const J = v => JSON.stringify(v);

    // Control de concurrencia: si otro dispositivo guardó antes, no se pisa.
    const actual = (await q`SELECT version FROM configuracion_taller WHERE id = 1`)[0];
    const versionActual = num(actual && actual.version);
    if (datos && datos.version !== undefined && datos.version !== null) {
        if (num(datos.version) !== versionActual) throw new ConflictoVersion(versionActual);
    }

    // Red de seguridad para las fotos: si un dispositivo con datos viejos guarda
    // el inventario sin la foto de un producto que sí la tiene en la base, se
    // conserva la de la base. Solo se borra si el cliente avisa fotoQuitada.
    const fotosPrevias = new Map((await q`SELECT id, foto FROM productos`).map(r => [r.id, r.foto || '']));
    const fotoQuitada = new Set((Array.isArray(datos.inventario) ? datos.inventario : [])
        .filter(p => p && p.fotoQuitada)
        .map(p => texto(p.id)));
    protegerFotos(d.productos, fotosPrevias, fotoQuitada);

    const resultados = await q.transaction(tx => [
        tx`DELETE FROM proforma_items`,
        tx`DELETE FROM trabajos`,
        tx`DELETE FROM ventas`,
        tx`DELETE FROM proformas`,
        tx`DELETE FROM productos`,
        tx`DELETE FROM clientes`,
        tx`DELETE FROM servicios`,
        tx`DELETE FROM trabajadores`,
        tx`DELETE FROM gastos`,
        tx`DELETE FROM historial`,

        tx`INSERT INTO productos (id, nombre, cantidad_actual, unidad, precio_compra, precio_venta, categoria, ubicacion, codigo, foto, marca, codigo_interno, descuento, costo_total, importe)
           SELECT id, nombre, cantidad_actual, unidad, precio_compra, precio_venta, categoria, ubicacion, codigo, foto, marca, codigo_interno, descuento, costo_total, importe
           FROM jsonb_to_recordset(${J(d.productos)}::jsonb) AS x(id text, nombre text, cantidad_actual numeric, unidad text,
             precio_compra numeric, precio_venta numeric, categoria text, ubicacion text, codigo text, foto text, marca text, codigo_interno text,
             descuento numeric, costo_total numeric, importe numeric)`,

        tx`INSERT INTO clientes (id, nombre, direccion, ciudad, telefono, atn, nit, zona, email)
           SELECT id, nombre, direccion, ciudad, telefono, atn, nit, zona, email
           FROM jsonb_to_recordset(${J(d.clienteRows)}::jsonb) AS x(id text, nombre text, direccion text, ciudad text,
             telefono text, atn text, nit text, zona text, email text)`,

        tx`INSERT INTO servicios (id, nombre, precio)
           SELECT id, nombre, precio FROM jsonb_to_recordset(${J(d.servicios)}::jsonb) AS x(id text, nombre text, precio numeric)`,

        tx`INSERT INTO trabajadores (id, nombre)
           SELECT id, nombre FROM jsonb_to_recordset(${J(d.trabajadores)}::jsonb) AS x(id text, nombre text)`,

        tx`INSERT INTO proformas (id, numero, fecha, validez_dias, cliente, contacto, observaciones, subtotal, desc_lineas,
               descuento_pct, monto_desc, descuento_total, total, convertida, convertida_en, anulada, anuladas, venta_ids,
               cliente_id, cliente_direccion, cliente_ciudad, cliente_telefono, cliente_atn, cliente_nit, cliente_zona, cliente_email,
               vendedor, vendedor_cel, vendedor_email, moneda, usuario)
           SELECT id, numero, fecha, validez_dias, cliente, contacto, observaciones, subtotal, desc_lineas,
               descuento_pct, monto_desc, descuento_total, total, convertida, convertida_en, anulada, anuladas, venta_ids,
               cliente_id, cliente_direccion, cliente_ciudad, cliente_telefono, cliente_atn, cliente_nit, cliente_zona, cliente_email,
               vendedor, vendedor_cel, vendedor_email, moneda, usuario
           FROM jsonb_to_recordset(${J(d.pfRows)}::jsonb) AS x(id text, numero text, fecha timestamptz, validez_dias integer,
             cliente text, contacto text, observaciones text, subtotal numeric, desc_lineas numeric, descuento_pct numeric,
             monto_desc numeric, descuento_total numeric, total numeric, convertida boolean, convertida_en timestamptz,
             anulada boolean, anuladas integer, venta_ids text,
             cliente_id text, cliente_direccion text, cliente_ciudad text, cliente_telefono text, cliente_atn text,
             cliente_nit text, cliente_zona text, cliente_email text, vendedor text, vendedor_cel text, vendedor_email text,
             moneda text, usuario text)`,

        tx`INSERT INTO proforma_items (proforma_id, orden, item_id, nombre, unidad, cantidad, precio, descuento_monto, costo_unit, es_servicio, codigo, marca)
           SELECT proforma_id, orden, item_id, nombre, unidad, cantidad, precio, descuento_monto, costo_unit, es_servicio, codigo, marca
           FROM jsonb_to_recordset(${J(d.itemRows)}::jsonb) AS x(proforma_id text, orden integer, item_id text, nombre text,
             unidad text, cantidad numeric, precio numeric, descuento_monto numeric, costo_unit numeric, es_servicio boolean,
             codigo text, marca text)`,

        tx`INSERT INTO ventas (id, grupo_id, fecha, tipo, item_id, nombre, unidad, cantidad, precio_unit, descuento,
               descuento_tipo, descuento_monto, costo_unit, total, costo_total, cliente, proforma_numero)
           SELECT id, grupo_id, fecha, tipo, item_id, nombre, unidad, cantidad, precio_unit, descuento,
               descuento_tipo, descuento_monto, costo_unit, total, costo_total, cliente, proforma_numero
           FROM jsonb_to_recordset(${J(d.ventaRows)}::jsonb) AS x(id text, grupo_id text, fecha timestamptz, tipo text,
             item_id text, nombre text, unidad text, cantidad numeric, precio_unit numeric, descuento numeric,
             descuento_tipo text, descuento_monto numeric, costo_unit numeric, total numeric, costo_total numeric,
             cliente text, proforma_numero text)`,

        tx`INSERT INTO trabajos (id, fecha, trabajador_id, descripcion, costo, estado, pct_trabajador, venta_id)
           SELECT id, fecha, trabajador_id, descripcion, costo, estado, pct_trabajador, venta_id
           FROM jsonb_to_recordset(${J(d.trabajoRows)}::jsonb) AS x(id text, fecha timestamptz, trabajador_id text,
             descripcion text, costo numeric, estado text, pct_trabajador numeric, venta_id text)`,

        tx`INSERT INTO gastos (id, fecha, concepto, categoria, monto, nota)
           SELECT id, fecha, concepto, categoria, monto, nota
           FROM jsonb_to_recordset(${J(d.gastoRows)}::jsonb) AS x(id text, fecha date, concepto text, categoria text,
             monto numeric, nota text)`,

        tx`INSERT INTO historial (id, fecha, tipo, detalle, monto)
           SELECT id, fecha, tipo, detalle, monto
           FROM jsonb_to_recordset(${J(d.historialRows)}::jsonb) AS x(id text, fecha timestamptz, tipo text, detalle text, monto numeric)`,

        tx`UPDATE configuracion_taller
           SET nombre = ${d.cfg.nombre}, telefono = ${d.cfg.telefono},
               direccion = ${d.cfg.direccion}, nit = ${d.cfg.nit},
               -- Si un dispositivo con la versión vieja guarda sin estos campos, no se borran.
               propietario = COALESCE(NULLIF(${d.cfg.propietario}, ''), propietario),
               ci = COALESCE(NULLIF(${d.cfg.ci}, ''), ci),
               tamano_impresion = ${d.cfg.tamano}, proforma_n = ${d.cfg.proforma_n},
               borrador_proforma = CASE WHEN ${d.tocaBorrador} THEN ${d.borrador ? J(d.borrador) : null}::jsonb ELSE borrador_proforma END,
               version = version + 1,
               actualizado_en = now()
           WHERE id = 1 RETURNING version`
    ]);
    return versionActual + 1;
}

module.exports = async function handler(req, res) {
    // Solo usuarios con sesión activa de Neon Auth pueden leer o guardar los datos.
    const usuario = await exigirSesion(req, res);
    if (!usuario) return;
    if (req.method === 'GET') {
        try {
            // ?meta=1 devuelve solo la versión (consulta liviana para ver si otro usuario guardó).
            if (/[?&]meta=1/.test(String(req.url || ''))) {
                const q = sql();
                const filas = await q`SELECT version FROM configuracion_taller WHERE id = 1`;
                return enviar(res, 200, { version: num(filas[0] && filas[0].version) });
            }
            return enviar(res, 200, await leerEstado());
        } catch (e) {
            return enviar(res, 500, { error: 'No se pudo leer la base de datos.' });
        }
    }
    if (req.method === 'POST') {
        try {
            const cuerpo = await leerCuerpo(req);
            const version = await guardarEstado(cuerpo);
            return enviar(res, 200, { ok: true, version });
        } catch (e) {
            if (e instanceof ConflictoVersion) {
                return enviar(res, 409, { error: 'Los datos cambiaron en otro dispositivo.', version: e.version });
            }
            return enviar(res, 500, { error: String((e && e.message) || e) });
        }
    }
    return enviar(res, 405, { error: 'Método no permitido' });
};

// Se expone para las pruebas (no se usa desde Vercel).
module.exports.protegerFotos = protegerFotos;
