-- ============================================================
-- Taller de Motos - Esquema de base de datos
-- Motor: PostgreSQL 14+ (compatible con Neon)
--
-- Equivale al estado que hoy se guarda en localStorage:
--   inventario, servicios, ventas, gastos, trabajos,
--   trabajadores, historial, proformas y cfg.
-- Los IDs se mantienen como TEXT (PROD-..., V-..., PF-...)
-- para poder migrar el respaldo JSON sin perder referencias.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- Configuración del taller (una sola fila)
-- ------------------------------------------------------------
CREATE TABLE configuracion_taller (
    id                SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    nombre            TEXT NOT NULL DEFAULT 'Taller de Motos',
    propietario       TEXT NOT NULL DEFAULT '',
    telefono          TEXT NOT NULL DEFAULT '',
    direccion         TEXT NOT NULL DEFAULT '',
    ci                TEXT NOT NULL DEFAULT '',
    nit               TEXT NOT NULL DEFAULT '',
    tamano_impresion  TEXT NOT NULL DEFAULT '80mm' CHECK (tamano_impresion IN ('80mm', 'carta')),
    -- Proforma que se está cargando (productos y datos) para no perderla al cerrar la app.
    borrador_proforma  JSONB,
    actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO configuracion_taller (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------
-- Productos del inventario
-- ------------------------------------------------------------
CREATE TABLE productos (
    id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    nombre           TEXT NOT NULL,
    cantidad_actual  NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (cantidad_actual >= 0),
    unidad           TEXT NOT NULL DEFAULT 'u.',
    precio_compra    NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio_compra >= 0),
    precio_venta     NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio_venta >= 0),
    categoria        TEXT NOT NULL DEFAULT 'Mecánica',
    ubicacion        TEXT NOT NULL DEFAULT 'Sin asignar',
    codigo           TEXT NOT NULL UNIQUE,
    foto             TEXT NOT NULL DEFAULT '',
    marca            TEXT NOT NULL DEFAULT '',
    codigo_interno   TEXT NOT NULL DEFAULT '',
    -- Descuento por defecto del producto (Bs), costo total e importe de venta.
    descuento        NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_total      NUMERIC(14, 2) NOT NULL DEFAULT 0,
    importe          NUMERIC(14, 2) NOT NULL DEFAULT 0,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_productos_nombre    ON productos (nombre);
CREATE INDEX idx_productos_categoria ON productos (categoria);
CREATE INDEX idx_productos_ubicacion ON productos (ubicacion);

-- ------------------------------------------------------------
-- Servicios / mano de obra (IDs SERV-...)
-- ------------------------------------------------------------
CREATE TABLE servicios (
    id          TEXT PRIMARY KEY DEFAULT ('SERV-' || gen_random_uuid()::text),
    nombre      TEXT NOT NULL,
    precio      NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio >= 0),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- Empleados del taller
-- ------------------------------------------------------------
CREATE TABLE trabajadores (
    id          TEXT PRIMARY KEY DEFAULT ('EMP-' || gen_random_uuid()::text),
    nombre      TEXT NOT NULL UNIQUE
);

-- ------------------------------------------------------------
-- Usuarios del sistema (registro del login)
-- ------------------------------------------------------------
CREATE TABLE usuarios (
    id              BIGSERIAL PRIMARY KEY,
    usuario         TEXT NOT NULL CHECK (usuario ~ '^[a-zA-Z0-9._-]{3,30}$'),
    sal             TEXT NOT NULL,
    hash            TEXT NOT NULL,
    iteraciones     INTEGER NOT NULL DEFAULT 150000 CHECK (iteraciones > 0),
    algo            TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
    rol             TEXT NOT NULL DEFAULT 'admin' CHECK (rol IN ('admin', 'empleado')),
    activo          BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_usuarios_usuario ON usuarios (lower(usuario));

-- ------------------------------------------------------------
-- Proformas emitidas y sus líneas
-- ------------------------------------------------------------
CREATE TABLE proformas (
    id               TEXT PRIMARY KEY DEFAULT ('PF-' || gen_random_uuid()::text),
    numero           TEXT NOT NULL UNIQUE,                 -- PF-0001
    fecha            TIMESTAMPTZ NOT NULL DEFAULT now(),
    validez_dias     INTEGER NOT NULL DEFAULT 7 CHECK (validez_dias >= 1),
    cliente          TEXT NOT NULL,
    contacto         TEXT NOT NULL DEFAULT '',
    observaciones    TEXT NOT NULL DEFAULT '',
    subtotal         NUMERIC(12, 2) NOT NULL DEFAULT 0,
    desc_lineas      NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (desc_lineas >= 0),
    descuento_pct    NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (descuento_pct BETWEEN 0 AND 100),
    monto_desc       NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monto_desc >= 0),
    descuento_total  NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (descuento_total >= 0),
    total            NUMERIC(12, 2) NOT NULL DEFAULT 0,
    convertida       BOOLEAN NOT NULL DEFAULT FALSE,
    convertida_en    TIMESTAMPTZ,
    anulada          BOOLEAN NOT NULL DEFAULT FALSE,
    anuladas         INTEGER NOT NULL DEFAULT 0 CHECK (anuladas >= 0)
);

CREATE INDEX idx_proformas_fecha   ON proformas (fecha DESC);
CREATE INDEX idx_proformas_cliente ON proformas (cliente);

CREATE TABLE proforma_items (
    id               BIGSERIAL PRIMARY KEY,
    proforma_id      TEXT NOT NULL REFERENCES proformas (id) ON DELETE CASCADE,
    orden            INTEGER NOT NULL DEFAULT 1,
    item_id          TEXT NOT NULL,                        -- PRODUCTO/SERVICIO al momento de emitir
    nombre           TEXT NOT NULL,
    unidad           TEXT NOT NULL DEFAULT '',
    cantidad         NUMERIC(12, 3) NOT NULL CHECK (cantidad > 0),
    precio           NUMERIC(12, 2) NOT NULL CHECK (precio >= 0),
    descuento_monto  NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (descuento_monto >= 0),
    costo_unit       NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_unit >= 0),
    es_servicio      BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (proforma_id, orden)
);

