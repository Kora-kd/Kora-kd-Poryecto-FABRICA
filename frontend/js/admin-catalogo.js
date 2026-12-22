/** Lista de productos reales en administradora.html. */
(() => {
  "use strict";

  const ESTADOS = {
    publicada: ["Publicado", "status-confirmed"],
    borrador: ["Borrador", "status-pending"],
    retirada: ["Retirado", "status-warning"],
  };

  async function iniciar() {
    const lista = document.querySelector("[data-admin-catalog-list]");
    // En simulación, demo-roles.js dibuja sus propios productos ficticios.
    if (!lista || obtenerSesion()?.isDemo || !localStorage.getItem(window.API_SESSION_KEY)) return;
    try {
      const productos = await window.apiClient.admin("GET", "/productos");
      document.querySelector("[data-admin-catalog-count]").textContent =
        `${productos.length} ${productos.length === 1 ? "producto" : "productos"}`;
      lista.innerHTML = productos.map(p => {
        const [estado, clase] = ESTADOS[p.estado];
        return `<article class="garment-row">
          ${p.miniatura ? `<img src="${escaparHtml(window.resolverImagen(p.miniatura))}" alt="" loading="lazy">` : '<span class="garment-placeholder" aria-hidden="true"></span>'}
          <div><h3>${escaparHtml(p.nombre)}</h3>
            <p>$${formatoDinero(p.precio_detal)} · ${p.variantes} variantes · ${p.existencias} en existencia</p>
            <span class="status-badge ${clase}">${estado}</span></div>
          <a class="button button-outline" href="admin-producto.html?codigo=${encodeURIComponent(p.codigo)}">Editar</a>
        </article>`;
      }).join("") || '<p class="empty-state">Todavía no hay productos. Agrega el primero.</p>';
    } catch (error) {
      console.error("No se pudieron cargar los productos:", error);
      lista.innerHTML = `<p class="form-error" role="alert">${escaparHtml(error.message)}</p>`;
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
