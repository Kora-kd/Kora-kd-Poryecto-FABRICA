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
  const ROLES_LECTURA_CREACION = ["usuario_normal", "almacenista", "administrador", "root"];
  const ROLES_GESTION = ["administrador", "root"];
  let productos = typeof PRENDAS !== "undefined" ? PRENDAS : [];
  let sugerencias = [];
  let indiceProducto = 0;
  let disponibilidadServidor = null;
  const respuestasPendientes = new Set();

  function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[caracter]);
  }

  function rolCanonico(profile) {
    const raw = profile?.rolBase || profile?.rol || "";
    if (window.bodyloveuRoles?.normalizarRolCanonico) {
      return window.bodyloveuRoles.normalizarRolCanonico(raw);
    }
    const map = {
      superadministrador: "root",
      administradora: "administrador",
      cliente: "usuario_normal",
    };
    const key = String(raw).trim().toLowerCase();
    return map[key] || key;
  }

  function puedeCrear(profile) {
    return Boolean(profile && ROLES_LECTURA_CREACION.includes(rolCanonico(profile)));
  }

  function puedeGestionar(profile) {
    return Boolean(profile && ROLES_GESTION.includes(rolCanonico(profile)));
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
    if (usarApi()) {
      if (!window.apiClient) throw new Error("No se pudo cargar el cliente de API.");
      return window.apiClient.getColorSuggestions();
    }
    if (profile.isDemo && window.bodyloveuDemo?.getColorSuggestions) {
      return window.bodyloveuDemo.getColorSuggestions();
    }
    const records = leerAlmacenLocal();
    return puedeGestionar(profile)
      ? records
      : records.filter(item => item.usuario_id === profile.id);
  }

  function idLocal() {
    return window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async function crearSugerencia(profile, data) {
    if (!productos.some(item => item.id === data.prenda_id)
      || data.color_sugerido.length < 2 || data.color_sugerido.length > 80 || data.nota.length > 1000) {
      throw new Error("Indica un color válido (2–80 caracteres) y una nota de hasta 1000 caracteres.");
    }
    if (usarApi()) {
      if (!window.apiClient) throw new Error("No se pudo conectar con el servicio de sugerencias.");
      return window.apiClient.createColorSuggestion(data);
    }
    if (profile.isDemo && window.bodyloveuDemo?.createColorSuggestion) {
      return window.bodyloveuDemo.createColorSuggestion(data);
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
    if (!puedeGestionar(profile)) {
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
    const record = records.find(item => String(item.id) === String(id));
    if (!record) throw new Error("La sugerencia ya no está disponible.");
    Object.assign(record, {
      estado: data.estado,
      respuesta_staff: data.respuesta_staff || record.respuesta_staff,
      respondido_por: profile?.id || null,
      respondido_en: new Date().toISOString(),
    });
    guardarAlmacenLocal(records);
    return record;
  }

  /** Separa el campo de color sugerido (2–80 chars) de la nota opcional sin editar index.html. */
  function asegurarCamposSeparados(form) {
    if (!form || form.querySelector('[name="color_sugerido"]')) return;
    const textarea = form.querySelector('#suggestion-text, textarea[name="nota"]');
    if (!textarea) return;
    const noteLabel = form.querySelector('label[for="suggestion-text"]');
    if (noteLabel) noteLabel.textContent = "Nota adicional (opcional)";
    textarea.required = false;
    textarea.removeAttribute("minlength");
    textarea.rows = 3;

    const colorLabel = document.createElement("label");
    colorLabel.htmlFor = "suggestion-color";
    colorLabel.textContent = "Color sugerido";
    const colorInput = document.createElement("input");
    colorInput.id = "suggestion-color";
    colorInput.name = "color_sugerido";
    colorInput.type = "text";
    colorInput.minLength = 2;
    colorInput.maxLength = 80;
    colorInput.required = true;
    colorInput.placeholder = "Ej. Azul lavanda";

    const anchor = noteLabel || textarea;
    form.insertBefore(colorLabel, anchor);
    form.insertBefore(colorInput, anchor);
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
    } else if (!puedeCrear(profile)) {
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
    if (textarea) textarea.placeholder = `Ej. Me gustaría el vestido ${name} en tela fresca para evento de día (opcional)`;
    image.src = urlImagen((indiceProducto === 0 && product.imagenes?.rojo) || varianteInicial(product).imagen);
    image.alt = "Vestido";
  }

  function pintarDisponibilidad(profile) {
    const form = document.querySelector("[data-color-suggestion-form]");
    const button = form?.querySelector("[data-suggestion-submit]");
    const message = document.querySelector("[data-suggestion-cooldown]");
    if (!form || !button || !message) return;
    const product = productos[indiceProducto];
    const until = profile && rolCanonico(profile) === "usuario_normal"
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

    asegurarCamposSeparados(form);
    let profile = null;
    try {
      profile = window.authListo ? await window.authListo : obtenerSesionActual();
      if (!profile) profile = obtenerSesionActual();
      if (profile) {
        sugerencias = await cargarSugerencias(profile);
        if (!Array.isArray(sugerencias)) throw new TypeError("El servidor devolvió un historial de sugerencias inválido.");
      }
      if (inbox && !puedeGestionar(profile)) {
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

    document.addEventListener("catalogo-listo", event => {
      productos = event.detail;
      indiceProducto = 0;
      pintarCarrusel();
      pintarDisponibilidad(profile);
    });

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
      if (!puedeCrear(profile)) {
        status.textContent = "Inicia sesión con una cuenta autorizada para enviar una sugerencia.";
        return;
      }
      const data = new FormData(form);
      const colorSugerido = String(data.get("color_sugerido") || "").trim();
      const nota = String(data.get("nota") || "").trim();
      const suggestion = {
        id_prenda: productos[indiceProducto]?.id,
        prenda_id: productos[indiceProducto]?.id,
        color_sugerido: colorSugerido,
        nota,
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
        sugerencias = sugerencias.map(item => String(item.id) === String(id) ? { ...item, ...saved } : item);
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
