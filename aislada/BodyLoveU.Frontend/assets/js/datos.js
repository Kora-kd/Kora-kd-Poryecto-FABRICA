// Almacenamiento local de demostración; no sustituye un servidor seguro.
const CLAVE_USUARIOS = "bodyloveu_usuarios";
const CLAVE_SESION = "bodyloveu_sesion";

function leerUsuarios() {
  const guardados = localStorage.getItem(CLAVE_USUARIOS);
  if (guardados === null) return [];

  const usuarios = JSON.parse(guardados);
  if (!Array.isArray(usuarios)) {
    throw new TypeError("Las cuentas guardadas no tienen un formato válido.");
  }
  return usuarios;
}

function guardarUsuarios(usuarios) {
  localStorage.setItem(CLAVE_USUARIOS, JSON.stringify(usuarios));
}

function limpiarCuentasDeDemostracion() {
  const usuarios = leerUsuarios();
  const reales = usuarios.filter(usuario => !usuario.demostracion);
  if (reales.length !== usuarios.length) guardarUsuarios(reales);
  const sesion = obtenerSesion();
  if (sesion && !reales.some(usuario => usuario.correo === sesion.correo)) {
    cerrarSesion();
  }
}

function buscarUsuario(identificador) {
  const clave = identificador.trim().toLowerCase();
  return leerUsuarios().find(usuario =>
    usuario.correo.toLowerCase() === clave
    || String(usuario.usuario || "").toLowerCase() === clave
  ) || null;
}

function crearUsuario(nombre, correo, telefono, contraseña) {
  const usuarios = leerUsuarios();
  const correoNormalizado = correo.trim().toLowerCase();
  if (usuarios.some(usuario => usuario.correo.toLowerCase() === correoNormalizado)) {
    throw new Error("Ya existe una cuenta con ese correo.");
  }

  const nuevoUsuario = {
    id: `cliente-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    nombre: nombre.trim(),
    correo: correoNormalizado,
    usuario: correoNormalizado,
    telefono: telefono.trim(),
    contraseña,
    rol: "cliente",
    demostracion: false
  };
  usuarios.push(nuevoUsuario);
  guardarUsuarios(usuarios);
  return nuevoUsuario;
}

function validarCredenciales(identificador, contraseña) {
  const usuario = buscarUsuario(identificador);
  return usuario && usuario.contraseña === contraseña ? usuario : null;
}

function guardarSesion(usuario) {
  localStorage.setItem(CLAVE_SESION, JSON.stringify({
    id: usuario.id || usuario.correo,
    nombre: usuario.nombre,
    correo: usuario.correo,
    telefono: usuario.telefono || "",
    rol: usuario.rol
  }));
}

function actualizarPerfil(nombre, telefono) {
  const sesion = obtenerSesion();
  if (!sesion) throw new Error("Inicia sesión para editar tu perfil.");
  const usuarios = leerUsuarios();
  const usuario = usuarios.find(item => item.correo === sesion.correo);
  if (!usuario) throw new Error("No se encontró la cuenta activa.");

  usuario.nombre = nombre.trim();
  usuario.telefono = telefono.trim();
  guardarUsuarios(usuarios);
  guardarSesion(usuario);
  return obtenerSesion();
}

function obtenerSesion() {
  const guardada = localStorage.getItem(CLAVE_SESION);
  if (!guardada) return null;
  const sesion = JSON.parse(guardada);
  if (!sesion || typeof sesion.rol !== "string" || typeof sesion.nombre !== "string") {
    throw new TypeError("La sesión guardada no tiene un formato válido.");
  }
  return sesion;
}

function cerrarSesion() {
  localStorage.removeItem(CLAVE_SESION);
}
