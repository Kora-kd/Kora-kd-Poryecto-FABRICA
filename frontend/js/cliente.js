(() => {
  "use strict";

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = value => Number(value || 0).toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const statusLabels = {
    pendiente_pago: "Pendiente de pago",
    pagado_confirmado: "Pagado / Confirmado",
    rechazado: "Rechazado",
    cancelado: "Cancelado",
    incidencia_stock: "Incidencia de stock",
  };

  function renderOrders(container, orders, demo = false) {
    if (!orders.length) {
      container.innerHTML = '<p class="fine-print">Todavía no hay pedidos.</p>';
      return;
    }

    container.innerHTML = orders.map(order => {
      const total = demo
        ? order.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
        : Number(order.subtotal);
      const itemMarkup = order.items.map(item => {
        const quantity = demo ? item.quantity : item.cantidad;
        const name = demo ? item.name : item.prenda;
        return `<li>${escapeHtml(quantity)} × ${escapeHtml(name)} · ${escapeHtml(item.talla && item.talla !== "UNICA" ? `${item.color} · Talla ${item.talla}` : item.color)}</li>`;
      }).join("");
      const status = demo
        ? ({ pendiente: "Pendiente de pago", confirmado: "Pagado / Confirmado", cancelado: "Cancelado", incidencia: "Incidencia de stock" }[order.status] || order.status)
        : (statusLabels[order.estado] || order.estado);
      const noteLink = demo && order.status === "confirmado"
        ? `<a class="button button-outline" href="nota-entrega.html?pedido=${encodeURIComponent(order.id)}">Vista previa de nota (simulación)</a>`
        : !demo && order.numeroNota
          ? `<a class="button button-outline" href="nota-entrega.html?numero=${encodeURIComponent(order.numeroNota)}">Ver nota de entrega (${escapeHtml(order.numeroNota)})</a>`
          : !demo && order.estado === "pagado_confirmado"
            ? '<p class="fine-print">Pago confirmado · Nota de entrega pendiente de emisión.</p>'
            : "";
      const bsInfo = !demo && Number(order.totalBs) > 0
        ? `<p class="fine-print">Equivalente BCV: Bs ${money(order.totalBs)}${order.aplicaMayor ? " · Modalidad Mayor" : ""}</p>`
        : "";
      return `<article class="order-card">
        <div class="order-card-head"><div><span class="status-badge">${escapeHtml(status)}${demo ? " · [SIMULACIÓN]" : ""}</span><h2>${escapeHtml(demo ? order.id : order.numero)}</h2></div><strong>$${money(total)}</strong></div>
        <ul>${itemMarkup}</ul>
        <p>${escapeHtml(demo ? order.delivery : order.entrega)}</p>
        ${bsInfo}
        ${noteLink}
      </article>`;
    }).join("");
  }

  async function loadDashboard() {
    const orders = document.querySelector("[data-client-orders]");
    if (!orders) return;
    const sesion = window.authListo ? await window.authListo : null;
    const hasRealToken = Boolean(localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token"));
    const simulated = !hasRealToken ? window.bodyloveuDemo?.getCustomerData() : null;
    if (simulated && (!sesion || sesion.isDemo)) {
      renderOrders(orders, simulated.orders, true);
      return;
    }
    if (!hasRealToken) return;

    try {
      const result = await window.apiClient.getOrders();
      if (!Array.isArray(result)) throw new Error("La API devolvió un historial de pedidos inválido.");
      renderOrders(orders, result);
    } catch (error) {
      console.error("No se pudieron cargar tus pedidos:", error);
      orders.innerHTML = `<p class="form-error" role="alert">${escapeHtml(error.message || "No se pudieron cargar tus pedidos.")}</p>`;
    }
  }

  document.addEventListener("DOMContentLoaded", loadDashboard);
})();