CREATE INDEX idx_proforma_items_proforma ON proforma_items (proforma_id);

-- ------------------------------------------------------------
-- Ventas (una fila por línea; las ventas de un mismo carrito
-- comparten grupo_id y las convertidas desde proforma apuntan
-- a proforma_numero)
-- ------------------------------------------------------------
CREATE TABLE ventas (
    id               TEXT PRIMARY KEY DEFAULT ('V-' || gen_random_uuid()::text),
    grupo_id         TEXT,
    fecha            TIMESTAMPTZ NOT NULL DEFAULT now(),
    tipo             TEXT NOT NULL CHECK (tipo IN ('producto', 'servicio')),
    item_id          TEXT,                                 -- puede ser PRODUCTO o SERVICIO
    nombre           TEXT NOT NULL,
    unidad           TEXT NOT NULL DEFAULT '',
    cantidad         NUMERIC(12, 3) NOT NULL CHECK (cantidad > 0),
    precio_unit      NUMERIC(12, 2) NOT NULL CHECK (precio_unit >= 0),
    descuento        NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    descuento_tipo   TEXT NOT NULL DEFAULT 'monto' CHECK (descuento_tipo IN ('monto', 'porcentaje')),
    descuento_monto  NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (descuento_monto >= 0),
    costo_unit       NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_unit >= 0),
    total            NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_total      NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_total >= 0),
    cliente          TEXT NOT NULL DEFAULT '',
    proforma_numero  TEXT REFERENCES proformas (numero) ON DELETE SET NULL
);

CREATE INDEX idx_ventas_fecha           ON ventas (fecha DESC);
CREATE INDEX idx_ventas_tipo            ON ventas (tipo);
CREATE INDEX idx_ventas_grupo           ON ventas (grupo_id);
CREATE INDEX idx_ventas_item            ON ventas (item_id);
CREATE INDEX idx_ventas_proforma_numero ON ventas (proforma_numero);

