const WHATSAPP_ASESORA = "584145550192";
const CLAVE_CARRITO = "bodyloveu_carrito";

const COLORES = [
  { id: "negro", nombre: "Negro", hex: "#000000" },
  { id: "vinotinto", nombre: "Vinotinto", hex: "#650404" },
  { id: "rojo", nombre: "Rojo", hex: "#B90F0F" },
  { id: "blanco", nombre: "Blanco", hex: "#FFFFFF" },
  { id: "verde_militar", nombre: "Verde militar", hex: "#03341C" },
  { id: "azul_rey", nombre: "Azul rey", hex: "#1700AC" },
  { id: "marron", nombre: "Marrón", hex: "#371515" },
  { id: "beige", nombre: "Beige", hex: "#B5826A" }
];

const COLOR_INICIAL_POR_PRENDA = {
  vestido_001: "beige",
  vestido_002: "negro",
  vestido_003: "negro",
  vestido_004: "blanco",
  vestido_005: "blanco",
  vestido_006: "vinotinto",
  vestido_007: "negro",
  vestido_008: "beige"
};

const MENSAJES_WHATSAPP = {
  consultar: "Hola, quiero consultar sobre una prenda de Bodyloveu.",
  problema: "Hola, necesito reportar un problema con una prenda. ¿Me puede ayudar una asesora?",
  pedido: "Hola, quiero preguntar por el estado de mi pedido."
};

function rutaImagenPrenda(ruta) {
  return window.location.pathname.includes("/views/") && ruta.startsWith("img/")
    ? `../../assets/${ruta}`
    : ruta;
}

function formatoDinero(cantidad) {
  return cantidad.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function obtenerColor(id) {
  return COLORES.find(color => color.id === id);
}

function renderCatalogo() {
  const contenedor = document.getElementById("products-grid");
  if (!contenedor) return;

  contenedor.innerHTML = PRENDAS.map(prenda => {
    const colorInicial = obtenerColor(COLOR_INICIAL_POR_PRENDA[prenda.id] || "negro");
    const opcionesColor = COLORES.map(color => `
      <button
        class="swatch"
        type="button"
        style="background-color:${color.hex}"
        aria-label="${color.nombre}"
        aria-pressed="${color.id === colorInicial.id}"
        title="${color.nombre}"
        data-product-color="${prenda.id}"
        data-color="${color.id}"></button>
    `).join("");

    return `
      <article class="product-card">
        <div class="product-image-wrap">
          <img class="product-image" src="${rutaImagenPrenda(prenda.imagenes[colorInicial.id])}" alt="${prenda.nombre} en color ${colorInicial.nombre}" data-product-image="${prenda.id}">
        </div>
        <div class="product-meta">
          <h3>${prenda.nombre}</h3>
        </div>
        <p class="product-price">$${formatoDinero(prenda.precioDetal)}</p>
        <p class="color-caption">Elige tu color favorito: <span data-selected-color="${prenda.id}">${colorInicial.nombre}</span></p>
        <div class="swatches" aria-label="Colores disponibles">${opcionesColor}</div>
        <button class="button button-primary" type="button" data-add-cart="${prenda.id}">
          Añadir al carrito
        </button>
      </article>
    `;
  }).join("");

  contenedor.addEventListener("click", manejarCambioColor);
  contenedor.addEventListener("click", manejarAgregarAlCarrito);
}

function cambiarImagenConTransicion(imagen, ruta) {
  window.clearTimeout(imagen.temporizadorColor);
  imagen.classList.add("is-changing");
  imagen.temporizadorColor = window.setTimeout(() => {
    imagen.src = ruta;
    imagen.classList.remove("is-changing");
  }, 100);
}

function manejarCambioColor(evento) {
  const botonColor = evento.target.closest("[data-product-color]");
  if (!botonColor) return;

  const prenda = PRENDAS.find(item => item.id === botonColor.dataset.productColor);
  const color = obtenerColor(botonColor.dataset.color);
  const imagen = document.querySelector(`[data-product-image="${prenda.id}"]`);
  cambiarImagenConTransicion(imagen, rutaImagenPrenda(prenda.imagenes[color.id]));
  imagen.alt = `${prenda.nombre} en color ${color.nombre}`;
  document.querySelector(`[data-selected-color="${prenda.id}"]`).textContent = color.nombre;
  document.querySelectorAll(`[data-product-color="${prenda.id}"]`).forEach(boton => {
    boton.setAttribute("aria-pressed", String(boton === botonColor));
  });
}

function leerCarrito() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_CARRITO) || "[]");
    return Array.isArray(guardado) ? guardado : [];
  } catch (error) {
    console.error("No se pudo leer el carrito:", error);
    return [];
  }
}

