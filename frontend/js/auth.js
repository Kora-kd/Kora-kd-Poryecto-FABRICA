const ROLES_CANONICOS = {
  root: "root",
  superadministrador: "root",
  administrador: "administrador",
  administradora: "administrador",
  almacenista: "almacenista",
  usuario_normal: "usuario_normal",
  cliente: "usuario_normal"
};

const ALIAS_APLICACION = {
  root: "superadministrador",
  administrador: "administradora",
  almacenista: "almacenista",
  usuario_normal: "cliente"
};

const RUTAS_POR_ROL = {
  usuario_normal: "cliente.html",
  cliente: "cliente.html",
  almacenista: "index.html",
  administrador: "administradora.html",
  administradora: "administradora.html",
  asesora: "asesora.html",
  root: "super-administrador.html",
  superadministrador: "super-administrador.html"
};

function normalizarRolCanonico(rol) {
  const clave = String(rol || "").trim().toLowerCase();
  return ROLES_CANONICOS[clave] || clave;
}

function rolDeAplicacion(rol) {
  const canonico = normalizarRolCanonico(rol);
  return ALIAS_APLICACION[canonico] || rol;
}

function coincideRol(rolUsuario, permitidos) {
  const lista = Array.isArray(permitidos) ? permitidos : [permitidos];
  const canonicoUsuario = normalizarRolCanonico(rolUsuario);
  return lista.some(item => normalizarRolCanonico(item) === canonicoUsuario);
}

window.bodyloveuRoles = {
  normalizarRolCanonico,
  rolDeAplicacion,
  coincideRol
};

let resolverAuthListo;
window.authListo = new Promise(resolve => {
  resolverAuthListo = resolve;
});

function guardarSesionCompleta(usuario) {
  guardarSesion(usuario);
  try {
    const raw = localStorage.getItem("bodyloveu_sesion");
    if (!raw) return;
    const data = JSON.parse(raw);
    const rolBase = normalizarRolCanonico(usuario.rolBase || usuario.rol);
    localStorage.setItem("bodyloveu_sesion", JSON.stringify({
      ...data,
      nombres: usuario.nombres || data.nombres || "",
      apellidos: usuario.apellidos || data.apellidos || "",
      rol: rolDeAplicacion(rolBase),
      rolBase
    }));
  } catch (error) {
    console.warn("No se pudo ampliar la sesión guardada:", error);
  }
}

function dividirNombreFallback(nombreCompleto) {
  const partes = String(nombreCompleto || "").trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 1) return { nombres: partes[0] || "", apellidos: "" };
  if (partes.length === 2) return { nombres: partes[0], apellidos: partes[1] };
  return {
    nombres: partes.slice(0, 2).join(" "),
    apellidos: partes.slice(2).join(" ")
  };
}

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

  if (document.querySelector(".primary-navigation")) {
    contenedor.innerHTML = sesion
      ? crearMenuPerfil(sesion, true)
      : '<a class="header-login" href="login.html">Iniciar sesión</a>';
    if (sesion) configurarPerfil(contenedor, sesion);
    return;
  }

  const enCatalogo = Boolean(document.querySelector("#catalogo"));
  const enCarrito = Boolean(document.querySelector("[data-cart-page]"));
  const rolCanonico = sesion ? normalizarRolCanonico(sesion.rolBase || sesion.rol) : "";
  const puedeComprar = !sesion || rolCanonico === "usuario_normal";
  const inicioLink = enCatalogo
    ? '<a class="header-link" href="#catalogo">Catálogo</a>'
    : '<a class="header-link" href="index.html">Inicio</a>';
  const panel = sesion ? RUTAS_POR_ROL[rolCanonico] || RUTAS_POR_ROL[sesion.rol] : "";
  const panelLink = panel && !["usuario_normal", "almacenista"].includes(rolCanonico)
    ? `<a class="header-link" href="${panel}">Mi panel</a>`
    : "";
  const cartCount = document.querySelector("[data-cart-count]")?.textContent || "0";
  const cartLink = !puedeComprar || enCarrito
    ? ""
    : `<a class="header-cart" href="carrito.html">Carrito <span class="cart-count" data-cart-count>${cartCount}</span></a>`;
  const ordersLink = rolCanonico === "usuario_normal"
    ? '<a class="header-link" href="cliente.html">Mis pedidos</a>'
    : "";
  const vistaRapida = enCatalogo && puedeComprar
    ? '<button class="quick-view-button" type="button" data-open-cart aria-controls="cart-drawer">Vista rápida</button>'
    : "";
  contenedor.innerHTML = `
    ${inicioLink}
    ${panelLink}
    ${ordersLink}
    ${cartLink}
    ${vistaRapida}
    ${sesion ? crearMenuPerfil(sesion) : '<a class="header-link" href="login.html">Iniciar sesión</a>'}
  `;
  if (sesion) configurarPerfil(contenedor, sesion);
}

