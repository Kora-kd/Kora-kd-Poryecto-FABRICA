const SECCION_LEGACY = window.location.pathname.match(/\/views\/(publico|paneles|comprobantes)\//)?.[1] || "";
const RUTA_INICIO = SECCION_LEGACY && SECCION_LEGACY !== "publico" ? "../publico/index.html" : "index.html";
const RUTA_LOGIN = SECCION_LEGACY && SECCION_LEGACY !== "publico" ? "../publico/login.html" : "login.html";
const RUTA_CARRITO = SECCION_LEGACY && SECCION_LEGACY !== "publico" ? "../publico/carrito.html" : "carrito.html";
const RUTAS_POR_ROL = SECCION_LEGACY
  ? {
      cliente: SECCION_LEGACY === "publico" ? "index.html" : "../publico/index.html",
      asesora: SECCION_LEGACY === "paneles" ? "asesora.html" : "../paneles/asesora.html",
      administradora: SECCION_LEGACY === "paneles" ? "administradora.html" : "../paneles/administradora.html",
      superadministrador: SECCION_LEGACY === "paneles" ? "superadmin.html" : "../paneles/superadmin.html"
    }
  : {
      cliente: "index.html",
      asesora: "asesora.html",
      administradora: "administradora.html",
      superadministrador: "super-administrador.html"
    };

function mostrarError(formulario, mensaje) {
  const salida = formulario.querySelector("[data-form-error]");
  salida.textContent = mensaje;
  salida.hidden = false;
}

function ocultarError(formulario) {
  const salida = formulario.querySelector("[data-form-error]");
  if (salida) {
    salida.textContent = "";
    salida.hidden = true;
  }
}

function actualizarCabecera(sesion) {
  const contenedor = document.querySelector("[data-auth-header]");
  if (!contenedor) return;

  const enCatalogo = Boolean(document.querySelector("#catalogo"));
  const enCarrito = Boolean(document.querySelector("[data-cart-page]"));
  const puedeComprar = !sesion || sesion.rol === "cliente";
  const inicioLink = enCatalogo
    ? '<a class="header-link" href="#catalogo">Catálogo</a>'
    : `<a class="header-link" href="${RUTA_INICIO}">Inicio</a>`;
  const panel = sesion ? RUTAS_POR_ROL[sesion.rol] : "";
  const panelLink = panel && panel !== RUTA_INICIO
    ? `<a class="header-link" href="${panel}">Mi panel</a>`
    : "";
  const cartCount = document.querySelector("[data-cart-count]")?.textContent || "0";
  const cartLink = !puedeComprar || enCarrito
    ? ""
    : `<a class="header-cart" href="${RUTA_CARRITO}">Carrito <span class="cart-count" data-cart-count>${cartCount}</span></a>`;
  const vistaRapida = enCatalogo && puedeComprar
    ? '<button class="quick-view-button" type="button" data-open-cart aria-controls="cart-drawer">Vista rápida</button>'
    : "";
  contenedor.innerHTML = `
    ${inicioLink}
    ${panelLink}
    ${cartLink}
    ${vistaRapida}
    ${sesion ? crearMenuPerfil(sesion) : `<a class="header-link" href="${RUTA_LOGIN}">Iniciar sesión</a>`}
  `;
  if (sesion) configurarPerfil(contenedor, sesion);
}

function crearMenuPerfil(sesion) {
  return `
    <details class="profile-menu">
      <summary>Mi perfil</summary>
      <section class="profile-panel">
        <p><strong data-profile-name></strong></p>
        <p><span data-profile-email></span></p>
        <p><span data-profile-phone></span></p>
        <p><span data-profile-role></span></p>
        <form data-profile-form>
          <label for="profile-name">Nombre</label>
          <input id="profile-name" name="nombre" required>
          <label for="profile-phone">Teléfono</label>
          <input id="profile-phone" name="telefono" type="tel" required>
          <p class="form-error" data-profile-error role="alert" hidden></p>
          <button class="button button-outline" type="submit">Guardar perfil</button>
        </form>
        <button class="button button-primary" type="button" data-logout>Cerrar sesión</button>
      </section>
    </details>
  `;
}

function configurarPerfil(contenedor, sesion) {
  const nombresRol = {
    cliente: "Cliente",
    asesora: "Asesora de ventas",
    administradora: "Administradora",
    superadministrador: "Super administrador"
  };
  contenedor.querySelector("[data-profile-name]").textContent = sesion.nombre;
  contenedor.querySelector("[data-profile-email]").textContent = sesion.correo;
  contenedor.querySelector("[data-profile-phone]").textContent = sesion.telefono || "Sin teléfono registrado";
  contenedor.querySelector("[data-profile-role]").textContent = `Rol: ${nombresRol[sesion.rol] || sesion.rol}`;
  contenedor.querySelector("#profile-name").value = sesion.nombre;
  contenedor.querySelector("#profile-phone").value = sesion.telefono || "";
  contenedor.querySelector("[data-profile-form]").addEventListener("submit", guardarPerfilDesdeFormulario);
  contenedor.querySelector("[data-logout]").addEventListener("click", () => {
    cerrarSesion();
    window.location.href = RUTA_INICIO;
  });
}

function guardarPerfilDesdeFormulario(evento) {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  try {
    actualizarPerfil(datos.get("nombre"), datos.get("telefono"));
    window.location.reload();
  } catch (error) {
    const salida = formulario.querySelector("[data-profile-error]");
    salida.textContent = error.message || "No se pudo guardar el perfil.";
    salida.hidden = false;
  }
}

function redirigirSegunRol(rol) {
  window.location.href = RUTAS_POR_ROL[rol] || RUTA_INICIO;
}

function configurarIngreso() {
  const formulario = document.querySelector('[data-form="login"]');
  if (!formulario) return;

  formulario.addEventListener("submit", evento => {
    evento.preventDefault();
    ocultarError(formulario);
    try {
      const datos = new FormData(formulario);
      const usuario = validarCredenciales(datos.get("identificador"), datos.get("contraseña"));
      if (!usuario) {
        mostrarError(formulario, "Correo o contraseña incorrectos.");
        return;
      }
      guardarSesion(usuario);
      redirigirSegunRol(usuario.rol);
    } catch (error) {
      console.error("No se pudo iniciar sesión:", error);
      mostrarError(formulario, "No se pudo acceder a las cuentas guardadas. Inténtalo otra vez.");
    }
  });
}

function configurarRegistro() {
  const formulario = document.querySelector('[data-form="register"]');
  if (!formulario) return;

  formulario.addEventListener("submit", evento => {
    evento.preventDefault();
    ocultarError(formulario);
    try {
      const datos = new FormData(formulario);
      const usuario = crearUsuario(
        datos.get("nombre"),
        datos.get("correo"),
        datos.get("telefono"),
        datos.get("contraseña")
      );
      guardarSesion(usuario);
      redirigirSegunRol(usuario.rol);
    } catch (error) {
      mostrarError(formulario, error.message || "No se pudo crear tu cuenta.");
    }
  });
}

function configurarRecuperacion() {
  const formulario = document.querySelector('[data-form="recover"]');
  if (!formulario) return;

  formulario.addEventListener("submit", evento => {
    evento.preventDefault();
    const aviso = formulario.querySelector("[data-recovery-status]");
    aviso.textContent = "Te ayudamos por WhatsApp. Escríbenos y una asesora te orientará.";
    aviso.hidden = false;
  });
}

function configurarVistasDeCuenta() {
  document.querySelectorAll("[data-show-form]").forEach(enlace => {
    enlace.addEventListener("click", evento => {
      evento.preventDefault();
      const vista = enlace.dataset.showForm;
      document.querySelectorAll("[data-account-view]").forEach(seccion => {
        seccion.hidden = seccion.dataset.accountView !== vista;
      });
    });
  });
}

function protegerPagina(sesion) {
  if (document.body.hasAttribute("data-cart-page") && sesion && sesion.rol !== "cliente") {
    redirigirSegunRol(sesion.rol);
    return;
  }

  const rolRequerido = document.body.dataset.rolePage;
  if (!rolRequerido) return;

  if (!sesion) {
    window.location.replace(RUTA_LOGIN);
  } else if (sesion.rol !== rolRequerido && sesion.rol !== "superadministrador") {
    redirigirSegunRol(sesion.rol);
  }
}

function iniciarAutenticacion() {
  let sesion = null;
  try {
    limpiarCuentasDeDemostracion();
    sesion = obtenerSesion();
  } catch (error) {
    console.error("No se pudo preparar el acceso local:", error);
    const formulario = document.querySelector('[data-form="login"]');
    if (formulario) mostrarError(formulario, "No se pudo acceder al almacenamiento de este navegador.");
  }

  actualizarCabecera(sesion);
  configurarIngreso();
  configurarRegistro();
  configurarRecuperacion();
  configurarVistasDeCuenta();
  protegerPagina(sesion);

  if (document.body.dataset.authPage === "login" && sesion) {
    redirigirSegunRol(sesion.rol);
  }
}

document.addEventListener("DOMContentLoaded", iniciarAutenticacion);