-- ------------------------------------------------------------
-- Trabajos de empleados
-- ------------------------------------------------------------
CREATE TABLE trabajos (
    id               TEXT PRIMARY KEY DEFAULT ('JOB-' || gen_random_uuid()::text),
    fecha            TIMESTAMPTZ NOT NULL DEFAULT now(),
    trabajador_id    TEXT NOT NULL REFERENCES trabajadores (id) ON DELETE CASCADE,
    descripcion      TEXT NOT NULL,
    costo            NUMERIC(12, 2) NOT NULL CHECK (costo >= 0),
    estado           TEXT NOT NULL DEFAULT 'Pendiente' CHECK (estado IN ('Pendiente', 'Adelanto', 'Pagado', 'Cancelado')),
    pct_trabajador   NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (pct_trabajador BETWEEN 0 AND 100),
    venta_id         TEXT REFERENCES ventas (id) ON DELETE SET NULL
);

CREATE INDEX idx_trabajos_fecha       ON trabajos (fecha DESC);
CREATE INDEX idx_trabajos_trabajador  ON trabajos (trabajador_id);
CREATE INDEX idx_trabajos_estado      ON trabajos (estado);

-- ------------------------------------------------------------
-- Gastos del taller
-- ------------------------------------------------------------
CREATE TABLE gastos (
    id          TEXT PRIMARY KEY DEFAULT ('G-' || gen_random_uuid()::text),
    fecha       DATE NOT NULL DEFAULT CURRENT_DATE,
    concepto    TEXT NOT NULL,
    categoria   TEXT NOT NULL DEFAULT '',
    monto       NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
    nota        TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_gastos_fecha ON gastos (fecha DESC);

-- ------------------------------------------------------------
-- Historial de movimientos (la app conserva los últimos 2000)
-- ------------------------------------------------------------
CREATE TABLE historial (
    id       TEXT PRIMARY KEY DEFAULT ('H-' || gen_random_uuid()::text),
    fecha    TIMESTAMPTZ NOT NULL DEFAULT now(),
    tipo     TEXT NOT NULL CHECK (tipo IN ('venta', 'stock', 'gasto', 'trabajo', 'proforma', 'sistema')),
    detalle  TEXT NOT NULL,
    monto    NUMERIC(12, 2)
);

CREATE INDEX idx_historial_fecha ON historial (fecha DESC);
CREATE INDEX idx_historial_tipo  ON historial (tipo);

-- ------------------------------------------------------------
-- Mantener actualizado_en en productos
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_actualizado_en()
RETURNS TRIGGER AS $$
BEGIN
    NEW.actualizado_en = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_productos_actualizado
BEFORE UPDATE ON productos
FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();

CREATE TRIGGER trg_usuarios_actualizado
BEFORE UPDATE ON usuarios
FOR EACH ROW EXECUTE FUNCTION set_actualizado_en();


-- ------------------------------------------------------------
-- Campos nuevos: diseño de proforma y registro de productos
-- (solo agregan; no borran ni pisan datos existentes)
-- ------------------------------------------------------------
ALTER TABLE productos ADD COLUMN IF NOT EXISTS marca TEXT NOT NULL DEFAULT '';
ALTER TABLE productos ADD COLUMN IF NOT EXISTS codigo_interno TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_productos_codigo_interno ON productos (lower(codigo_interno)) WHERE codigo_interno <> '';

ALTER TABLE proforma_items ADD COLUMN IF NOT EXISTS codigo TEXT NOT NULL DEFAULT '';
ALTER TABLE proforma_items ADD COLUMN IF NOT EXISTS marca TEXT NOT NULL DEFAULT '';

ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_id TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_direccion TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_ciudad TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_telefono TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_atn TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_nit TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_zona TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS cliente_email TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS vendedor TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS vendedor_cel TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS vendedor_email TEXT NOT NULL DEFAULT '';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS moneda TEXT NOT NULL DEFAULT 'BOLIVIANOS';
ALTER TABLE proformas ADD COLUMN IF NOT EXISTS usuario TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS clientes (
    id              TEXT PRIMARY KEY DEFAULT ('CLI-' || gen_random_uuid()::text),
    nombre          TEXT NOT NULL,
    direccion       TEXT NOT NULL DEFAULT '',
    ciudad          TEXT NOT NULL DEFAULT '',
    telefono        TEXT NOT NULL DEFAULT '',
    atn             TEXT NOT NULL DEFAULT '',
    nit             TEXT NOT NULL DEFAULT '',
    zona            TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clientes_nombre ON clientes (lower(nombre));

COMMIT;