function guardarCarrito(carrito) {
  localStorage.setItem(CLAVE_CARRITO, JSON.stringify(carrito));
  actualizarContadorCarrito();
}

function actualizarContadorCarrito() {
  const cantidad = leerCarrito().reduce((total, item) => total + item.cantidad, 0);
  document.querySelectorAll("[data-cart-count]").forEach(elemento => {
    elemento.textContent = String(cantidad);
  });
}

function manejarAgregarAlCarrito(evento) {
  const boton = evento.target.closest("[data-add-cart]");
  if (!boton) return;

  const prenda = PRENDAS.find(item => item.id === boton.dataset.addCart);
  const etiqueta = document.querySelector(`[data-selected-color="${prenda.id}"]`);
  const color = COLORES.find(item => item.nombre === etiqueta.textContent);
  agregarAlCarrito(prenda, color);
}

function agregarAlCarrito(prenda, color) {
  const carrito = leerCarrito();
  const clave = `${prenda.id}-${color.id}`;
  const existente = carrito.find(item => item.clave === clave);
  if (existente) existente.cantidad += 1;
  else carrito.push({
    clave,
    prendaId: prenda.id,
    nombre: prenda.nombre,
    colorId: color.id,
    colorNombre: color.nombre,
    imagen: rutaImagenPrenda(prenda.imagenes[color.id]),
    precio: prenda.precioDetal,
    cantidad: 1
  });
  guardarCarrito(carrito);
  mostrarAviso(`${prenda.nombre} en ${color.nombre} fue añadido al carrito.`);
}

function mostrarAviso(mensaje) {
  let aviso = document.querySelector("[data-toast]");
  if (!aviso) {
    aviso = document.createElement("div");
    aviso.className = "toast";
    aviso.dataset.toast = "";
    document.body.appendChild(aviso);
  }
  aviso.textContent = mensaje;
  aviso.hidden = false;
  window.clearTimeout(aviso.temporizador);
  aviso.temporizador = window.setTimeout(() => { aviso.hidden = true; }, 2600);
}

function abrirCarrito() {
  const drawer = document.querySelector("[data-cart-drawer]");
  const backdrop = document.querySelector("[data-cart-backdrop]");
  if (!drawer || !backdrop) return;
  renderizarCarrito();
  backdrop.hidden = false;
  drawer.classList.add("is-open");
  drawer.setAttribute("aria-hidden", "false");
}

function cerrarCarrito() {
  const drawer = document.querySelector("[data-cart-drawer]");
  const backdrop = document.querySelector("[data-cart-backdrop]");
  if (!drawer || !backdrop) return;
  drawer.classList.remove("is-open");
  drawer.setAttribute("aria-hidden", "true");
  backdrop.hidden = true;
}

