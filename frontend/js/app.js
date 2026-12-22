const WHATSAPP_ASESORA = "584145550192";
const CLAVE_CARRITO = "bodyloveu_carrito";
let catalogoActual = typeof PRENDAS === "undefined" ? [] : PRENDAS;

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

const TONOS_PASTEL_HERO = {
  negro: "#F1EEF2",
  vinotinto: "#F2E9ED",
  rojo: "#FCE8EA",
  blanco: "#F7F1F5",
  verde_militar: "#EBF0E9",
  azul_rey: "#E6EEFC",
  marron: "#F3ECE7",
  beige: "#F5EFE9"
};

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

function formatoDinero(cantidad) {
  return cantidad.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function obtenerColor(id) {
  return COLORES.find(color => color.id === id);
}

function escaparHtml(valor) {
  return String(valor).replace(/[&<>"']/g, caracter => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[caracter]);
}

function renderCatalogo(prendas = catalogoActual) {
  const contenedor = document.getElementById("products-grid");
  if (!contenedor) return;

  catalogoActual = prendas;
  contenedor.innerHTML = prendas.map(prenda => {
    const coloresDisponibles = COLORES.filter(color => prenda.imagenes[color.id]);
    const colorPreferido = COLOR_INICIAL_POR_PRENDA[prenda.id];
    const colorInicial = coloresDisponibles.find(color => color.id === colorPreferido) || coloresDisponibles[0];
    if (!colorInicial) throw new Error(`La prenda ${prenda.id} no tiene imágenes disponibles.`);
    const opcionesColor = coloresDisponibles.map(color => `
      <button
        class="swatch"
        type="button"
        style="background-color:${color.hex}"
        aria-label="${color.nombre}"
        aria-pressed="${color.id === colorInicial.id}"
        title="${color.nombre}"
        data-product-color="${escaparHtml(prenda.id)}"
        data-color="${color.id}"></button>
    `).join("");

    return `
      <article class="product-card">
        <div class="product-image-wrap">
          <img class="product-image" src="${escaparHtml(prenda.imagenes[colorInicial.id])}" alt="${escaparHtml(prenda.nombre)} en color ${colorInicial.nombre}" data-product-image="${escaparHtml(prenda.id)}">
        </div>
        <div class="product-meta">
          <h3>${escaparHtml(prenda.nombre)}</h3>
        </div>
        <p class="product-price">$${formatoDinero(Number(prenda.precioDetal))}</p>
        <p class="color-caption">Elige tu color favorito: <span data-selected-color="${escaparHtml(prenda.id)}">${colorInicial.nombre}</span></p>
        <div class="swatches" aria-label="Colores disponibles">${opcionesColor}</div>
        <button class="button button-primary" type="button" data-add-cart="${escaparHtml(prenda.id)}">
          Añadir al carrito
        </button>
      </article>
    `;
  }).join("");

  contenedor.addEventListener("click", manejarCambioColor);
  contenedor.addEventListener("click", manejarAgregarAlCarrito);
}

async function cargarCatalogo() {
  if (!document.getElementById("products-grid")) return;
  if (!window.apiClient) {
    renderCatalogo();
    return;
  }

  try {
    const prendas = await window.apiClient.getPrendas();
    if (
      !Array.isArray(prendas)
      || prendas.length === 0
      || prendas.some(prenda =>
        !/^vestido_[0-9]{3}$/.test(prenda.id)
        || typeof prenda.nombre !== "string"
        || !Number.isFinite(Number(prenda.precioDetal))
        || !prenda.imagenes
        || typeof prenda.imagenes !== "object"
      )
    ) {
      throw new Error("La API no devolvió prendas disponibles.");
    }
    renderCatalogo(prendas);
  } catch (error) {
    console.error("No se pudo cargar el catálogo de la API:", error);
    renderCatalogo();
    mostrarAviso("API no disponible; se muestra el catálogo local.");
  }
}

function etiquetaEstadoPedido(estado) {
  const estados = {
    pendiente_pago: ["Pendiente de pago", "pendiente", "status-pending"],
    pagado_confirmado: ["Pagado / Confirmado", "confirmado", "status-confirmed"],
    rechazado: ["Rechazado", "cancelado", "status-warning"],
    cancelado: ["Cancelado", "cancelado", "status-warning"],
    incidencia_stock: ["Incidencia de stock", "incidencia", "status-warning"]
  };
  return estados[estado] || ["Estado desconocido", "incidencia", "status-warning"];
}

function renderPedidosPanel(pedidos) {
  const contenedor = document.querySelector('[data-role-page="asesora"] .role-grid');
  if (!contenedor) return;
  const conteos = { pendiente: 0, confirmado: 0, cancelado: 0, incidencia: 0 };

  if (!pedidos.length) {
    contenedor.innerHTML = '<p class="empty-state">No hay pedidos registrados.</p>';
  } else {
    contenedor.innerHTML = pedidos.map(pedido => {
      const [estadoNombre, estadoFiltro, claseEstado] = etiquetaEstadoPedido(pedido.estado);
      conteos[estadoFiltro] += 1;
      const items = (Array.isArray(pedido.items) ? pedido.items : []).map(item =>
        `<li>${escaparHtml(item.prenda)} · ${escaparHtml(item.color)} · ${Number(item.cantidad)} unidades</li>`
      ).join("");
      const accion = pedido.estado === "pendiente_pago"
        ? `<div class="card-actions">
             <button class="button button-primary" type="button" data-api-order-status="pagado_confirmado" data-order-id="${escaparHtml(pedido.id)}">Confirmar pago y descontar stock</button>
             <button class="button button-outline" type="button" data-api-order-status="rechazado" data-order-id="${escaparHtml(pedido.id)}">Rechazar pago</button>
           </div>`
        : "";
      return `
        <article class="order-card" data-status="${estadoFiltro}">
          <div class="order-card-head">
            <div><span class="status-badge ${claseEstado}">${estadoNombre}</span><h2>Pedido #${escaparHtml(pedido.numero)}</h2></div>
            <strong>$${formatoDinero(Number(pedido.subtotal))}</strong>
          </div>
          <p>Cliente · ${escaparHtml(pedido.cliente)}</p>
          <ul>${items}</ul>
          <dl><div><dt>Entrega</dt><dd>${escaparHtml(pedido.entrega)}</dd></div>
              <div><dt>Pago</dt><dd>${escaparHtml(pedido.metodoPago)} · ref. ${escaparHtml(pedido.referencia)}</dd></div></dl>
          ${accion}
        </article>
      `;
    }).join("");
  }

  const metricas = document.querySelectorAll(".role-metrics article strong");
  [conteos.pendiente, conteos.confirmado, conteos.cancelado, conteos.incidencia]
    .forEach((cantidad, indice) => {
      if (metricas[indice]) metricas[indice].textContent = String(cantidad);
    });
}

async function cargarPedidosPanel() {
  const contenedor = document.querySelector('[data-role-page="asesora"] .role-grid');
  if (!contenedor || !localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token")) return;
  try {
    const pedidos = await window.apiClient.getOrders();
    if (!Array.isArray(pedidos)) throw new Error("La API devolvió una lista de pedidos inválida.");
    renderPedidosPanel(pedidos);
  } catch (error) {
    console.error("No se pudieron cargar los pedidos:", error);
    contenedor.innerHTML = '<p class="empty-state">No se pudieron cargar los pedidos. Inténtalo de nuevo más tarde.</p>';
    mostrarAviso(error.message || "No se pudieron cargar los pedidos.");
  }
}

function configurarAccionesPedidos() {
  const contenedor = document.querySelector('[data-role-page="asesora"] .role-grid');
  if (!contenedor) return;
  contenedor.addEventListener("click", async evento => {
    const boton = evento.target.closest("[data-api-order-status]");
    if (!boton) return;
    boton.disabled = true;
    try {
      await window.apiClient.updateOrderStatus(boton.dataset.orderId, boton.dataset.apiOrderStatus);
      await cargarPedidosPanel();
      mostrarAviso("El estado del pedido fue actualizado.");
    } catch (error) {
      console.error("No se pudo actualizar el pedido:", error);
      boton.disabled = false;
      if (error.status === 409) await cargarPedidosPanel();
      mostrarAviso(error.message || "No se pudo actualizar el pedido.");
    }
  });
}

function cambiarImagenConTransicion(imagen, ruta) {
  window.clearTimeout(imagen.temporizadorColor);
  imagen.classList.add("is-changing");
  imagen.temporizadorColor = window.setTimeout(() => {
    imagen.src = ruta;
    imagen.classList.remove("is-changing");
  }, 100);
}

function configurarHeroDestacado() {
  const hero = document.querySelector("[data-featured-product]");
  if (!hero) return;

  const prenda = catalogoActual.find(item => item.id === "vestido_003");
  if (!prenda || !prenda.imagenes || !prenda.imagenes.rojo) {
    throw new Error("No se encontró la imagen roja de Vestido 003 para el Hero.");
  }

  const colores = COLORES.filter(color => prenda.imagenes[color.id]);
  const existencias = prenda.existencias && typeof prenda.existencias === "object"
    ? prenda.existencias
    : {};
  const swatches = hero.querySelector("[data-hero-swatches]");
  const imagen = hero.querySelector("[data-hero-image]");
  const colorName = hero.querySelector("[data-hero-color-name]");
  const colorStock = hero.querySelector("[data-hero-color-stock]");

  swatches.innerHTML = colores.map(color => {
    const stockConocido = Object.prototype.hasOwnProperty.call(existencias, color.id)
      && existencias[color.id] !== null
      && existencias[color.id] !== ""
      && Number.isFinite(Number(existencias[color.id]));
    const sinStock = stockConocido && Number(existencias[color.id]) <= 0;
    return `
      <button
        class="hero-swatch"
        type="button"
        style="background-color:${color.hex}"
        aria-label="${color.nombre}${sinStock ? " (sin stock)" : ""}"
        aria-pressed="${color.id === "rojo"}"
        title="${color.nombre}${sinStock ? " · Sin stock" : ""}"
        data-hero-color="${color.id}"
        ${sinStock ? "disabled" : ""}></button>
    `;
  }).join("");

  function seleccionarColor(colorId) {
    const color = colores.find(item => item.id === colorId);
    if (!color) throw new Error(`No se encontró el color ${colorId} para Vestido 003.`);
    const tonoPastel = TONOS_PASTEL_HERO[color.id];
    if (!tonoPastel) throw new Error(`No se encontró el tono pastel para ${color.nombre}.`);
    imagen.src = prenda.imagenes[color.id];
    imagen.alt = `${prenda.nombre} en color ${color.nombre}`;
    hero.style.setProperty("--hero-tone", tonoPastel);
    colorName.textContent = color.nombre;
    if (Object.prototype.hasOwnProperty.call(existencias, color.id)
      && existencias[color.id] !== null
      && existencias[color.id] !== ""
      && Number.isFinite(Number(existencias[color.id]))) {
      colorStock.textContent = `Stock: ${Number(existencias[color.id])}`;
    } else {
      colorStock.textContent = "Stock: no disponible";
    }
    swatches.querySelectorAll("[data-hero-color]").forEach(boton => {
      boton.setAttribute("aria-pressed", String(boton.dataset.heroColor === color.id));
    });
  }

  seleccionarColor("rojo");

  hero.addEventListener("click", evento => {
    const swatch = evento.target.closest("[data-hero-color]");
    if (swatch && !swatch.disabled) {
      seleccionarColor(swatch.dataset.heroColor);
      return;
    }

    const flecha = evento.target.closest("[data-hero-step]");
    if (!flecha) return;
    const disponibles = colores.filter(color => {
      if (!Object.prototype.hasOwnProperty.call(existencias, color.id)) return true;
      const stock = existencias[color.id];
      return stock === null || stock === "" || !Number.isFinite(Number(stock)) || Number(stock) > 0;
    });
    const colorActual = colores.find(color => prenda.imagenes[color.id] === imagen.getAttribute("src"))
      || colores.find(color => color.id === "rojo");
    const indiceActual = colores.findIndex(color => color.id === colorActual.id);
    const paso = Number(flecha.dataset.heroStep);
    for (let desplazamiento = 1; desplazamiento <= colores.length; desplazamiento += 1) {
      const siguiente = (indiceActual + paso * desplazamiento + colores.length) % colores.length;
      const candidato = colores[siguiente];
      if (!disponibles.length || disponibles.some(color => color.id === candidato.id)) {
        seleccionarColor(candidato.id);
        break;
      }
    }
  });

  seleccionarColor("rojo");
}

function manejarCambioColor(evento) {
  const botonColor = evento.target.closest("[data-product-color]");
  if (!botonColor) return;

  const prenda = catalogoActual.find(item => item.id === botonColor.dataset.productColor);
  const color = obtenerColor(botonColor.dataset.color);
  if (!prenda || !color || !prenda.imagenes[color.id]) return;
  const imagen = document.querySelector(`[data-product-image="${prenda.id}"]`);
  cambiarImagenConTransicion(imagen, prenda.imagenes[color.id]);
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

function clearCart() {
  guardarCarrito([]);
  if (typeof renderizarCarrito === "function") renderizarCarrito();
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

  const prenda = catalogoActual.find(item => item.id === boton.dataset.addCart);
  if (!prenda) return;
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
    imagen: prenda.imagenes[color.id],
    precio: Number(prenda.precioDetal),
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
      <img class="cart-item-image" src="${escaparHtml(item.imagen)}" alt="${escaparHtml(item.nombre)}">
      <div class="cart-item-content">
        <h3 class="cart-item-title">${escaparHtml(item.nombre)}</h3>
        <p class="cart-item-price">${escaparHtml(item.colorNombre)} · $${formatoDinero(Number(item.precio))}</p>
        <p class="cart-item-subtotal">Subtotal: $${formatoDinero(item.precio * item.cantidad)}</p>
        <div class="cart-item-controls">
          <div class="quantity-control" aria-label="Cantidad">
            <button type="button" data-cart-minus="${escaparHtml(item.clave)}" aria-label="Restar">−</button>
            <span>${item.cantidad}</span>
            <button type="button" data-cart-plus="${escaparHtml(item.clave)}" aria-label="Sumar">+</button>
          </div>
          <button class="remove-item" type="button" data-cart-remove="${escaparHtml(item.clave)}" aria-label="Quitar ${escaparHtml(item.nombre)}" title="Quitar">×</button>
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

async function crearPedidoWhatsApp() {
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
  const carrito = leerCarrito();
  const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
  if (token && window.apiClient) {
    try {
      const resultado = await window.apiClient.createOrder({
        items: carrito.map(item => ({
          prenda: item.prendaId,
          color: item.colorId,
          cantidad: item.cantidad,
        })),
        entrega,
        metodo_pago: pago.toLowerCase().includes("binance") ? "binance" : "pago_movil",
        referencia_ultimos4: referencia.value,
      });
      clearCart();
      mostrarAviso(`Pedido ${resultado.pedido.numero} registrado. Estado: pendiente de pago.`);
    } catch (error) {
      console.error("No se pudo registrar el pedido:", error);
      mostrarAviso(error.message || "No se pudo registrar el pedido en el servidor.");
    }
    return;
  }

  const items = carrito.map(item => `${item.cantidad}x ${item.nombre} (${item.colorNombre})`).join(", ");
  const mensaje = `Hola, quiero confirmar un pedido en Bodyloveu. Prendas: ${items || "sin prendas"}. Entrega: ${entrega}. Pago: ${pago}. Referencia: ${referencia.value}.`;
  abrirWhatsApp(mensaje);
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

async function configurarPrecioBCV() {
  const etiqueta = document.querySelector("[data-hero-bcv]");
  if (!etiqueta || !window.apiClient) return;

  try {
    const tasa = await window.apiClient.getBcvRate();
    const valor = Number(tasa?.tasa);
    if (!Number.isFinite(valor) || valor <= 0) throw new Error("La tasa BCV no es válida.");
    etiqueta.textContent = `Bs ${new Intl.NumberFormat("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(15 * valor)}`;
  } catch (error) {
    console.warn("No se pudo actualizar la conversión BCV del Hero:", error);
  }
}

async function iniciarTienda() {
  await cargarCatalogo();
  configurarHeroDestacado();
  configurarPrecioBCV();
  await cargarPedidosPanel();
  configurarWhatsApp();
  configurarCarrito();
  actualizarContadorCarrito();
  if (document.querySelector("[data-cart-page]")) renderizarCarrito();
  configurarCheckout();
  configurarFiltrosRol();
  configurarPeriodosRol();
  configurarEfectoTilt();
  configurarAccionesDemo();
  configurarAccionesPedidos();
}

document.addEventListener("DOMContentLoaded", iniciarTienda);
