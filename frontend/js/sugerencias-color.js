(() => {
  "use strict";

  const STORAGE_KEY = "bodyloveu_sugerencias_color";
  const TOKEN_KEY = "bodyloveu_api_token";
  const ESTADOS = ["PENDIENTE", "EN_REVISION", "APROBADA", "DESCARTADA"];
  const ETIQUETAS_ESTADO = {
    PENDIENTE: "Pendiente",
    EN_REVISION: "En revisión",
    APROBADA: "Aprobada",
    DESCARTADA: "Descartada",
  };
  const productos = typeof PRENDAS !== "undefined" ? PRENDAS : [];
  let sugerencias = [];
  let indiceProducto = 0;
  let disponibilidadServidor = null;
  const respuestasPendientes = new Set();

  function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[caracter]);
  }

  function obtenerSesionActual() {
    if (typeof obtenerSesion === "function") return obtenerSesion();
    const raw = localStorage.getItem("bodyloveu_sesion");
    return raw ? JSON.parse(raw) : null;
  }

  function usarApi() {
    return Boolean(localStorage.getItem(window.API_SESSION_KEY || TOKEN_KEY));
  }

  function leerAlmacenLocal() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const records = JSON.parse(raw);
    if (!Array.isArray(records)) throw new TypeError("El historial local de sugerencias no es válido.");
    return records;
  }

  function guardarAlmacenLocal(records) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  }

  function productoId(record) {
    return record.prenda_codigo || record.prenda_id;
  }

  function fechaLegible(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "fecha no disponible";
    return new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function siguienteFecha(profile, productId) {
    const match = sugerencias
      .filter(item => item.usuario_id === profile.id && productoId(item) === productId)
      .sort((left, right) => Date.parse(right.creado_en) - Date.parse(left.creado_en))[0];
    return match ? new Date(Date.parse(match.creado_en)).toISOString() : null;
  }

  async function cargarSugerencias(profile) {
    if (profile.isDemo && window.bodyloveuDemo?.getColorSuggestions) {
      return window.bodyloveuDemo.getColorSuggestions();
    }
    if (usarApi()) {
      if (!window.apiClient) throw new Error("No se pudo cargar el cliente de API.");
      return window.apiClient.getColorSuggestions();
    }
    const records = leerAlmacenLocal();
    return profile.rol === "cliente"
      ? records.filter(item => item.usuario_id === profile.id)
      : records;
  }

  function idLocal() {
    return window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async function crearSugerencia(profile, data) {
    if (!productos.some(item => item.id === data.prenda_id)
      || data.color_sugerido.length < 2 || data.color_sugerido.length > 80 || data.nota.length > 1000) {
      throw new Error("La prenda, el color o la nota no son válidos.");
    }
    if (profile.isDemo && window.bodyloveuDemo?.createColorSuggestion) {
      return window.bodyloveuDemo.createColorSuggestion(data);
    }
    if (usarApi()) {
      if (!window.apiClient) throw new Error("No se pudo conectar con el servicio de sugerencias.");
      return window.apiClient.createColorSuggestion(data);
    }
    const records = leerAlmacenLocal();
    const exists = records.some(item => item.usuario_id === profile.id && item.prenda_id === data.prenda_id);
    if (exists) throw new Error("Ya enviaste una sugerencia para este vestido.");
    const product = productos.find(item => item.id === data.prenda_id);
    const record = {
      id: idLocal(),
      usuario_id: profile.id,
      prenda_id: data.prenda_id,
      prenda_codigo: data.prenda_id,
      prenda_nombre: product?.nombre || data.prenda_id,
      usuario_nombre: profile.nombre,
      color_sugerido: data.color_sugerido,
      nota: data.nota || null,
      estado: "PENDIENTE",
      respuesta_staff: null,
      respondido_por: null,
      creado_en: new Date().toISOString(),
      respondido_en: null,
    };
    records.unshift(record);
    guardarAlmacenLocal(records);
    return record;
  }

  async function responderSugerencia(id, data) {
    const profile = obtenerSesionActual();
    if (!["administradora", "superadministrador"].includes(profile?.rol)) {
      throw new Error("No tienes permiso para gestionar sugerencias.");
    }
    if (!ESTADOS.includes(data.estado) || data.estado === "PENDIENTE" || data.respuesta_staff.length > 1000) {
      throw new Error("El estado o la respuesta no son válidos.");
    }
    if (usarApi()) {
      if (!window.apiClient) throw new Error("No se pudo conectar con el servicio de sugerencias.");
      return window.apiClient.respondColorSuggestion(id, data);
    }
    if (window.bodyloveuDemo?.respondColorSuggestion) {
      return window.bodyloveuDemo.respondColorSuggestion(id, data);
    }
    const records = leerAlmacenLocal();
    const record = records.find(item => item.id === id);
    if (!record) throw new Error("La sugerencia ya no está disponible.");
    Object.assign(record, {
      estado: data.estado,
      respuesta_staff: data.respuesta_staff || record.respuesta_staff,
      respondido_por: obtenerSesionActual()?.id || null,
      respondido_en: new Date().toISOString(),
    });
    guardarAlmacenLocal(records);
    return record;
  }

  function mostrarAcceso(profile) {
    const access = document.querySelector("[data-suggestion-access]");
    const form = document.querySelector("[data-color-suggestion-form]");
    if (!access || !form) return;
    if (!profile) {
      access.textContent = "";
      const link = document.createElement("a");
      link.href = "login.html";
      link.textContent = "Inicia sesión";
      access.append(link, " para compartir tu idea.");
      form.hidden = true;
    } else if (!["cliente", "administradora", "superadministrador", "asesora", "almacenista"].includes(profile.rol)) {
      access.textContent = "Tu rol no tiene acceso a sugerencias.";
      form.hidden = true;
    } else {
      access.textContent = "";
      form.hidden = false;
    }
  }

  function pintarCarrusel() {
    const image = document.querySelector("[data-suggestion-image]");
    if (!image || !productos.length) return;
    const product = productos[indiceProducto];
    const name = product.nombre_prenda || product.nombre || "este vestido";
    const subtitle = document.querySelector("[data-suggestion-subtitle]");
    const textarea = document.querySelector("#suggestion-text");
    if (subtitle) subtitle.textContent = `Cuéntanos qué tonos te encantarían en el vestido ${name}.`;
    if (textarea) textarea.placeholder = `Ej. Me gustaría el vestido ${name} en el color de tu preferencia`;
    const inicialPorPrenda = typeof COLOR_INICIAL_POR_PRENDA !== "undefined"
      ? COLOR_INICIAL_POR_PRENDA
      : {};
    const originalColor = indiceProducto === 0
      ? "rojo"
      : (inicialPorPrenda[product.id] || "negro");
    image.src = product.imagenes?.[originalColor] || Object.values(product.imagenes || {})[0] || "";
    image.alt = "Vestido";
  }

  function pintarDisponibilidad(profile) {
    const form = document.querySelector("[data-color-suggestion-form]");
    const button = form?.querySelector("[data-suggestion-submit]");
    const message = document.querySelector("[data-suggestion-cooldown]");
    if (!form || !button || !message) return;
    const product = productos[indiceProducto];
    const until = profile?.rol === "cliente"
      ? (disponibilidadServidor?.productId === product?.id
        ? disponibilidadServidor.until
        : siguienteFecha(profile, product?.id))
      : null;
    if (until) {
      message.textContent = "Ya enviaste una sugerencia para este vestido.";
      message.hidden = false;
      button.disabled = true;
      return;
    }
    message.textContent = "";
    message.hidden = true;
    button.disabled = form.hidden || !product;
  }

  function renderizarHistorial(profile) {
    const container = document.querySelector("[data-color-suggestion-history]");
    if (!container) return;
    const records = sugerencias
      .filter(item => item.usuario_id === profile?.id)
      .sort((left, right) => Date.parse(right.creado_en) - Date.parse(left.creado_en));
    if (!records.length) {
      container.innerHTML = '<p class="fine-print">Aún no has enviado sugerencias.</p>';
      return;
    }
    container.className = "suggestion-history";
    container.innerHTML = records.map(item => `<article class="suggestion-history-card">
      <strong>${escapar(item.nombre_prenda || item.prenda_nombre || item.prenda_codigo || item.prenda_id)} · ${escapar(item.color_sugerido)}</strong>
      <p>${escapar(ETIQUETAS_ESTADO[item.estado] || item.estado)} · ${fechaLegible(item.creado_en)}</p>
      ${item.nota ? `<p>${escapar(item.nota)}</p>` : ""}
      ${item.respuesta_staff ? `<p><strong>Respuesta:</strong> ${escapar(item.respuesta_staff)}</p>` : ""}
    </article>`).join("");
  }

  function renderizarBandeja() {
    const list = document.querySelector("[data-suggestion-inbox-list]");
    if (!list) return;
    const count = document.querySelector("[data-suggestion-pending-count]");
    const records = [...sugerencias].sort((left, right) => Date.parse(right.creado_en) - Date.parse(left.creado_en));
    const pending = records.filter(item => item.estado === "PENDIENTE").length;
    if (count) count.textContent = `${pending} pendiente${pending === 1 ? "" : "s"}`;
    if (!records.length) {
      list.innerHTML = '<p class="empty-state">Todavía no hay sugerencias de color.</p>';
      return;
    }
    list.innerHTML = records.map(item => `<article class="suggestion-inbox-card">
      <div class="suggestion-inbox-card-head">
        <div><h3>${escapar(item.prenda_nombre || item.prenda_codigo || item.prenda_id)} · ${escapar(item.color_sugerido)}</h3>
          <p><a href="cliente.html">De ${escapar(item.usuario_nombre || "Cliente")}</a> · ${escapar(item.usuario_telefono || "Sin teléfono")} · ${fechaLegible(item.creado_en)}</p></div>
        <span class="suggestion-status-badge">${escapar(ETIQUETAS_ESTADO[item.estado] || item.estado)}</span>
      </div>
      ${item.nota ? `<p>${escapar(item.nota)}</p>` : ""}
      ${item.respondido_por_nombre ? `<p>Última respuesta de ${escapar(item.respondido_por_nombre)} · ${fechaLegible(item.respondido_en)}</p>` : ""}
      <form class="suggestion-response-form" data-suggestion-response data-suggestion-id="${escapar(item.id)}">
        <label>Estado<select name="estado">${ESTADOS.filter(status => status !== "PENDIENTE").map(status => `<option value="${status}" ${status === item.estado ? "selected" : ""}>${ETIQUETAS_ESTADO[status]}</option>`).join("")}</select></label>
        <label>Respuesta<textarea name="respuesta_staff" maxlength="1000" rows="2" placeholder="Respuesta o nota de seguimiento">${escapar(item.respuesta_staff || "")}</textarea></label>
        <button class="button button-outline" type="submit">Guardar respuesta</button>
      </form>
      <p class="suggestion-status" data-suggestion-response-status role="status"></p>
    </article>`).join("");
  }

  function pintar(profile) {
    pintarCarrusel();
    mostrarAcceso(profile);
    pintarDisponibilidad(profile);
    renderizarHistorial(profile);
    renderizarBandeja();
  }

  async function iniciar() {
    const carousel = document.querySelector("[data-suggestion-carousel]");
    const form = document.querySelector("[data-color-suggestion-form]");
    const inbox = document.querySelector("[data-suggestion-inbox]");
    const history = document.querySelector("[data-color-suggestion-history]");
    if (!carousel && !inbox && !history) return;
    let profile;
    try {
      profile = obtenerSesionActual();
      if (profile) {
        sugerencias = await cargarSugerencias(profile);
        if (!Array.isArray(sugerencias)) throw new TypeError("El servidor devolvió un historial de sugerencias inválido.");
      }
      if (inbox && !["administradora", "superadministrador"].includes(profile?.rol)) {
        inbox.hidden = true;
      }
      pintar(profile);
    } catch (error) {
      console.error("No se pudieron cargar las sugerencias de color:", error);
      const status = document.querySelector("[data-suggestion-status]");
      if (status) status.textContent = error.message || "No se pudieron cargar las sugerencias.";
      const list = document.querySelector("[data-suggestion-inbox-list]");
      if (list) list.innerHTML = `<p class="form-error" role="alert">${escapar(error.message || "No se pudieron cargar las sugerencias.")}</p>`;
      if (form) form.querySelector("[data-suggestion-submit]").disabled = true;
      if (history) history.innerHTML = '<p class="form-error" role="alert">No se pudo cargar el historial de sugerencias.</p>';
      return;
    }

    carousel?.addEventListener("click", event => {
      const button = event.target.closest("[data-suggestion-step]");
      if (!button || !productos.length) return;
      indiceProducto = (indiceProducto + Number(button.dataset.suggestionStep) + productos.length) % productos.length;
      disponibilidadServidor = null;
      pintarCarrusel();
      pintarDisponibilidad(profile);
    });

    form?.addEventListener("submit", async event => {
      event.preventDefault();
      const status = document.querySelector("[data-suggestion-status]");
      const button = form.querySelector("[data-suggestion-submit]");
      if (!profile || !["cliente", "administradora", "superadministrador", "asesora", "almacenista"].includes(profile.rol)) {
        status.textContent = "Inicia sesión con una cuenta autorizada para enviar una sugerencia.";
        return;
      }
      const data = new FormData(form);
      const suggestionText = String(data.get("nota") || "").trim();
      const suggestion = {
        id_usuario: profile.id,
        id_prenda: productos[indiceProducto]?.id,
        prenda_id: productos[indiceProducto]?.id,
        color_propuesto: suggestionText,
        color_sugerido: suggestionText,
        nota: suggestionText,
        fecha: new Date().toISOString(),
      };
      button.disabled = true;
      status.textContent = "";
      try {
        const saved = await crearSugerencia(profile, suggestion);
        sugerencias.unshift({
          ...saved,
          prenda_codigo: saved.prenda_codigo || suggestion.prenda_id,
          prenda_nombre: saved.prenda_nombre || productos[indiceProducto]?.nombre,
          usuario_nombre: saved.usuario_nombre || profile.nombre,
        });
        form.reset();
        status.textContent = "Gracias por haber enviado tu sugerencia, tu idea fue enviada a nuestra fábrica.";
        pintarDisponibilidad(profile);
        renderizarHistorial(profile);
      } catch (error) {
        console.error("No se pudo enviar la sugerencia de color:", error);
        if (error.disponibleEn || error.disponible_en) {
          disponibilidadServidor = {
            productId: suggestion.prenda_id,
            until: error.disponibleEn || error.disponible_en,
          };
          pintarDisponibilidad(profile);
        } else {
          button.disabled = false;
        }
        status.textContent = error.message || "No se pudo enviar tu sugerencia.";
      }
    });

    inbox?.addEventListener("submit", async event => {
      const responseForm = event.target.closest("[data-suggestion-response]");
      if (!responseForm) return;
      event.preventDefault();
      const id = responseForm.dataset.suggestionId;
      if (respuestasPendientes.has(id)) return;
      const button = responseForm.querySelector("button[type='submit']");
      const status = responseForm.parentElement.querySelector("[data-suggestion-response-status]");
      const data = new FormData(responseForm);
      const response = {
        estado: String(data.get("estado") || ""),
        respuesta_staff: String(data.get("respuesta_staff") || "").trim(),
      };
      respuestasPendientes.add(id);
      button.disabled = true;
      status.textContent = "";
      try {
        const saved = await responderSugerencia(id, response);
        sugerencias = sugerencias.map(item => item.id === id ? { ...item, ...saved } : item);
        renderizarBandeja();
        const updatedForm = [...inbox.querySelectorAll("[data-suggestion-response]")]
          .find(item => item.dataset.suggestionId === id);
        updatedForm?.parentElement.querySelector("[data-suggestion-response-status]")?.append("Respuesta guardada.");
      } catch (error) {
        console.error("No se pudo responder la sugerencia:", error);
        status.textContent = error.message || "No se pudo guardar la respuesta.";
        button.disabled = false;
      } finally {
        respuestasPendientes.delete(id);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
