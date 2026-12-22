/** Detalle de una prenda: galería, colores por capa, talla y compra. */
(() => {
  "use strict";

  let prenda;
  let variante;     // Variante a la venta; null si la combinación es solo una vista previa.
  let seleccion;    // { idCapa: codigoColor }
  let talla;
  let consulta;
  const $ = dato => document.querySelector(`[data-${dato}]`);

  const firma = capas => Object.entries(capas).map(par => par.join(":")).sort().join(",");
  const capaDe = id => prenda.capas.find(c => c.id === id);
  /** Variantes que no se pueden armar con las capas públicas (por ejemplo, las del catálogo anterior). */
  const esSuelta = v => !Object.keys(v.capas || {}).length
    || Object.entries(v.capas).some(([capa, color]) => !capaDe(capa)?.colores.some(c => c.id === color));

  async function cargar(codigo) {
    try {
      return await window.apiClient.getPrenda(codigo);
    } catch (error) {
      const local = !error.status && PRENDAS.find(item => item.id === codigo);
      if (!local) throw error;
      console.error("Se muestra la prenda del catálogo local:", error);
      return { ...local, variantes: variantesDe(local), capas: [] };
    }
  }

  function muestra(opcion, atributos, pulsada) {
    return `<button class="swatch" type="button" style="${escaparHtml(fondoMuestra(opcion))}" title="${escaparHtml(opcion.nombre)}"
      aria-label="${escaparHtml(opcion.nombre)}" aria-pressed="${pulsada}" ${atributos}></button>`;
  }

  function dibujar() {
    const sueltas = prenda.variantes.filter(esSuelta);
    // "Original" solo se ofrece si alguna variante deja esa capa sin colorear.
    const conOriginal = capa => prenda.capas.length > 1 && prenda.variantes.some(v => !esSuelta(v) && !v.capas[capa.id]);
    $("detalle").innerHTML = `
      <div class="detalle">
        <div class="detalle-galeria">
          <div class="detalle-foto"><img data-foto alt=""></div>
          <div class="detalle-miniaturas" data-miniaturas></div>
        </div>
        <div class="detalle-datos">
          <h1>${escaparHtml(prenda.nombre)}</h1>
          <p class="product-price">$${formatoDinero(Number(prenda.precioDetal))}</p>
          ${prenda.descripcion ? `<p class="detalle-descripcion">${escaparHtml(prenda.descripcion)}</p>` : ""}
          ${prenda.capas.map(capa => `
            <fieldset class="detalle-opcion"><legend>${escaparHtml(capa.nombre)}: <span data-elegido="${escaparHtml(capa.id)}"></span></legend>
              <div class="swatches">
                ${conOriginal(capa) ? `<button class="detalle-original" type="button" data-capa="${escaparHtml(capa.id)}" data-color="">Original</button>` : ""}
                ${capa.colores.map(c => muestra(c, `data-capa="${escaparHtml(capa.id)}" data-color="${escaparHtml(c.id)}"`, false)).join("")}
              </div></fieldset>`).join("")}
          ${sueltas.length ? `<fieldset class="detalle-opcion"><legend>${prenda.capas.length ? "También disponible en" : "Color"}: <span data-elegido-suelta></span></legend>
            <div class="swatches">${sueltas.map(v => muestra(v, `data-suelta="${prenda.variantes.indexOf(v)}"`, false)).join("")}</div></fieldset>` : ""}
          <fieldset class="detalle-opcion" data-tallas></fieldset>
          <p class="detalle-estado" data-estado role="status"></p>
          <button class="button button-primary button-full" type="button" data-comprar>Añadir al carrito</button>
          <button class="button button-outline button-full" type="button" data-consultar hidden>Consultar esta combinación por WhatsApp</button>
        </div>
      </div>`;
  }

  function mostrarFotos(rutas, descripcion) {
    const foto = $("foto");
    foto.src = urlImagen(rutas[0]);
    foto.alt = `${prenda.nombre} en ${descripcion}`;
    $("miniaturas").innerHTML = rutas.length < 2 ? "" : rutas.map((ruta, i) => `
      <button type="button" data-ver="${escaparHtml(ruta)}" aria-pressed="${!i}" aria-label="Ver foto ${i + 1}"><img src="${escaparHtml(urlImagen(ruta))}" alt=""></button>`).join("");
  }

  const describirSeleccion = () => prenda.capas.filter(c => seleccion[c.id])
    .map(c => `${c.nombre.toLowerCase()} ${c.colores.find(k => k.id === seleccion[c.id]).nombre.toLowerCase()}`).join(", ");

  function reflejar() {
    const suelta = variante && esSuelta(variante);
    document.querySelectorAll("[data-capa]").forEach(b => {
      b.setAttribute("aria-pressed", String(!suelta && (seleccion[b.dataset.capa] || "") === b.dataset.color));
    });
    document.querySelectorAll("[data-elegido]").forEach(e => {
      const color = seleccion[e.dataset.elegido];
      e.textContent = suelta ? "" : capaDe(e.dataset.elegido).colores.find(c => c.id === color)?.nombre || "Original";
    });
    document.querySelectorAll("[data-suelta]").forEach(b => b.setAttribute("aria-pressed", String(prenda.variantes[b.dataset.suelta] === variante)));
    if ($("elegido-suelta")) $("elegido-suelta").textContent = suelta ? variante.nombre : "";

    const tallas = prenda.tallas || [];
    if (variante && !(talla && disponibilidad(prenda, variante, talla).comprable)) talla = tallaInicial(prenda, variante);
    const zona = $("tallas");
    const enfocada = zona.contains(document.activeElement);
    zona.hidden = !variante || !tallas.length;
    zona.innerHTML = zona.hidden ? "" : `<legend>Talla</legend><div class="detalle-tallas">${tallas.map(t => {
      const { comprable, texto } = disponibilidad(prenda, variante, t);
      return `<label><input type="radio" name="talla" value="${escaparHtml(t)}" ${t === talla ? "checked" : ""} ${comprable ? "" : "disabled"}>
        <span>${escaparHtml(nombreTalla(t))}${comprable ? "" : `<small>${texto}</small>`}</span></label>`;
    }).join("")}</div>`;
    if (enfocada) zona.querySelector(":checked")?.focus();

    const { comprable, texto } = variante ? disponibilidad(prenda, variante, talla) : { comprable: false, texto: "" };
    $("estado").textContent = variante ? texto
      : Object.keys(seleccion).length ? "Esta combinación es una vista previa y no está a la venta." : "Elige al menos un color.";
    ajustarBotonCompra($("comprar"), prenda, comprable, variante ? "Agotado" : "No está a la venta");
    $("consultar").hidden = Boolean(variante) || !Object.keys(seleccion).length;
  }

  function elegirVariante(nueva) {
    consulta?.abort();
    $("foto").classList.remove("cargando");
    variante = nueva;
    seleccion = esSuelta(nueva) ? {} : { ...nueva.capas };
    mostrarFotos(nueva.imagenes || [nueva.imagen], nueva.nombre);
    reflejar();
  }

  /** La combinación puede ser una variante a la venta o solo una imagen de prueba. */
  async function elegirColor(capa, color) {
    const nueva = { ...seleccion };
    if (color) nueva[capa] = color;
    else delete nueva[capa];
    const enVenta = prenda.variantes.find(v => !esSuelta(v) && firma(v.capas) === firma(nueva));
    if (enVenta) return elegirVariante(enVenta);

    consulta?.abort();
    consulta = new AbortController();
    const { signal } = consulta;
    variante = null;
    seleccion = nueva;
    reflejar();
    if (!Object.keys(nueva).length) return undefined;
    $("foto").classList.add("cargando");
    try {
      const { imagen } = await window.apiClient.getVistaPrevia(prenda.id, nueva, signal);
      if (!signal.aborted) mostrarFotos([imagen], describirSeleccion());
    } catch (error) {
      if (signal.aborted) return undefined;
      console.error("No se pudo generar la vista previa:", error);
      $("estado").textContent = error.message || "No se pudo generar la vista previa.";
    }
    if (!signal.aborted) $("foto").classList.remove("cargando");
    return undefined;
  }

  function conectar() {
    const zona = $("detalle");
    zona.addEventListener("click", evento => {
      const boton = evento.target.closest("button");
      if (!boton) return;
      if (boton.dataset.capa) elegirColor(boton.dataset.capa, boton.dataset.color);
      else if (boton.dataset.suelta) elegirVariante(prenda.variantes[boton.dataset.suelta]);
      else if (boton.dataset.ver) {
        $("foto").src = urlImagen(boton.dataset.ver);
        document.querySelectorAll("[data-ver]").forEach(b => b.setAttribute("aria-pressed", String(b === boton)));
      } else if (boton.matches("[data-add-cart]") && variante) agregarAlCarrito(prenda, variante, talla);
      else if (boton.matches("[data-consultar]")) {
        abrirWhatsApp(`Hola, me gustaría ${prenda.nombre} con ${describirSeleccion()}. ¿Lo pueden confeccionar?`);
      }
    });
    zona.addEventListener("change", evento => {
      if (evento.target.name !== "talla") return;
      talla = evento.target.value;
      reflejar();
    });
  }

  async function iniciar() {
    try {
      prenda = await cargar(new URLSearchParams(window.location.search).get("codigo") || "");
      document.title = `${prenda.nombre} | Bodyloveu`;
      dibujar();
      conectar();
      elegirVariante(varianteInicial(prenda));
    } catch (error) {
      console.error("No se pudo cargar la prenda:", error);
      $("detalle").innerHTML = `<p class="empty-state">${escaparHtml(error.status === 404 ? "Esta prenda ya no está disponible." : "No se pudo cargar la prenda. Inténtalo de nuevo.")}</p>`;
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