function renderizarCarrito() {
  const contenedor = document.querySelector("[data-cart-items]");
  const total = document.querySelector("[data-cart-total]");
  if (!contenedor || !total) return;
  const carrito = leerCarrito();
  if (!carrito.length) {
    contenedor.innerHTML = '<p class="cart-empty">Tu carrito está vacío.</p>';
    total.textContent = "$0,00";
    return;
  }
  contenedor.innerHTML = carrito.map(item => `
    <article class="cart-item">
      <img class="cart-item-image" src="${rutaImagenPrenda(item.imagen)}" alt="${item.nombre}">
      <div class="cart-item-content">
        <h3 class="cart-item-title">${item.nombre}</h3>
        <p class="cart-item-price">${item.colorNombre} · $${formatoDinero(item.precio)}</p>
        <p class="cart-item-subtotal">Subtotal: $${formatoDinero(item.precio * item.cantidad)}</p>
        <div class="cart-item-controls">
          <div class="quantity-control" aria-label="Cantidad">
            <button type="button" data-cart-minus="${item.clave}" aria-label="Restar">−</button>
            <span>${item.cantidad}</span>
            <button type="button" data-cart-plus="${item.clave}" aria-label="Sumar">+</button>
          </div>
          <button class="remove-item" type="button" data-cart-remove="${item.clave}" aria-label="Quitar ${item.nombre}" title="Quitar">×</button>
        </div>
      </div>
    </article>
  `).join("");
  const subtotal = carrito.reduce((suma, item) => suma + item.precio * item.cantidad, 0);
  total.textContent = `$${formatoDinero(subtotal)}`;
  actualizarModalidadMayor(carrito);
}

function actualizarModalidadMayor(carrito) {
  const indicador = document.querySelector("[data-wholesale-banner]");
  if (!indicador) return;
  const cantidad = carrito.reduce((total, item) => total + item.cantidad, 0);
  indicador.querySelector("span").textContent = cantidad >= 6 ? "Preparado para Mayor" : "Modalidad Detal";
  indicador.querySelector("small").textContent = cantidad >= 6
    ? "Se requiere confirmar la regla mayorista abierta [PENDIENTE-02]."
    : "La modalidad Mayor se prepara con un mínimo editable de 6 unidades.";
}

function cambiarCantidad(clave, cambio) {
  const carrito = leerCarrito();
  const item = carrito.find(producto => producto.clave === clave);
  if (!item) return;
  item.cantidad += cambio;
  const filtrado = item.cantidad > 0
    ? carrito
    : carrito.filter(producto => producto.clave !== clave);
  guardarCarrito(filtrado);
  renderizarCarrito();
}

function manejarControlesCarrito(evento) {
  const mas = evento.target.closest("[data-cart-plus]");
  const menos = evento.target.closest("[data-cart-minus]");
  const eliminar = evento.target.closest("[data-cart-remove]");
  if (mas) cambiarCantidad(mas.dataset.cartPlus, 1);
  if (menos) cambiarCantidad(menos.dataset.cartMinus, -1);
  if (eliminar) {
    const carrito = leerCarrito().filter(item => item.clave !== eliminar.dataset.cartRemove);
    guardarCarrito(carrito);
    renderizarCarrito();
  }
}

function configurarCarrito() {
  document.querySelector("[data-open-cart]")?.addEventListener("click", abrirCarrito);
  document.querySelector("[data-close-cart]")?.addEventListener("click", cerrarCarrito);
  document.querySelector("[data-cart-backdrop]")?.addEventListener("click", cerrarCarrito);
  document.querySelector("[data-cart-drawer]")?.addEventListener("click", manejarControlesCarrito);
  document.querySelector("[data-cart-page]")?.addEventListener("click", manejarControlesCarrito);
}

function configurarCheckout() {
  document.querySelector("[data-checkout-whatsapp]")?.addEventListener("click", crearPedidoWhatsApp);
  document.querySelector("[data-special-request]")?.addEventListener("submit", enviarSolicitudColor);
}

function configurarFiltrosRol() {
  document.querySelectorAll("[data-role-filter]").forEach(boton => {
    boton.addEventListener("click", () => {
      const filtro = boton.dataset.roleFilter;
      document.querySelectorAll("[data-role-filter]").forEach(item => {
        item.classList.toggle("is-active", item === boton);
      });
      document.querySelectorAll("[data-status]").forEach(tarjeta => {
        tarjeta.hidden = filtro !== "todos" && tarjeta.dataset.status !== filtro;
      });
    });
  });
}

function configurarPeriodosRol() {
  document.querySelectorAll("[data-chart-period]").forEach(boton => {
    boton.addEventListener("click", () => {
      document.querySelectorAll("[data-chart-period]").forEach(item => {
        item.classList.toggle("is-active", item === boton);
      });
      const etiqueta = document.querySelector("[data-chart-period-label]");
      if (etiqueta) etiqueta.textContent = boton.textContent;
    });
  });
}

