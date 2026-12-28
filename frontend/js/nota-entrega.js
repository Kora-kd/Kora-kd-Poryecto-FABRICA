(() => {
  "use strict";

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const money = value => Number(value || 0).toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const container = document.querySelector("[data-delivery-note]");

  function renderNote(note, demo = false) {
    const items = note.items.map(item => `<tr>
      <td>${escapeHtml(item.prenda || item.name)}</td>
      <td>${escapeHtml(item.talla && item.talla !== "UNICA" ? `${item.color} · Talla ${item.talla}` : item.color)}</td>
      <td>${escapeHtml(item.cantidad || item.quantity)}</td>
      <td>$${money(item.precio || item.price)}</td>
    </tr>`).join("");
    const total = demo
      ? note.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
      : Number(note.subtotal);
    container.innerHTML = `
      <p class="eyebrow">Comprobante de entrega</p>
      <h1>Nota de entrega</h1>
      ${demo ? '<p class="fine-print">[SIMULACIÓN] Documento ficticio; no es una nota fiscal.</p>' : ""}
      <dl>
        <div><dt>Número</dt><dd>${escapeHtml(note.numero || note.id)}</dd></div>
        <div><dt>Pedido</dt><dd>${escapeHtml(note.pedido || note.id)}</dd></div>
        <div><dt>Cliente</dt><dd>${escapeHtml(note.cliente)}</dd></div>
        <div><dt>Entrega</dt><dd>${escapeHtml(note.entrega || note.delivery)}</dd></div>
      </dl>
      <div class="responsive-table"><table><thead><tr><th>Prenda</th><th>Color</th><th>Cantidad</th><th>Precio unitario</th></tr></thead><tbody>${items}</tbody></table></div>
      <p class="subtotal-line"><strong>Total</strong><strong>$${money(total)}</strong></p>
      <button class="button button-primary" type="button" data-print-note>Imprimir nota</button>
      <a class="button button-outline" href="cliente.html">Volver a mis pedidos</a>`;
    container.querySelector("[data-print-note]").addEventListener("click", () => window.print());
  }

  async function loadNote() {
    if (window.authListo) await window.authListo;
    const params = new URLSearchParams(window.location.search);
    const simulatedOrderId = params.get("pedido");
    const number = params.get("numero");
    if (simulatedOrderId) {
      const order = window.bodyloveuDemo?.getCustomerOrder(simulatedOrderId);
      if (order) {
        renderNote({
          id: order.id,
          cliente: order.client,
          entrega: order.delivery,
          items: order.items,
        }, true);
        return;
      }
    }
    if (!number) {
      container.querySelector(".account-intro").textContent = "No se indicó el número de la nota de entrega.";
      return;
    }

    try {
      const note = await window.apiClient.getDeliveryNote(number);
      renderNote(note);
    } catch (error) {
      console.error("No se pudo cargar la nota de entrega:", error);
      container.querySelector(".account-intro").textContent = error.message || "No se pudo cargar la nota de entrega.";
    }
  }

  document.addEventListener("DOMContentLoaded", loadNote);
})();