function crearMenuPerfil(sesion, compacto = false) {
  const resumen = compacto
    ? `<summary class="profile-pill">
        <span class="profile-avatar" data-profile-initial aria-hidden="true"></span>
        <span class="profile-label" data-profile-label></span>
      </summary>`
    : "<summary>Mi perfil</summary>";
  return `
    <details class="profile-menu">
      ${resumen}
      <section class="profile-panel">
        <p><strong data-profile-name></strong></p>
        <p><span data-profile-email></span></p>
        <p><span data-profile-phone></span></p>
        <p><span data-profile-role></span></p>
        <form data-profile-form>
          <label for="profile-nombres">Nombres</label>
          <input id="profile-nombres" name="nombres" maxlength="121" required>
          <label for="profile-apellidos">Apellidos</label>
          <input id="profile-apellidos" name="apellidos" maxlength="121" required>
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
  const rolCanonico = normalizarRolCanonico(sesion.rolBase || sesion.rol);
  const nombresRol = {
    usuario_normal: "Cliente",
    almacenista: "Almacenista",
    administrador: "Administrador",
    root: "Super administrador"
  };
  const etiquetasPerfil = {
    usuario_normal: "Cliente",
    almacenista: "Almacén",
    administrador: "Admin",
    root: "Root"
  };
  const inicial = String(sesion.nombre || "").trim().charAt(0).toUpperCase() || "U";
  const avatar = contenedor.querySelector("[data-profile-initial]");
  const etiqueta = contenedor.querySelector("[data-profile-label]");
  if (avatar) avatar.textContent = inicial;
  if (etiqueta) etiqueta.textContent = etiquetasPerfil[rolCanonico] || "Mi perfil";
  contenedor.querySelector("[data-profile-name]").textContent = sesion.nombre;
  contenedor.querySelector("[data-profile-email]").textContent = sesion.correo;
  contenedor.querySelector("[data-profile-phone]").textContent = sesion.telefono || "Sin teléfono registrado";
  contenedor.querySelector("[data-profile-role]").textContent = `Rol: ${nombresRol[rolCanonico] || sesion.rol}`;

  const fallback = dividirNombreFallback(sesion.nombre);
  contenedor.querySelector("#profile-nombres").value = sesion.nombres || fallback.nombres;
  contenedor.querySelector("#profile-apellidos").value = sesion.apellidos || fallback.apellidos;
  contenedor.querySelector("#profile-phone").value = sesion.telefono || "";
  contenedor.querySelector("[data-profile-form]").addEventListener("submit", guardarPerfilDesdeFormulario);
  contenedor.querySelector("[data-logout]").addEventListener("click", cerrarSesionDesdeInterfaz);
}

async function guardarPerfilDesdeFormulario(evento) {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const nombres = String(datos.get("nombres") || "").trim();
  const apellidos = String(datos.get("apellidos") || "").trim();
  const telefono = String(datos.get("telefono") || "").trim();
  try {
    const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
    if (token && window.apiClient) {
      const resultado = await window.apiClient.updateProfile({
        nombres,
        apellidos,
        telefono,
      });
      guardarSesionCompleta(resultado.usuario);
    } else {
      actualizarPerfil(`${nombres} ${apellidos}`.trim(), telefono);
    }
    window.location.reload();
  } catch (error) {
    console.error("No se pudo guardar el perfil:", error);
    const salida = formulario.querySelector("[data-profile-error]");
    salida.textContent = error.message || "No se pudo guardar el perfil.";
    salida.hidden = false;
  }
}

async function cerrarSesionDesdeInterfaz() {
  const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
  if (token && window.apiClient) {
    try {
      await window.apiClient.logout();
    } catch (error) {
      console.error("No se pudo invalidar la sesión en el servidor:", error);
    }
    localStorage.removeItem(window.API_SESSION_KEY || "bodyloveu_api_token");
  }
  cerrarSesion();
  window.location.href = "index.html";
}

function redirigirSegunRol(rol) {
  const canonico = normalizarRolCanonico(rol);
  window.location.href = RUTAS_POR_ROL[canonico] || RUTAS_POR_ROL[rol] || "index.html";
}

function configurarIngreso() {
  const formulario = document.querySelector('[data-form="login"]');
  if (!formulario) return;

  formulario.addEventListener("submit", async evento => {
    evento.preventDefault();
    ocultarError(formulario);
    try {
      const datos = new FormData(formulario);
      if (!window.apiClient) throw new Error("No se cargó el cliente de API.");
      const resultado = await window.apiClient.login({
        correo: datos.get("identificador"),
        contrasena: datos.get("contraseña"),
      });
      localStorage.setItem(window.API_SESSION_KEY || "bodyloveu_api_token", resultado.token);
      guardarSesionCompleta(resultado.usuario);
      redirigirSegunRol(resultado.usuario.rolBase || resultado.usuario.rol);
    } catch (error) {
      console.error("No se pudo iniciar sesión:", error);
      mostrarError(formulario, error.message || "No se pudo conectar con el servidor.");
    }
  });
}

function configurarRegistro() {
  const formulario = document.querySelector('[data-form="register"]');
  if (!formulario) return;

  formulario.addEventListener("submit", async evento => {
    evento.preventDefault();
    ocultarError(formulario);
    try {
      const datos = new FormData(formulario);
      if (!window.apiClient) throw new Error("No se cargó el cliente de API.");
      const resultado = await window.apiClient.register({
        nombres: datos.get("nombres"),
        apellidos: datos.get("apellidos"),
        correo: datos.get("correo"),
        telefono: datos.get("telefono"),
        contrasena: datos.get("contraseña"),
      });
      localStorage.setItem(window.API_SESSION_KEY || "bodyloveu_api_token", resultado.token);
      guardarSesionCompleta(resultado.usuario);
      redirigirSegunRol(resultado.usuario.rolBase || resultado.usuario.rol);
    } catch (error) {
      console.error("No se pudo crear la cuenta:", error);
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
    aviso.textContent = "Te ayudamos por WhatsApp. Escríbenos y nuestro equipo te orientará.";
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
  const rolCanonico = sesion ? normalizarRolCanonico(sesion.rolBase || sesion.rol) : "";
  if (document.body.hasAttribute("data-cart-page") && sesion && rolCanonico !== "usuario_normal") {
    redirigirSegunRol(rolCanonico);
    return;
  }

  const rolRequerido = document.body.dataset.rolePage;
  if (!rolRequerido) return;

  if (!sesion) {
    window.location.replace("login.html");
    return;
  }
  if (rolCanonico === "root") return;

  const permitidos = rolRequerido
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);
  const permiteAdminEnPedidos = permitidos.includes("asesora") && rolCanonico === "administrador";
  if (!coincideRol(rolCanonico, permitidos) && !permiteAdminEnPedidos) {
    redirigirSegunRol(rolCanonico);
  }
}

async function iniciarAutenticacion() {
  let sesion = null;
  const tokenKey = window.API_SESSION_KEY || "bodyloveu_api_token";
  try {
    const guardada = obtenerSesion();
    const token = localStorage.getItem(tokenKey);
    if (token && window.apiClient) {
      const resultado = await window.apiClient.me();
      sesion = resultado.usuario;
      guardarSesionCompleta(sesion);
    } else if (guardada?.isDemo) {
      sesion = guardada;
    } else if (guardada) {
      cerrarSesion();
    }
  } catch (error) {
    console.error("No se pudo validar la sesión con el servidor:", error);
    if (error.status === 401) {
      localStorage.removeItem(tokenKey);
      cerrarSesion();
    }
    const formulario = document.querySelector('[data-form="login"]');
    if (formulario) mostrarError(formulario, error.message || "No se pudo validar la sesión.");
  }

  actualizarCabecera(sesion);
  configurarIngreso();
  configurarRegistro();
  configurarRecuperacion();
  configurarVistasDeCuenta();
  protegerPagina(sesion);

  if (document.body.dataset.authPage === "login" && sesion) {
    redirigirSegunRol(sesion.rolBase || sesion.rol);
  }
  resolverAuthListo(sesion);
}

document.addEventListener("DOMContentLoaded", iniciarAutenticacion);
