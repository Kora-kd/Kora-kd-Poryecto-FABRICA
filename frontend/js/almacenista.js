/** Módulo real de inventario Prenda + Color para almacenista, administrador y root. */
(() => {
  "use strict";

  let prendas = [];

  function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[caracter]);
  }

  function mostrarEstado(mensaje, esError = false) {
    const salida = document.querySelector("[data-inv-status]");
    if (!salida) return;
    salida.className = esError ? "form-error" : "fine-print";
    salida.textContent = mensaje || "";
  }

  function aplanarVariantes() {
    const filas = [];
    for (const prenda of prendas) {
      const colores = Array.isArray(prenda.colores) && prenda.colores.length
        ? prenda.colores
        : (prenda.variantes || []).map(v => ({
            id_prenda_color: v.id_prenda_color,
            id_color: v.id_color,
            nombre_color: v.nombre,
            codigo_hex: v.hex,
            stock: v.stock,
          }));
      for (const color of colores) {
        filas.push({
          codigo: prenda.codigo,
          nombrePrenda: prenda.nombre,
          categoria: prenda.categoria || "",
          activa: Boolean(prenda.activa),
          idColor: color.id_color,
          nombreColor: color.nombre_color,
          hex: color.codigo_hex || "#D8C8CF",
          stock: Number(color.stock || 0),
        });
      }
    }
    return filas;
  }

  function actualizarMetricas(filas) {
    const setText = (sel, val) => {
      const el = document.querySelector(sel);
      if (el) el.textContent = String(val);
    };
    setText("[data-inv-metric-garments]", prendas.length);
    setText("[data-inv-metric-variants]", filas.length);
    setText("[data-inv-metric-low]", filas.filter(f => f.stock > 0 && f.stock <= 3).length);
    setText("[data-inv-metric-zero]", filas.filter(f => f.stock === 0).length);
  }

  function renderizar() {
    const tabla = document.querySelector("[data-inv-table]");
    if (!tabla) return;

    const todas = aplanarVariantes();
    actualizarMetricas(todas);

    const texto = (document.querySelector("[data-inv-search]")?.value || "").trim().toLowerCase();
    const filtro = document.querySelector("[data-inv-filter]")?.value || "todos";

    const filtradas = todas.filter(fila => {
      const coincideTexto = !texto || `${fila.nombrePrenda} ${fila.nombreColor} ${fila.categoria} ${fila.codigo}`
        .toLowerCase().includes(texto);
      const coincideFiltro = filtro === "todos"
        || (filtro === "bajo" && fila.stock > 0 && fila.stock <= 3)
        || (filtro === "agotado" && fila.stock === 0);
      return coincideTexto && coincideFiltro;
    });

    const cabecera = '<div class="table-row table-head"><strong>Prenda / Color</strong><strong>Stock y motivo</strong><strong>Acción</strong></div>';
    if (!filtradas.length) {
      tabla.innerHTML = `${cabecera}<p class="empty-state">No hay variantes que coincidan con este filtro.</p>`;
      return;
    }

    tabla.innerHTML = cabecera + filtradas.map(fila => {
      const clave = `${fila.codigo}:${fila.idColor}`;
      const badgeClass = fila.stock === 0
        ? "status-warning"
        : fila.stock <= 3 ? "status-pending" : "status-confirmed";
      const estadoTexto = fila.stock === 0 ? "Agotado" : `${fila.stock} uds`;
      return `
        <div class="table-row" data-inv-row="${escapar(clave)}">
          <span>
            <strong>${escapar(fila.nombrePrenda)}</strong> · ${escapar(fila.nombreColor)}<br>
            <small>${escapar(fila.categoria)}${fila.activa ? "" : " · Borrador"} · Talla única · <span class="status-badge ${badgeClass}">${escapar(estadoTexto)}</span></small>
          </span>
          <span class="audit-filters">
            <input type="number" min="0" max="10000000" step="1" value="${escapar(fila.stock)}" aria-label="Nuevo stock para ${escapar(fila.nombrePrenda)} ${escapar(fila.nombreColor)}" data-inv-qty="${escapar(clave)}">
            <input type="text" maxlength="255" placeholder="Motivo (opcional)" aria-label="Motivo de ajuste" data-inv-reason="${escapar(clave)}">
          </span>
          <span>
            <button class="button button-outline" type="button" data-inv-save="${escapar(clave)}" data-codigo="${escapar(fila.codigo)}" data-color-id="${escapar(fila.idColor)}">Actualizar stock</button>
          </span>
        </div>
      `;
    }).join("");
  }

  async function cargarInventario() {
    const tabla = document.querySelector("[data-inv-table]");
    if (!tabla || !window.apiClient) return;
    const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
    if (!token) {
      tabla.innerHTML = '<p class="empty-state">Inicia sesión con una cuenta autorizada para ver el inventario.</p>';
      return;
    }

    try {
      const data = await window.apiClient.getInventory();
      prendas = Array.isArray(data) ? data : [];
      mostrarEstado("Inventario conectado a bodyloveu_db (cada ajuste registra movimiento en movimientos_inventario y bitacora_sistema).");
      renderizar();
    } catch (error) {
      console.error("No se pudo cargar el inventario:", error);
      tabla.innerHTML = `<p class="form-error" role="alert">${escapar(error.message || "No se pudo cargar el inventario.")}</p>`;
    }
  }

  function conectarEventos() {
    document.querySelector("[data-inv-search]")?.addEventListener("input", renderizar);
    document.querySelector("[data-inv-filter]")?.addEventListener("change", renderizar);

    document.querySelector("[data-inv-table]")?.addEventListener("click", async evento => {
      const boton = evento.target.closest("[data-inv-save]");
      if (!boton) return;
      const clave = boton.dataset.invSave;
      const codigo = boton.dataset.codigo;
      const idColor = Number(boton.dataset.colorId);
      const qtyInput = document.querySelector(`[data-inv-qty="${CSS.escape(clave)}"]`);
      const reasonInput = document.querySelector(`[data-inv-reason="${CSS.escape(clave)}"]`);

      const stock = Number(qtyInput?.value);
      if (!Number.isInteger(stock) || stock < 0) {
        mostrarEstado("El stock debe ser un número entero mayor o igual a 0.", true);
        qtyInput?.focus();
        return;
      }

      boton.disabled = true;
      mostrarEstado("");
      try {
        const actualizada = await window.apiClient.adjustGarmentStock(codigo, {
          id_color: idColor,
          stock,
          motivo: String(reasonInput?.value || "").trim() || "Ajuste desde panel de almacén",
        });
        prendas = prendas.map(p => p.codigo === actualizada.codigo ? actualizada : p);
        renderizar();
        mostrarEstado(`Stock actualizado a ${stock} unidades en ${actualizada.nombre}.`);
      } catch (error) {
        mostrarEstado(error.message || "No se pudo actualizar el stock.", true);
        boton.disabled = false;
      }
    });
  }

  async function iniciar() {
    const sesion = window.authListo ? await window.authListo : null;
    if (sesion && window.bodyloveuRoles && !window.bodyloveuRoles.coincideRol(sesion.rolBase || sesion.rol, ["almacenista", "administrador", "root"])) {
      return;
    }
    conectarEventos();
    await cargarInventario();
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
