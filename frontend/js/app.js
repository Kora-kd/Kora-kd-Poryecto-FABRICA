const WHATSAPP_ASESORA = "584145550192";
const CLAVE_CARRITO = "bodyloveu_carrito";
let catalogoActual = typeof PRENDAS === "undefined" ? [] : PRENDAS;

// Solo para el catálogo de respaldo: con la API, los colores vienen de cada variante.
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

const TEMAS_HERO = {
  negro: { bg: "#E6E1DF", archTop: "#F6F3F2", archBottom: "#D7D0CD" },
  vinotinto: { bg: "#EAD5DC", archTop: "#F6EBEE", archBottom: "#DCBCC7" },
  rojo: { bg: "#F2D4D8", archTop: "#FAECEE", archBottom: "#E6BCC2" },
  blanco: { bg: "#EDE9E4", archTop: "#FFFFFF", archBottom: "#DDD6CE" },
  verde_militar: { bg: "#D5E5DE", archTop: "#EAF3EF", archBottom: "#BCD5CA" },
  azul_rey: { bg: "#D4DFF0", archTop: "#EBF1FA", archBottom: "#BACBE5" },
  marron: { bg: "#E6D8CE", archTop: "#F5EDE8", archBottom: "#D3BEAF" },
  beige: { bg: "#EEE0D4", archTop: "#F9F2EC", archBottom: "#DEC8B5" }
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

const urlImagen = ruta => (window.resolverImagen ? window.resolverImagen(ruta) : ruta);
const nombreTalla = talla => (talla === "UNICA" ? "Única" : talla);

/** Variantes a la venta. El catálogo de respaldo no las trae y se deducen de sus imágenes. */
function variantesDe(prenda) {
  return prenda.variantes || COLORES.filter(color => prenda.imagenes[color.id]).map(color => ({
    id: null,
    nombre: color.nombre,
    color: color.id,
    hex: color.hex,
    imagen: prenda.imagenes[color.id],
    predeterminada: color.id === prenda.colorInicial,
    tallas: null,
  }));
}

function varianteInicial(prenda) {
  const variantes = variantesDe(prenda);
  return variantes.find(v => v.predeterminada) || variantes.find(v => existenciasDe(v) > 0) || variantes[0];
}

/** Fondo de la muestra: un tono, o franjas si la variante combina colores en varias capas. */
function fondoMuestra({ hex, tonos }) {
  if (!tonos || tonos.length < 2) return `background-color:${hex}`;
  const paso = 100 / tonos.length;
  return `background:linear-gradient(135deg, ${tonos.map((tono, i) => `${tono} ${i * paso}% ${(i + 1) * paso}%`).join(", ")})`;
}

/** Existencias de una talla, o de todas si no se indica. null = sin dato (catálogo de respaldo). */
function existenciasDe(variante, talla = null) {
  if (!variante.tallas) return null;
  return talla === null
    ? Object.values(variante.tallas).reduce((total, stock) => total + Number(stock), 0)
    : Number(variante.tallas[talla] || 0);
}

function disponibilidad(prenda, variante, talla = null) {
  const stock = existenciasDe(variante, talla);
  if (stock === null) return { comprable: true, texto: "" };
  if (stock > 0) return { comprable: true, texto: stock <= 3 ? `Quedan ${stock}` : "Disponible" };
  return prenda.permiteEncargo ? { comprable: true, texto: "Por encargo" } : { comprable: false, texto: "Agotado" };
}

/** Primera talla con existencias, o la primera de la lista. */
function tallaInicial(prenda, variante) {
  const tallas = prenda.tallas || [];
  return tallas.find(t => existenciasDe(variante, t) > 0) || tallas[0] || null;
}

function opcionesTalla(prenda, variante, elegida) {
  return (prenda.tallas || []).map(talla => {
    const { comprable, texto } = disponibilidad(prenda, variante, talla);
    return `<option value="${escaparHtml(talla)}" ${talla === elegida ? "selected" : ""} ${comprable ? "" : "disabled"}>${escaparHtml(nombreTalla(talla))}${comprable ? "" : ` · ${texto}`}</option>`;
  }).join("");
}

/** Sin `data-add-cart` ningún otro módulo puede reactivar un botón agotado. */
function ajustarBotonCompra(boton, prenda, comprable, texto = "Agotado") {
  boton.disabled = !comprable;
  boton.toggleAttribute("data-add-cart", comprable);
  if (comprable) boton.dataset.addCart = prenda.id;
  boton.textContent = comprable ? "Añadir al carrito" : texto;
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

  catalogoActual = prendas.filter(prenda => variantesDe(prenda).length);
  contenedor.innerHTML = catalogoActual.map(prenda => {
    const inicial = varianteInicial(prenda);
    const enlace = `producto.html?codigo=${encodeURIComponent(prenda.id)}`;
    const opcionesColor = variantesDe(prenda).map((variante, indice) => `
      <button
        class="swatch"
        type="button"
        style="${escaparHtml(fondoMuestra(variante))}"
        aria-label="${escaparHtml(variante.nombre)}"
        aria-pressed="${variante.color === inicial.color && variante.id === inicial.id}"
        title="${escaparHtml(variante.nombre)}"
        data-variante="${indice}"></button>
    `).join("");
    return `
      <article class="product-card" data-prenda="${escaparHtml(prenda.id)}">
        <a class="product-image-wrap" href="${enlace}">
          <img class="product-image" src="${escaparHtml(urlImagen(inicial.miniatura || inicial.imagen))}" alt="${escaparHtml(prenda.nombre)} en color ${escaparHtml(inicial.nombre)}" loading="lazy">
        </a>
        <div class="product-meta">
          <h3><a href="${enlace}">${escaparHtml(prenda.nombre)}</a></h3>
        </div>
        <p class="product-price">$${formatoDinero(Number(prenda.precioDetal))}</p>
        <p class="color-caption">Elige tu color favorito: <span data-nombre-color>${escaparHtml(inicial.nombre)}</span></p>
        <div class="swatches" aria-label="Colores disponibles">${opcionesColor}</div>
        ${(prenda.tallas || []).length > 1 ? '<label class="card-size">Talla <select data-talla></select></label>' : ""}
        <p class="card-stock" data-stock-texto></p>
        <button class="button button-primary" type="button" data-comprar>Añadir al carrito</button>
      </article>
    `;
  }).join("");
  contenedor.querySelectorAll("[data-prenda]").forEach(tarjeta => mostrarVarianteEnTarjeta(tarjeta));
}

/** Prenda, variante y talla elegidas en una tarjeta del catálogo. */
function eleccionDeTarjeta(tarjeta) {
  const prenda = catalogoActual.find(item => item.id === tarjeta.dataset.prenda);
  const pulsada = tarjeta.querySelector('[data-variante][aria-pressed="true"]');
  const variante = variantesDe(prenda)[Number(pulsada.dataset.variante)];
  const talla = tarjeta.querySelector("[data-talla]")?.value || tallaInicial(prenda, variante);
  return { prenda, variante, talla };
}

function mostrarVarianteEnTarjeta(tarjeta) {
  const { prenda, variante, talla: previa } = eleccionDeTarjeta(tarjeta);
  const selector = tarjeta.querySelector("[data-talla]");
  const talla = previa && disponibilidad(prenda, variante, previa).comprable ? previa : tallaInicial(prenda, variante);
  if (selector) selector.innerHTML = opcionesTalla(prenda, variante, talla);
  const { comprable, texto } = disponibilidad(prenda, variante, talla);
  tarjeta.querySelector("[data-stock-texto]").textContent = texto;
  ajustarBotonCompra(tarjeta.querySelector("[data-comprar]"), prenda, comprable);
}

function configurarCatalogo() {
  const contenedor = document.getElementById("products-grid");
  if (!contenedor) return;
  contenedor.addEventListener("click", evento => {
    const tarjeta = evento.target.closest("[data-prenda]");
    if (!tarjeta) return;
    const muestra = evento.target.closest("[data-variante]");
    if (muestra) {
      tarjeta.querySelectorAll("[data-variante]").forEach(boton => boton.setAttribute("aria-pressed", String(boton === muestra)));
      const { prenda, variante } = eleccionDeTarjeta(tarjeta);
      const imagen = tarjeta.querySelector(".product-image");
      cambiarImagenConTransicion(imagen, urlImagen(variante.miniatura || variante.imagen));
      imagen.alt = `${prenda.nombre} en color ${variante.nombre}`;
      tarjeta.querySelector("[data-nombre-color]").textContent = variante.nombre;
      mostrarVarianteEnTarjeta(tarjeta);
    } else if (evento.target.closest("[data-add-cart]")) {
      const { prenda, variante, talla } = eleccionDeTarjeta(tarjeta);
      agregarAlCarrito(prenda, variante, talla);
    }
  });
  contenedor.addEventListener("change", evento => {
    if (evento.target.matches("[data-talla]")) mostrarVarianteEnTarjeta(evento.target.closest("[data-prenda]"));
  });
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
        !/^[a-z0-9_]{3,30}$/i.test(prenda.id)
        || typeof prenda.nombre !== "string"
        || !Number.isFinite(Number(prenda.precioDetal))
        || !Array.isArray(prenda.variantes)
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

function contenedorPedidosPanel() {
  return document.querySelector("[data-orders-panel]")
    || document.querySelector('[data-role-page="asesora"] .role-grid')
    || document.querySelector('[data-role-page="administrador"] .role-grid');
}

function renderPedidosPanel(pedidos) {
  const contenedor = contenedorPedidosPanel();
  if (!contenedor) return;
  const conteos = { pendiente: 0, confirmado: 0, cancelado: 0, incidencia: 0 };

  if (!pedidos.length) {
    contenedor.innerHTML = '<p class="empty-state">No hay pedidos registrados.</p>';
  } else {
    contenedor.innerHTML = pedidos.map(pedido => {
      const [estadoNombre, estadoFiltro, claseEstado] = etiquetaEstadoPedido(pedido.estado);
      conteos[estadoFiltro] += 1;
      const items = (Array.isArray(pedido.items) ? pedido.items : []).map(item =>
        `<li>${escaparHtml(item.prenda)} · ${escaparHtml(describirVariante(item.color, item.talla))} · ${Number(item.cantidad)} unidades</li>`
      ).join("");
      let accion = "";
      if (pedido.estado === "pendiente_pago") {
        accion = `<div class="card-actions">
             <button class="button button-primary" type="button" data-api-order-status="pagado_confirmado" data-order-id="${escaparHtml(pedido.id)}">Confirmar pago y descontar stock</button>
             <button class="button button-outline" type="button" data-api-order-status="rechazado" data-order-id="${escaparHtml(pedido.id)}">Rechazar pago</button>
           </div>`;
      } else if (pedido.estado === "pagado_confirmado") {
        accion = pedido.numeroNota
          ? `<div class="card-actions"><a class="button button-outline" href="nota-entrega.html?numero=${encodeURIComponent(pedido.numeroNota)}">Ver nota ${escaparHtml(pedido.numeroNota)}</a></div>`
          : `<div class="card-actions"><button class="button button-outline" type="button" data-api-emit-note="${escaparHtml(pedido.id)}">Emitir nota de entrega</button></div>`;
      }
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
  const contenedor = contenedorPedidosPanel();
  if (!contenedor || !localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token")) return;
  const sesion = window.authListo ? await window.authListo : null;
  if (sesion && window.bodyloveuRoles && !window.bodyloveuRoles.coincideRol(sesion.rolBase || sesion.rol, ["administrador", "root"])) {
    return;
  }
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
  const contenedor = contenedorPedidosPanel();
  if (!contenedor) return;
  contenedor.addEventListener("click", async evento => {
    const botonNota = evento.target.closest("[data-api-emit-note]");
    if (botonNota) {
      botonNota.disabled = true;
      try {
        const nota = await window.apiClient.createDeliveryNote(Number(botonNota.dataset.apiEmitNote));
        await cargarPedidosPanel();
        mostrarAviso(`Nota de entrega ${nota.numero} emitida.`);
      } catch (error) {
        console.error("No se pudo emitir la nota de entrega:", error);
        botonNota.disabled = false;
        mostrarAviso(error.message || "No se pudo emitir la nota de entrega.");
      }
      return;
    }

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

function temaPastelHero(variante) {
  const definido = TEMAS_HERO[variante.color];
  if (definido) return definido;

  const hex = /^#[0-9a-f]{6}$/i.test(variante.hex || "") ? variante.hex : "#B90F0F";
  const mezclar = intensidad => `#${[1, 3, 5].map(inicio => {
    const canal = Number.parseInt(hex.slice(inicio, inicio + 2), 16);
    return Math.round(255 - (255 - canal) * intensidad).toString(16).padStart(2, "0");
  }).join("")}`;
  return {
    bg: mezclar(0.18),
    archTop: mezclar(0.05),
    archBottom: mezclar(0.28)
  };
}

function configurarHeroDestacado() {
  const hero = document.querySelector("[data-featured-product]");
  const prenda = catalogoActual.find(item => item.destacada) || catalogoActual[0];
  if (!hero || !prenda) return;

  const variantes = variantesDe(prenda);
  const swatches = hero.querySelector("[data-hero-swatches]");
  const imagen = hero.querySelector("[data-hero-image]");
  const comprables = variantes.map(variante => disponibilidad(prenda, variante).comprable);
  const heroSection = hero.closest(".hero-featured");
  let actual = variantes.findIndex(variante => variante.color === imagen.dataset.heroColor);
  if (actual < 0) actual = variantes.findIndex(variante => variante.imagen === imagen.getAttribute("src"));
  if (actual < 0) {
    const inicial = varianteInicial(prenda);
    actual = Math.max(0, variantes.findIndex(variante => variante.color === inicial.color && variante.id === inicial.id));
  }

  hero.querySelector(".hero-product-controls").setAttribute("aria-label", `Colores de ${prenda.nombre}`);
  document.querySelector("[data-hero-price]").textContent = `$${Number(prenda.precioDetal).toFixed(2)} USD`;
  swatches.innerHTML = variantes.map((variante, indice) => {
    const aviso = comprables[indice] ? "" : " (agotado)";
    return `<button class="hero-swatch" type="button" style="${escaparHtml(fondoMuestra(variante))}"
      aria-label="${escaparHtml(variante.nombre)}${aviso}" title="${escaparHtml(variante.nombre)}${aviso}"
      data-hero-color="${indice}" ${comprables[indice] ? "" : "disabled"}></button>`;
  }).join("");

  function seleccionar(indice) {
    actual = indice;
    const variante = variantes[indice];
    const rutaOriginal = urlImagen(variante.imagen);
    const rutaFuente = String(variante.imagen || "").replace(/\\/g, "/");
    const archivo = rutaFuente.split("/").pop();
    const esHeroLocal = prenda.id === "vestido_003"
      && rutaFuente.includes("/colores/")
      && /^vestido-003-[a-z0-9-]+\.png$/i.test(archivo);
    const rutaHero = esHeroLocal ? `img/hero/${archivo}` : rutaOriginal;
    const rutasFallback = [...new Set([
      rutaOriginal !== rutaHero ? rutaOriginal : null,
      prenda.id === "vestido_003" && rutaHero !== "img/hero/vestido-003-rojo.png"
        ? "img/hero/vestido-003-rojo.png"
        : null
    ].filter(Boolean))];
    let indiceFallback = 0;
    imagen.onerror = () => {
      if (indiceFallback >= rutasFallback.length) {
        imagen.onerror = null;
        return;
      }
      imagen.src = rutasFallback[indiceFallback];
      indiceFallback += 1;
    };
    imagen.dataset.heroColor = variante.color;
    imagen.src = rutaHero;
    imagen.alt = `${prenda.nombre} en color ${variante.nombre}`;
    const tema = temaPastelHero(variante);
    heroSection.style.setProperty("--hero-bg", tema.bg);
    heroSection.style.setProperty("--hero-arch-top", tema.archTop);
    heroSection.style.setProperty("--hero-arch-bottom", tema.archBottom);
    swatches.querySelectorAll("[data-hero-color]").forEach((boton, i) => boton.setAttribute("aria-pressed", String(i === indice)));
  }

  seleccionar(actual);
  hero.addEventListener("click", evento => {
    const swatch = evento.target.closest("[data-hero-color]");
    if (swatch) seleccionar(Number(swatch.dataset.heroColor));
    const flecha = evento.target.closest("[data-hero-step]");
    if (!flecha) return;
    const paso = Number(flecha.dataset.heroStep);
    for (let i = 1; i <= variantes.length; i += 1) {
      const siguiente = (actual + paso * i + variantes.length * i) % variantes.length;
      if (comprables[siguiente] || !comprables.includes(true)) {
        seleccionar(siguiente);
        break;
      }
    }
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

function agregarAlCarrito(prenda, variante, talla) {
  const carrito = leerCarrito();
  const stock = existenciasDe(variante, talla);
  // Por encargo no hay tope; el servidor vuelve a comprobarlo al hacer el pedido.
  const maximo = stock === null || prenda.permiteEncargo ? null : stock;
  const clave = [prenda.id, variante.id || variante.color, talla].filter(Boolean).join("-");
  const existente = carrito.find(item => item.clave === clave);
  if (maximo !== null && (existente?.cantidad || 0) >= maximo) {
    mostrarAviso(`Solo hay ${maximo} en existencia de ${prenda.nombre} en ${variante.nombre}.`);
    return;
  }
  if (existente) {
    Object.assign(existente, {
      cantidad: existente.cantidad + 1,
      maximo,
      idPrendaColor: variante.id_prenda_color ?? existente.idPrendaColor ?? null,
      minimoMayorN: Number(prenda.minimoMayorN ?? prenda.minimo_mayor_n ?? existente.minimoMayorN ?? 6),
      precioMayor: Number(prenda.precioMayor ?? prenda.precio_mayor ?? existente.precioMayor ?? prenda.precioDetal),
    });
  } else carrito.push({
    clave,
    prendaId: prenda.id,
    idPrendaColor: variante.id_prenda_color ?? null,
    varianteId: variante.id,
    talla,
    nombre: prenda.nombre,
    colorId: variante.color,
    colorNombre: variante.nombre,
    imagen: variante.miniatura || variante.imagen,
    precio: Number(prenda.precioDetal),
    precioMayor: Number(prenda.precioMayor ?? prenda.precio_mayor ?? prenda.precioDetal),
    minimoMayorN: Number(prenda.minimoMayorN ?? prenda.minimo_mayor_n ?? 6),
    maximo,
    cantidad: 1
  });
  guardarCarrito(carrito);
  mostrarAviso(`${prenda.nombre} en ${variante.nombre} fue añadido al carrito.`);
}

/** Color y, si la prenda tiene varias, talla de una línea del carrito o de un pedido. */
function describirVariante(color, talla) {
  return talla && talla !== "UNICA" ? `${color} · Talla ${talla}` : color;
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
      <img class="cart-item-image" src="${escaparHtml(urlImagen(item.imagen))}" alt="${escaparHtml(item.nombre)}">
      <div class="cart-item-content">
        <h3 class="cart-item-title">${escaparHtml(item.nombre)}</h3>
        <p class="cart-item-price">${escaparHtml(describirVariante(item.colorNombre, item.talla))} · $${formatoDinero(Number(item.precio))}</p>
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
  const porPrenda = new Map();
  for (const item of carrito) {
    const actual = porPrenda.get(item.prendaId) || {
      unidades: 0,
      minimo: Number(item.minimoMayorN) || 6,
    };
    actual.unidades += Number(item.cantidad || 0);
    const prendaCatalogo = catalogoActual.find(p => p.id === item.prendaId);
    if (prendaCatalogo?.minimoMayorN) actual.minimo = Number(prendaCatalogo.minimoMayorN);
    porPrenda.set(item.prendaId, actual);
  }
  const grupos = [...porPrenda.values()];
  const aplicaMayor = grupos.some(grupo => grupo.unidades >= grupo.minimo);
  const minimoReferencia = grupos.length ? Math.min(...grupos.map(grupo => grupo.minimo)) : 6;
  indicador.querySelector("span").textContent = aplicaMayor ? "Modalidad Mayor aplicada" : "Modalidad Detal";
  indicador.querySelector("small").textContent = aplicaMayor
    ? "Alcanzaste el mínimo mayorista por prenda configurado en el catálogo."
    : `El precio mayorista se activa automáticamente al alcanzar el mínimo por prenda (desde ${minimoReferencia} unidades).`;
}

function cambiarCantidad(clave, cambio) {
  const carrito = leerCarrito();
  const item = carrito.find(producto => producto.clave === clave);
  if (!item) return;
  if (cambio > 0 && Number.isInteger(item.maximo) && item.cantidad >= item.maximo) {
    mostrarAviso(`Solo hay ${item.maximo} en existencia.`);
    return;
  }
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
        items: carrito.map(item => (item.idPrendaColor
          ? { id_prenda_color: item.idPrendaColor, cantidad: item.cantidad }
          : { prenda: item.prendaId, color: item.colorId, cantidad: item.cantidad })),
        entrega,
        metodo_pago: pago.toLowerCase().includes("binance") ? "binance" : "pago_movil",
        referencia_pago: referencia.value,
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

  const items = carrito.map(item => `${item.cantidad}x ${item.nombre} (${describirVariante(item.colorNombre, item.talla)})`).join(", ");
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
    const precio = Number((catalogoActual.find(item => item.destacada) || catalogoActual[0])?.precioDetal);
    if (!(valor > 0) || !(precio > 0)) throw new Error("La tasa BCV no es válida.");
    etiqueta.textContent = `Bs ${new Intl.NumberFormat("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(precio * valor)}`;
  } catch (error) {
    console.warn("No se pudo actualizar la conversión BCV del Hero:", error);
  }
}

async function iniciarTienda() {
  await cargarCatalogo();
  document.dispatchEvent(new CustomEvent("catalogo-listo", { detail: catalogoActual }));
  configurarCatalogo();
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