function configurarEfectoTilt() {
  const puedeInclinar = window.matchMedia("(hover: hover) and (pointer: fine)");
  if (!puedeInclinar.matches) return;

  document.querySelectorAll("[data-tilt]").forEach(tarjeta => {
    tarjeta.addEventListener("pointermove", evento => {
      const limites = tarjeta.getBoundingClientRect();
      const x = (evento.clientX - limites.left) / limites.width - 0.5;
      const y = (evento.clientY - limites.top) / limites.height - 0.5;
      tarjeta.style.setProperty("--tilt-x", `${-y * 5}deg`);
      tarjeta.style.setProperty("--tilt-y", `${x * 5}deg`);
    });
    tarjeta.addEventListener("pointerleave", () => {
      tarjeta.style.setProperty("--tilt-x", "0deg");
      tarjeta.style.setProperty("--tilt-y", "0deg");
    });
  });
}

function configurarAccionesDemo() {
  document.querySelectorAll("[data-demo-action]").forEach(boton => {
    boton.addEventListener("click", () => mostrarAviso(boton.dataset.demoAction));
  });
}

function crearPedidoWhatsApp() {
  if (!leerCarrito().length) {
    mostrarAviso("Agrega al menos una prenda antes de continuar.");
    return;
  }
  const referencia = document.querySelector("#referencia");
  if (!referencia?.value.trim()) {
    mostrarAviso("Ingresa los últimos 4 dígitos de referencia.");
    referencia?.focus();
    return;
  }
  if (!/^\d{4}$/.test(referencia.value)) {
    mostrarAviso("La referencia debe tener exactamente 4 dígitos.");
    return;
  }
  const entrega = document.querySelector('[name="entrega"]:checked')?.value || "Por coordinar";
  const pago = document.querySelector('[name="pago"]:checked')?.value || "Por coordinar";
  const items = leerCarrito().map(item => `${item.cantidad}x ${item.nombre} (${item.colorNombre})`).join(", ");
  const mensaje = `Hola, quiero confirmar un pedido en Bodyloveu. Prendas: ${items || "sin prendas"}. Entrega: ${entrega}. Pago: ${pago}. Referencia: ${referencia.value}.`;
  abrirWhatsApp(mensaje);
}

function enviarSolicitudColor(evento) {
  evento.preventDefault();
  const datos = new FormData(evento.currentTarget);
  const color = String(datos.get("color") || "").trim();
  if (!color) {
    mostrarAviso("Describe el color que deseas solicitar.");
    return;
  }
  const prenda = datos.get("prenda") || "Sin prenda específica";
  abrirWhatsApp(`Hola, quiero solicitar el color personalizado "${color}" para ${prenda}.`);
}

function abrirWhatsApp(mensaje) {
  window.open(`https://wa.me/${WHATSAPP_ASESORA}?text=${encodeURIComponent(mensaje)}`, "_blank", "noopener");
}

function configurarWhatsApp() {
  const boton = document.querySelector("[data-whatsapp-toggle]");
  const opciones = document.getElementById("whatsapp-options");
  if (!boton || !opciones) return;

  boton.addEventListener("click", () => {
    opciones.hidden = !opciones.hidden;
    boton.setAttribute("aria-expanded", String(!opciones.hidden));
  });
  opciones.addEventListener("click", evento => {
    const opcion = evento.target.closest("[data-whatsapp-message]");
    if (opcion) abrirWhatsApp(MENSAJES_WHATSAPP[opcion.dataset.whatsappMessage]);
  });
}

function iniciarTienda() {
  renderCatalogo();
  configurarWhatsApp();
  configurarCarrito();
  actualizarContadorCarrito();
  if (document.querySelector("[data-cart-page]")) renderizarCarrito();
  configurarCheckout();
  configurarFiltrosRol();
  configurarPeriodosRol();
  configurarEfectoTilt();
  configurarAccionesDemo();
}

document.addEventListener("DOMContentLoaded", iniciarTienda);
