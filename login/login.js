/* ============================================================
   Login · Taller de Motos
   - Autenticación con Neon Auth (Managed Better Auth):
     registro con correo/contraseña, inicio y cierre de sesión.
   - La sesión la administra Neon Auth (cookie del servidor de Auth);
     el cliente la consulta con getSession().
   ============================================================ */
(() => {
    'use strict';

    const DOMINIO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const KEY_EMAIL = 'tm_login_email_v1';
    // Mientras haya menos de esta cantidad de cuentas, el login ofrece "Crear administrador".
    const MAX_CUENTAS = 5;
    let totalCuentas = null;

    const $ = id => document.getElementById(id);
    let cliente = null;

    // ---------- Helpers de UI ----------
    function ponerTexto(el, mensaje) {
        if (!el) return;
        const span = el.querySelector ? el.querySelector('.feedback-text') : null;
        if (span) span.textContent = mensaje;
        else el.textContent = mensaje;
    }

    function mostrarError(el, mensaje) {
        if (!el) return;
        ponerTexto(el, mensaje);
        el.hidden = false;
    }

    function ocultarMensaje(el) {
        if (!el) return;
        el.hidden = true;
        ponerTexto(el, '');
    }

    const vistas = {
        cargando: $('vistaCargando'),
        registro: $('vistaRegistro'),
        login: $('vistaLogin'),
        sesion: $('vistaSesion'),
        recuperar: $('vistaRecuperar')
    };

    function mostrarVista(nombre) {
        Object.entries(vistas).forEach(([clave, el]) => {
            if (el) el.hidden = clave !== nombre;
        });
        const inner = document.querySelector('.form-inner');
        if (inner) {
            inner.style.animation = 'none';
            void inner.offsetWidth;
            inner.style.animation = '';
        }
        setTimeout(() => {
            if (nombre === 'registro' && $('regNombre')) $('regNombre').focus();
            else if (nombre === 'login') {
                if ($('loginUsuario').value) $('loginClave').focus();
                else $('loginUsuario').focus();
            }
        }, 40);
    }

    function animarError() {
        const inner = document.querySelector('.form-inner');
        if (!inner) return;
        inner.classList.remove('shake');
        void inner.offsetWidth;
        inner.classList.add('shake');
        setTimeout(() => inner.classList.remove('shake'), 400);
    }

    function redirigirAlSistema() {
        try {
            window.location.href = '../index.html';
            return true;
        } catch {
            return false;
        }
    }

    let toastTimer = null;
    function mostrarToast(mensaje) {
        const t = $('toast');
        if (!t) return;
        t.textContent = mensaje;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    // ---------- Correo recordado en este dispositivo ----------
    function leerEmail() {
        try { return localStorage.getItem(KEY_EMAIL) || ''; } catch { return ''; }
    }
    function guardarEmail(email) {
        try { email ? localStorage.setItem(KEY_EMAIL, email) : localStorage.removeItem(KEY_EMAIL); } catch { /* sin storage */ }
    }

    // ---------- Cliente de Neon Auth ----------
    let authUrlCache = null;

    async function obtenerAuthUrl() {
        if (window.NEON_AUTH_URL) return window.NEON_AUTH_URL;
        if (authUrlCache) return authUrlCache;
        try {
            const r = await fetch('../api/config', { cache: 'no-store' });
            if (r.ok) {
                const cfg = await r.json();
                if (cfg && cfg.authUrl) { authUrlCache = cfg.authUrl; return authUrlCache; }
            }
        } catch { /* sin servidor local de API */ }
        return '';
    }

    async function configurarAuth() {
        if (cliente) return cliente;
        const authUrl = await obtenerAuthUrl();
        if (!authUrl || !window.NeonAuth || typeof window.NeonAuth.createAuthClient !== 'function') {
            throw new Error('No se pudo conectar con el servicio de inicio de sesión. Abrí el sistema desde su dirección web y recargá la página.');
        }
        cliente = window.NeonAuth.createAuthClient(authUrl);
        return cliente;
    }

    function mensajeDeError(err) {
        const m = String((err && (err.message || err.statusText)) || '');
        if (/failed to fetch|fetch failed|networkerror|load failed/i.test(m)) {
            return 'No se pudo conectar con el servicio de inicio de sesión. Revisá tu conexión y recargá la página.';
        }
        if (/invalid email or password/i.test(m)) return 'Correo o contraseña incorrectos.';
        if (/already exists|user already/i.test(m)) return 'Ya existe una cuenta con ese correo electrónico.';
        if (/password/i.test(m) && /(short|least|minimum|8)/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.';
        if (/invalid email/i.test(m)) return 'Ingresá un correo electrónico válido.';
        return m || 'No se pudo completar la operación.';
    }

    // ---------- Mostrar / ocultar contraseña ----------
    function pintarBotonClave(btn, visible) {
        const usar = btn.querySelector ? btn.querySelector('use') : null;
        const etiqueta = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
        if (usar) {
            usar.setAttribute('href', visible ? '#i-eye-off' : '#i-eye');
        } else {
            btn.textContent = visible ? 'Ocultar' : 'Ver';
        }
        btn.setAttribute('aria-label', etiqueta);
        btn.setAttribute('title', etiqueta);
    }

    document.querySelectorAll('.toggle-pass').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = $(btn.dataset.target);
            if (!input) return;
            const mostrar = input.type === 'password';
            input.type = mostrar ? 'text' : 'password';
            pintarBotonClave(btn, mostrar);
            input.focus();
        });
    });

    function prepararLogin(emailSugerido) {
        ocultarMensaje($('loginOk'));
        ocultarMensaje($('loginError'));
        if (emailSugerido) $('loginUsuario').value = emailSugerido;
        else if (!$('loginUsuario').value) $('loginUsuario').value = leerEmail();
        $('loginClave').value = '';
        if ($('recordar')) $('recordar').checked = !!leerEmail();
        if ($('btnOlvidar')) $('btnOlvidar').hidden = !leerEmail();
        document.querySelectorAll('.toggle-pass').forEach(btn => {
            const input = $(btn.dataset.target);
            if (input) input.type = 'password';
            pintarBotonClave(btn, false);
        });
    }

    function abrirSesion(usuario) {
        const nombre = (usuario && (usuario.name || usuario.email)) || '';
        if ($('sesionUsuario')) $('sesionUsuario').textContent = nombre;
        if ($('sesionUsuarioDetalle')) $('sesionUsuarioDetalle').textContent = (usuario && usuario.email) || nombre;
        mostrarVista('sesion');
        mostrarToast('Sesión iniciada');
    }

    // Muestra u oculta el acceso a "Crear administrador" según cuántas cuentas hay.
    // Si no se pudo contar las cuentas (totalCuentas === null) se deja la opción
    // visible: nunca se le cierra la puerta a quien todavía no tiene cuenta.
    function pintarAccesoRegistro() {
        const puedeCrear = totalCuentas === null || totalCuentas < MAX_CUENTAS;
        if ($('crearAdminWrap')) $('crearAdminWrap').hidden = !puedeCrear;
        if ($('regVolverWrap')) $('regVolverWrap').hidden = !(totalCuentas && totalCuentas > 0);
        if ($('regRestantes')) {
            $('regRestantes').textContent = totalCuentas === null
                ? ''
                : 'Cuentas creadas: ' + totalCuentas + ' de ' + MAX_CUENTAS + '.';
        }
    }

    // ---------- Crear administrador (primer uso) ----------
    function falloRegistro(mensaje) {
        mostrarError($('regError'), mensaje);
        animarError();
    }

    $('formRegistro').addEventListener('submit', async evento => {
        evento.preventDefault();
        ocultarMensaje($('regError'));
        // Si el conteo inicial no se pudo hacer, se reintenta antes de crear la cuenta.
        if (totalCuentas === null) {
            totalCuentas = await hayCuentas();
            pintarAccesoRegistro();
        }
        if (totalCuentas !== null && totalCuentas >= MAX_CUENTAS) {
            falloRegistro('Ya se alcanzó el máximo de cuentas permitido desde esta pantalla (' + MAX_CUENTAS + ').');
            return;
        }

        const nombre = $('regNombre') ? $('regNombre').value.trim() : '';
        const email = $('regUsuario').value.trim();
        const clave = $('regClave').value;
        const clave2 = $('regClave2').value;

        if (!nombre) { falloRegistro('Ingresá tu nombre.'); return; }
        if (!DOMINIO_EMAIL.test(email)) { falloRegistro('Ingresá un correo electrónico válido.'); return; }
        if (clave.length < 8) { falloRegistro('La contraseña debe tener al menos 8 caracteres.'); return; }
        if (clave !== clave2) { falloRegistro('Las contraseñas no coinciden.'); return; }

        const btn = $('btnCrearAdmin');
        const contenidoOriginal = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = 'Creando cuenta...';

        try {
            await configurarAuth();
            const { error } = await cliente.signUp.email({ email, password: clave, name: nombre });
            if (error) { falloRegistro(mensajeDeError(error)); return; }

            $('formRegistro').reset();
            totalCuentas = (totalCuentas || 0) + 1;
            pintarAccesoRegistro();

            // La cuenta ya quedó creada: siempre se pasa al inicio de sesión.
            // (Nunca se entra directo al sistema desde esta pantalla.)
            try { await cliente.signOut(); } catch { /* sin sesión que cerrar */ }
            prepararLogin(email);
            mostrarVista('login');
            const quedan = Math.max(0, MAX_CUENTAS - totalCuentas);
            ponerTexto($('loginOk'), quedan > 0
                ? 'Cuenta creada correctamente. Ya podés iniciar sesión.'
                : 'Cuenta creada correctamente. Se alcanzó el máximo de ' + MAX_CUENTAS + ' cuentas: solo queda iniciar sesión.');
            if ($('loginOk')) $('loginOk').hidden = false;
            mostrarToast('Cuenta creada correctamente');
        } catch (e) {
            falloRegistro(mensajeDeError(e));
        } finally {
            btn.disabled = false;
            btn.innerHTML = contenidoOriginal;
        }
    });

    // ---------- Ir a "Crear administrador" desde el login ----------
    if ($('btnIrRegistro')) {
        $('btnIrRegistro').addEventListener('click', () => {
            ocultarMensaje($('regError'));
            if ($('formRegistro')) $('formRegistro').reset();
            pintarAccesoRegistro();
            mostrarVista('registro');
        });
    }
    if ($('btnVolverLoginRegistro')) {
        $('btnVolverLoginRegistro').addEventListener('click', () => {
            prepararLogin(leerEmail());
            mostrarVista('login');
        });
    }

    // ---------- Iniciar sesión ----------
    function falloLogin(mensaje) {
        mostrarError($('loginError'), mensaje);
        animarError();
        $('loginClave').focus();
        $('loginClave').select();
    }

    $('formLogin').addEventListener('submit', async evento => {
        evento.preventDefault();
        ocultarMensaje($('loginError'));

        const email = $('loginUsuario').value.trim();
        const clave = $('loginClave').value;
        if (!email || !clave) { falloLogin('Ingresá tu correo y tu contraseña.'); return; }

        const btn = $('btnIngresar');
        const contenidoOriginal = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = 'Verificando...';

        try {
            await configurarAuth();
            const recordar = !!(($('recordar') || {}).checked);
            const { data, error } = await cliente.signIn.email({ email, password: clave, rememberMe: recordar });
            if (error) { falloLogin(mensajeDeError(error)); return; }

            guardarEmail(recordar ? email : '');
            $('loginClave').value = '';
            mostrarToast('Sesión iniciada');
            if (!redirigirAlSistema()) abrirSesion(data && data.user);
        } catch (e) {
            falloLogin(mensajeDeError(e));
        } finally {
            btn.disabled = false;
            btn.innerHTML = contenidoOriginal;
        }
    });

    // ---------- Recordar / olvidar ----------
    if ($('recordar')) {
        $('recordar').addEventListener('change', () => {
            if (!$('recordar').checked) {
                guardarEmail('');
                if ($('btnOlvidar')) $('btnOlvidar').hidden = true;
            }
        });
    }
    if ($('btnOlvidar')) {
        $('btnOlvidar').addEventListener('click', () => {
            guardarEmail('');
            $('recordar').checked = false;
            $('btnOlvidar').hidden = true;
            mostrarToast('Correo olvidado');
        });
    }

    // ---------- Recuperar contraseña (código al correo) ----------
    const enlaceOlvido = $('forgotLink');
    if (enlaceOlvido) {
        enlaceOlvido.addEventListener('click', () => {
            if ($('recEmail')) $('recEmail').value = $('loginUsuario').value.trim();
            ocultarMensaje($('recError'));
            ocultarMensaje($('recOk'));
            if ($('formRecuperar')) $('formRecuperar').hidden = false;
            if ($('formNuevaClave')) $('formNuevaClave').hidden = true;
            mostrarVista('recuperar');
            setTimeout(() => { if ($('recEmail')) $('recEmail').focus(); }, 50);
        });
    }

    if ($('btnVolverLogin')) {
        $('btnVolverLogin').addEventListener('click', () => {
            mostrarVista('login');
            setTimeout(() => { if ($('loginUsuario')) $('loginUsuario').focus(); }, 50);
        });
    }

    if ($('formRecuperar')) {
        $('formRecuperar').addEventListener('submit', async evento => {
            evento.preventDefault();
            ocultarMensaje($('recError'));
            ocultarMensaje($('recOk'));
            const email = String($('recEmail').value || '').trim();
            if (!DOMINIO_EMAIL.test(email)) { mostrarError($('recError'), 'Ingresá un correo electrónico válido.'); return; }
            const btn = $('btnEnviarCodigo');
            const textoOriginal = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = 'Enviando...';
            try {
                const base = await obtenerAuthUrl();
                await fetch(base + '/forget-password/email-otp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
                $('formRecuperar').hidden = true;
                $('formNuevaClave').hidden = false;
                ponerTexto($('recOk'), 'Te enviamos un código de 6 dígitos a ' + email + '. Revisá tu correo (y la carpeta de spam).');
                $('recOk').hidden = false;
                setTimeout(() => { if ($('recCodigo')) $('recCodigo').focus(); }, 60);
            } catch {
                mostrarError($('recError'), 'No se pudo enviar el código. Revisá tu conexión e intentá de nuevo.');
            } finally {
                btn.disabled = false;
                btn.innerHTML = textoOriginal;
            }
        });
    }

    if ($('formNuevaClave')) {
        $('formNuevaClave').addEventListener('submit', async evento => {
            evento.preventDefault();
            ocultarMensaje($('recError'));
            const email = String($('recEmail').value || '').trim();
            const otp = String($('recCodigo').value || '').trim();
            const clave = String($('recClave').value || '');
            if (otp.length < 4) { mostrarError($('recError'), 'Ingresá el código que recibiste en el correo.'); return; }
            if (clave.length < 8) { mostrarError($('recError'), 'La contraseña debe tener al menos 8 caracteres.'); return; }
            const btn = $('btnCambiarClave');
            const textoOriginal = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = 'Cambiando...';
            try {
                const base = await obtenerAuthUrl();
                const r = await fetch(base + '/email-otp/reset-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, otp, password: clave })
                });
                const d = await r.json().catch(() => ({}));
                if (!r.ok) {
                    const msg = String((d && d.message) || '');
                    mostrarError($('recError'), /otp|invalid|expired/i.test(msg) || !msg ? 'Código incorrecto o vencido.' : msg);
                    return;
                }
                $('formNuevaClave').reset();
                mostrarVista('login');
                ponerTexto($('loginOk'), 'Contraseña actualizada. Ya podés iniciar sesión.');
                if ($('loginOk')) $('loginOk').hidden = false;
                $('loginUsuario').value = email;
                setTimeout(() => { if ($('loginClave')) $('loginClave').focus(); }, 60);
            } catch {
                mostrarError($('recError'), 'No se pudo cambiar la contraseña. Intentá de nuevo.');
            } finally {
                btn.disabled = false;
                btn.innerHTML = textoOriginal;
            }
        });
    }

    // ---------- Cerrar sesión ----------
    $('btnCerrarSesion').addEventListener('click', async () => {
        try {
            await configurarAuth();
            await cliente.signOut();
        } catch { /* sin conexión */ }
        prepararLogin(leerEmail());
        mostrarVista('login');
        mostrarToast('Sesión cerrada');
    });

    // ---------- Arranque ----------
    const ESPERA_MAX = 12000;

    // Ninguna petición puede dejar la pantalla colgada.
    function conLimite(promesa, ms = ESPERA_MAX) {
        return Promise.race([
            Promise.resolve(promesa),
            new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('tiempo de espera agotado')), ms))
        ]);
    }

    // Cantidad de cuentas existentes, o null si no se pudo verificar.
    async function hayCuentas(intento = 0) {
        try {
            const r = await conLimite(fetch('../api/auth/estado', { cache: 'no-store' }), 8000);
            if (!r.ok) throw new Error('respuesta ' + r.status);
            const d = await r.json();
            if (typeof d.total === 'number') return d.total;
            if (typeof d.hayUsuarios === 'boolean') return d.hayUsuarios ? 1 : 0;
            throw new Error('respuesta inesperada');
        } catch {
            if (intento < 1) {
                await new Promise(r => setTimeout(r, 600));
                return hayCuentas(intento + 1);
            }
            return null;
        }
    }

    (async function init() {
        // Mientras se verifica la sesión no se muestra ni el login ni el registro:
        // así nadie ve "Iniciar sesión" cuando en realidad no hay ninguna cuenta.
        mostrarVista('cargando');
        let cerradoForzado = false;
        try {
            cerradoForzado = /[?&](?:cerrado|logout)=1/.test(window.location.search || '');
        } catch { /* sin ubicación */ }

        // La consulta de cuentas va en paralelo con la sesión (más rápido).
        const consultaCuentas = hayCuentas();

        let authListo = true;
        try {
            await configurarAuth();
        } catch { /* sin conexión con Neon Auth */ authListo = false; }

        if (authListo) {
            try {
                if (cerradoForzado) { try { await cliente.signOut(); } catch { /* sin conexión */ } }
                const sesion = await conLimite(cliente.getSession());
                const usuario = sesion && sesion.data && sesion.data.user;
                if (usuario && !cerradoForzado) {
                    if (redirigirAlSistema()) return;
                    abrirSesion(usuario);
                    return;
                }
            } catch { /* seguimos: mostramos el inicio de sesión */ }
        }

        totalCuentas = await consultaCuentas;

        // Sistema nuevo (sin ninguna cuenta): primero se crea el administrador.
        if (totalCuentas === 0) {
            pintarAccesoRegistro();
            mostrarVista('registro');
            if (!authListo) falloRegistro('No se pudo conectar con el servicio de inicio de sesión. Revisá tu conexión y recargá la página.');
            return;
        }

        prepararLogin(leerEmail());
        pintarAccesoRegistro();
        mostrarVista('login');

        if (!authListo) {
            mostrarError($('loginError'), 'No se pudo conectar con el servicio de inicio de sesión. Revisá tu conexión y recargá la página.');
        } else if (totalCuentas === null) {
            mostrarError($('loginError'), 'No se pudo verificar si el sistema ya tiene cuentas. Si todavía no tenés cuenta, usá "Crear administrador" o recargá la página.');
        }
    })().catch(() => {
        // Ningún problema de red o de permisos puede dejar la pantalla en "Verificando sesión…".
        pintarAccesoRegistro();
        prepararLogin(leerEmail());
        mostrarVista('login');
        mostrarError($('loginError'), 'No se pudo verificar la sesión. Revisá tu conexión y recargá la página.');
    });
})();
