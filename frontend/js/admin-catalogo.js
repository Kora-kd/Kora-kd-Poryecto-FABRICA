/** Lista de productos reales y personal operativo en administradora.html. */
(() => {
  "use strict";

  const ESTADOS = {
    publicada: ["Publicado", "status-confirmed"],
    borrador: ["Borrador", "status-pending"],
    retirada: ["Retirado", "status-warning"],
  };

  async function cargarCatalogoAdmin() {
    const lista = document.querySelector("[data-admin-catalog-list]");
    if (!lista) return;
    try {
      const productos = await window.apiClient.admin("GET", "/productos");
      const countEl = document.querySelector("[data-admin-catalog-count]");
      if (countEl) {
        countEl.textContent = `${productos.length} ${productos.length === 1 ? "producto" : "productos"}`;
      }
      lista.innerHTML = productos.map(p => {
        const [estado, clase] = ESTADOS[p.estado] || [p.estado || "Sin estado", "status-pending"];
        return `<article class="garment-row">
          ${p.miniatura ? `<img src="${escaparHtml(window.resolverImagen(p.miniatura))}" alt="" loading="lazy">` : '<span class="garment-placeholder" aria-hidden="true"></span>'}
          <div><h3>${escaparHtml(p.nombre)}</h3>
            <p>$${formatoDinero(p.precio_detal)} · ${p.variantes} variantes · ${p.existencias} en existencia</p>
            <span class="status-badge ${clase}">${escaparHtml(estado)}</span></div>
          <a class="button button-outline" href="admin-producto.html?codigo=${encodeURIComponent(p.codigo)}">Editar</a>
        </article>`;
      }).join("") || '<p class="empty-state">Todavía no hay productos. Agrega el primero.</p>';
    } catch (error) {
      console.error("No se pudieron cargar los productos:", error);
      lista.innerHTML = `<p class="form-error" role="alert">${escaparHtml(error.message)}</p>`;
    }
  }

  async function cargarPersonalOperativo() {
    const contenedor = document.querySelector("[data-admin-staff-list]");
    if (!contenedor || !window.apiClient?.getUsers) return;
    try {
      const equipo = await window.apiClient.getUsers({ ambito: "equipo" });
      if (!Array.isArray(equipo) || !equipo.length) {
        contenedor.innerHTML = '<p class="empty-state">No hay cuentas operativas registradas todavía.</p>';
        return;
      }
      contenedor.innerHTML = equipo.map(persona => `
        <article>
          <div>
            <strong>${escaparHtml(persona.nombre)}</strong>
            <p>${escaparHtml(persona.correo)}${persona.telefono ? ` · ${escaparHtml(persona.telefono)}` : ""}</p>
          </div>
          <span class="status-badge ${persona.activo ? "status-confirmed" : "status-warning"}">${escaparHtml(persona.rolBase)} · ${persona.activo ? "Activo" : "Suspendido"}</span>
        </article>
      `).join("");
    } catch (error) {
      console.error("No se pudo cargar el personal operativo:", error);
      contenedor.innerHTML = `<p class="form-error" role="alert">${escaparHtml(error.message || "No se pudo cargar el personal.")}</p>`;
    }
  }

  async function iniciar() {
    const sesion = window.authListo ? await window.authListo : (typeof obtenerSesion === "function" ? obtenerSesion() : null);
    const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
    if (!token || sesion?.isDemo) return;
    await Promise.all([cargarCatalogoAdmin(), cargarPersonalOperativo()]);
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
