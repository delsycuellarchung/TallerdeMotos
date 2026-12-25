# Taller de Motos · Sistema de gestión

Aplicación web para un taller de motos: inventario, ventas, proformas, trabajos de empleados, gastos e historial.
Está hecha con HTML, CSS y JavaScript sin framework (sitio estático), con funciones serverless en `api/` para
hablar con **Neon** (Postgres + Auth + Object Storage) y se publica en **Vercel**.

## Qué hace

- **Inventario**: productos con código de barras, foto, stock, precios, categorías y ubicación; etiquetas imprimibles.
- **Ventas**: carrito con escáner (QR/código de barras), venta rápida, notas de venta, anulación y devolución de stock.
- **Proformas**: ítems, descuentos por línea y total, convertirlas en venta, anularlas, **vista previa** y
  **impresión en ticket de 80 mm o hoja carta** (se elige al imprimir).
- **Trabajos**: empleados, trabajos con costo, estado (Pendiente/Pagado/Cancelado) y % para el trabajador.
- **Gastos, panel general e historial** de movimientos.
- **Respaldo de datos**: exportar/restaurar un JSON con todo el taller.

## Arquitectura

```
index.html, app.js, style.css   →  app (estado en memoria + caché en localStorage)
login/                           →  pantalla de acceso (Neon Auth)
api/                             →  funciones serverless (Vercel) / se ejecutan en server.mjs en local
  estado.js                      →  GET/POST el estado completo del taller en Postgres (con versión/conflicto)
  foto.js                        →  sube fotos a Neon Object Storage (bucket "fotos")
  usuarios.js                    →  lista y crea cuentas de Neon Auth
  config.js                      →  URL pública de Neon Auth
  auth/estado.js                 →  si ya existe alguna cuenta
  _lib/auth-guard.js             →  verifica el JWT de Neon Auth (jose + JWKS)
  _lib/auth-core.js              →  conexión SQL (neondatabase/serverless), body y JSON
```

- **Base de datos** (`database.sql`): tablas `productos, servicios, trabajadores, proformas, proforma_items,
  ventas, trabajos, gastos, historial, configuracion_taller` en el esquema `public`. Los usuarios y sesiones viven
  en el esquema `neon_auth` (Neon Auth / Better Auth).
- **Datos en la nube**: al iniciar, la app trae el estado de `GET /api/estado`; cada cambio se guarda con un `POST`
  (debounce 700 ms) y un control de versión evita pisar cambios de otro dispositivo (409 → recarga automática).
  Además se consulta cada 45 s si otro dispositivo guardó algo nuevo.
- **Fotos**: se suben a Neon Object Storage y en la base queda solo la URL (no inflan el JSON ni `localStorage`).
- **Sesión**: cookie de Neon Auth; la app muestra el nombre del usuario en el encabezado y tiene
  indicador de guardado (`Guardado` / `Guardando…` / `Sin conexión`).

## Requisitos

- Node.js 22+
- Cuenta y CLI de Neon (`npm i -g neon@latest`) con el proyecto enlazado (`.neon` + `.env.local`)
- Cuenta de Vercel (opcional, para publicar)

## Puesta en marcha

```bash
npm install
npm run dev            # o: npm start  → http://localhost:3000
```

`npm start` lee `.env.local` (Neon), genera `login/auth-config.js` y levanta `server.mjs`, que sirve los
archivos estáticos y ejecuta las mismas funciones de `api/`.

Variables en `.env.local` (las trae `neon deploy` / `neon env pull`):

```
DATABASE_URL, DATABASE_URL_UNPOOLED
NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL
AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION
```

## Pruebas

```bash
npm test           # 35 pruebas de humo de la lógica del navegador
npm run test:api   # 6 pruebas de las funciones de /api (401 sin sesión, config, etc.)
```

## Publicar

```bash
npm run build:auth     # regenera vendor/neon-auth.bundle.js y login/auth-config.js
vercel deploy --prod   # publica (las variables AWS_* y NEON_AUTH_* deben estar en Vercel)
```

Dominio actual: https://taller-de-motos-nine.vercel.app

Si cambiás de dominio, agregalo como confiable en Neon Auth:
`neon neon-auth domain add https://tu-dominio`

## Notas

- Primer acceso: al no haber cuentas, la pantalla de login muestra "Crear administrador". Después se
  agregan más usuarios desde **Proformas → Usuarios**.
- La contraseña mínima es de 8 caracteres (requisito de Neon Auth).
- `login/auth-config.js` y `vendor/neon-auth.bundle.js` se generan en el build (`npm run build:auth`).
