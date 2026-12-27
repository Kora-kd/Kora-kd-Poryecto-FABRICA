/** Panel real de super administración: tasa BCV automática y bitácora de sistema. */
(() => {
  "use strict";

  let eventos = [];

  function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[caracter]);
  }

  function formatearFecha(iso) {
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return "—";
    return new Intl.DateTimeFormat("es-VE", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(fecha);
  }

  async function cargarTasaBcv() {
    const valorEl = document.querySelector("[data-super-bcv-rate]");
    const metaEl = document.querySelector("[data-super-bcv-meta]");
    const estadoEl = document.querySelector("[data-super-bcv-status]");
    if (!valorEl || !window.apiClient) return;
    try {
      const tasa = await window.apiClient.getBcvRate();
      const numero = Number(tasa?.tasa);
      valorEl.textContent = Number.isFinite(numero) && numero > 0
        ? `Bs ${numero.toLocaleString("es-VE", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} / USD`
        : "No disponible";
      if (metaEl) {
        metaEl.textContent = `Fecha valor: ${tasa.fecha_tasa || "—"} · Fuente: ${tasa.fuente || "BCV"}`;
      }
      if (estadoEl) {
        estadoEl.textContent = tasa.obsoleta
          ? "Respaldo automático desde base de datos (APIBs sin respuesta)"
          : "Sincronizada automáticamente vía APIBs + respaldo en BD";
      }
    } catch (error) {
      console.error("No se pudo consultar la tasa BCV:", error);
      valorEl.textContent = "Sin conexión";
      if (estadoEl) estadoEl.textContent = error.message || "No se pudo consultar la tasa BCV.";
    }
  }

  function renderizarBitacora() {
    const contenedor = document.querySelector("[data-super-audit-table]");
    if (!contenedor) return;
    const texto = (document.querySelector("[data-super-audit-search]")?.value || "").trim().toLowerCase();
    const fecha = document.querySelector("[data-super-audit-date]")?.value || "";

    const filtrados = eventos.filter(item => {
      const coincideTexto = !texto || `${item.modulo} ${item.accion} ${item.entidadAfectada} ${item.usuario} ${item.rol}`
        .toLowerCase().includes(texto);
      const coincideFecha = !fecha || String(item.fechaEvento || "").slice(0, 10) === fecha;
      return coincideTexto && coincideFecha;
    });

    const cabecera = '<div class="table-row table-head audit-row"><strong>Fecha / hora</strong><strong>Usuario</strong><strong>Rol</strong><strong>Acción</strong></div>';
    if (!filtrados.length) {
      contenedor.innerHTML = `${cabecera}<p class="empty-state">No hay eventos de auditoría para este filtro.</p>`;
      return;
    }

    contenedor.innerHTML = cabecera + filtrados.map(item => `
      <div class="table-row audit-row">
        <span>${escapar(formatearFecha(item.fechaEvento))}</span>
        <span>${escapar(item.usuario)}</span>
        <span>${escapar(item.rol)}</span>
        <span>${escapar(`${item.modulo}: ${item.accion}`)}</span>
      </div>
    `).join("");
  }

  async function cargarBitacora() {
    const contenedor = document.querySelector("[data-super-audit-table]");
    if (!contenedor || !window.apiClient) return;
    const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
    if (!token) return;

    const sesion = window.authListo ? await window.authListo : null;
    if (sesion && window.bodyloveuRoles && !window.bodyloveuRoles.coincideRol(sesion.rolBase || sesion.rol, ["root"])) {
      return;
    }

    try {
      const data = await window.apiClient.getAuditLog();
      eventos = Array.isArray(data) ? data : [];
      renderizarBitacora();
    } catch (error) {
      console.error("No se pudo cargar la bitácora:", error);
      contenedor.innerHTML = `<p class="form-error" role="alert">${escapar(error.message || "No se pudo cargar la bitácora.")}</p>`;
    }
  }

  async function iniciar() {
    await cargarTasaBcv();
    await cargarBitacora();
    document.querySelector("[data-super-audit-search]")?.addEventListener("input", renderizarBitacora);
    document.querySelector("[data-super-audit-date]")?.addEventListener("change", renderizarBitacora);
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
