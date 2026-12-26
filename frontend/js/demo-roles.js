/**
 * MODO SIMULACIÓN TEMPORAL — BODYLOVEU
 * Para retirar este modo y dejar las pantallas limpias para producción:
 * 1. Eliminar la etiqueta <script src="js/demo-roles.js"></script> de los HTML.
 * 2. Borrar el archivo js/demo-roles.js y limpiar sessionStorage.
 */
(() => {
  "use strict";

  const SESSION_KEY = "bodyloveu_demo_session";
  const STATE_KEY = "bodyloveu_demo_state";
  const DISABLED_KEY = "bodyloveu_demo_disabled";
  const REAL_SESSION_KEY = "bodyloveu_sesion";
  const REAL_TOKEN_KEY = "bodyloveu_api_token";
  const ORIGINAL_STORAGE_GET = Storage.prototype.getItem;
  const CART_KEY = "bodyloveu_carrito";
  const COLOR_SUGGESTIONS_KEY = "bodyloveu_sugerencias_color";
  const STORE_WHATSAPP = "584145550192";
  const ROLES = [
    { id: "cliente", label: "Cliente", page: "cliente.html" },
    { id: "asesora", label: "Asesora de ventas", page: "asesora.html" },
    { id: "administradora", label: "Administradora", page: "administradora.html" },
    { id: "superadministrador", label: "Superadministrador", page: "super-administrador.html" }
  ];
  const COLORS = [
    { id: "negro", name: "Negro", hex: "#000000" },
    { id: "vinotinto", name: "Vinotinto", hex: "#650404" },
    { id: "rojo", name: "Rojo", hex: "#B90F0F" },
    { id: "blanco", name: "Blanco", hex: "#FFFFFF" },
    { id: "verde_militar", name: "Verde militar", hex: "#03341C" },
    { id: "azul_rey", name: "Azul rey", hex: "#1700AC" },
    { id: "marron", name: "Marrón", hex: "#371515" },
    { id: "beige", name: "Beige", hex: "#B5826A" }
  ];
  const TITLES = {
    pendiente: "Pendiente de pago",
    confirmado: "Pagado / Confirmado",
    cancelado: "Rechazado / Cancelado",
    incidencia: "Incidencia de stock"
  };

  function roleById(id) {
    return ROLES.find(role => role.id === id) || ROLES[0];
  }

  function handleInput(event) {
    if (event.target.id === "demo-sim-audit-action") renderAudit();
  }

  function simulatedProfile(roleId) {
    const role = roleById(roleId);
    const names = {
      cliente: ["Cliente de prueba", "cliente@bodyloveu.local", "demo-cliente"],
      asesora: ["Asesora de prueba", "asesora@bodyloveu.local", "demo-asesora"],
      administradora: ["Administradora de prueba", "admin@bodyloveu.local", "demo-admin"],
      superadministrador: ["Superadministrador de prueba", "superadmin@bodyloveu.local", "demo-super"]
    };
    const [nombre, correo, id] = names[role.id];
    return { id, nombre, correo, telefono: "0000-0000000", rol: role.id, isDemo: true };
  }

  function makeProducts() {
    return Array.from({ length: 8 }, (_, index) => ({
      id: `vestido_${String(index + 1).padStart(3, "0")}`,
      name: `Vestido ${String(index + 1).padStart(3, "0")}`,
      price: 15,
      variants: COLORS.map(color => color.id),
      image: `img/recortes/vestido-${String(index + 1).padStart(3, "0")}.png`
    }));
  }

  function makeInitialState() {
    return {
      users: ROLES.map(role => simulatedProfile(role.id)),
      products: makeProducts(),
      minimumWholesale: 6,
      orders: [
        { id: "BL-SIM-001", owner: "demo-cliente", client: "Cliente de prueba", status: "pendiente", method: "Pago Móvil", reference: "1234", delivery: "MRW nacional", advisor: "", items: [{ productId: "vestido_001", name: "Vestido 001", color: "Negro", quantity: 2, price: 15 }] },
        { id: "BL-SIM-002", owner: "demo-cliente", client: "Cliente de prueba", status: "confirmado", method: "Binance", reference: "5678", delivery: "Delivery", advisor: "demo-asesora", items: [{ productId: "vestido_006", name: "Vestido 006", color: "Vinotinto", quantity: 3, price: 15 }] },
        { id: "BL-SIM-003", owner: "demo-otro-cliente", client: "Otra clienta de prueba", status: "cancelado", method: "Pago Móvil", reference: "9012", delivery: "Retiro en tienda", advisor: "demo-asesora", items: [{ productId: "vestido_008", name: "Vestido 008", color: "Blanco", quantity: 1, price: 15 }] },
        { id: "BL-SIM-004", owner: "demo-otro-cliente", client: "Otra clienta de prueba", status: "incidencia", method: "Pago Móvil", reference: "3456", delivery: "Envío regional", advisor: "", items: [{ productId: "vestido_003", name: "Vestido 003", color: "Beige", quantity: 1, price: 15 }] }
      ],
      stockMovements: [],
      cart: [],
      audit: []
    };
  }

  function readSession() {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  }

  function readState() {
    const raw = sessionStorage.getItem(STATE_KEY);
    if (raw) return JSON.parse(raw);
    const state = makeInitialState();
    writeState(state);
    return state;
  }

  function writeState(state) {
    sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
  }

  function readColorSuggestions() {
    const raw = localStorage.getItem(COLOR_SUGGESTIONS_KEY);
    if (!raw) return [];
    const suggestions = JSON.parse(raw);
    if (!Array.isArray(suggestions)) throw new TypeError("El historial simulado de sugerencias no es válido.");
    return suggestions;
  }

  function writeColorSuggestions(suggestions) {
    localStorage.setItem(COLOR_SUGGESTIONS_KEY, JSON.stringify(suggestions));
  }

  function existingSuggestionDate(suggestions, userId, productId) {
    const latest = suggestions
      .filter(item => item.usuario_id === userId && item.prenda_id === productId)
      .sort((left, right) => Date.parse(right.creado_en) - Date.parse(left.creado_en))[0];
    return latest ? latest.creado_en : null;
  }

  function currentPage() {
    return decodeURIComponent(location.pathname).split(/[\\/]/).pop().toLowerCase() || "index.html";
  }

  function roleForPage() {
    const map = {
      "asesora.html": "asesora",
      "administradora.html": "administradora",
      "super-administrador.html": "superadministrador",
      "cliente.html": "cliente",
      "carrito.html": "cliente",
      "index.html": "cliente"
    };
    return map[currentPage()] || "";
  }

  function hasRealAuth() {
    return Boolean(ORIGINAL_STORAGE_GET.call(window.localStorage, REAL_TOKEN_KEY));
  }

  function startDefaultSession() {
    if (hasRealAuth() || sessionStorage.getItem(DISABLED_KEY) || readSession() || currentPage() === "login.html") return;
    if (ORIGINAL_STORAGE_GET.call(window.localStorage, REAL_SESSION_KEY)) return;
    const role = roleForPage();
    if (!role) return;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(simulatedProfile(role)));
    readState();
    audit("Inicio de simulación", `Entró como ${roleById(role).label}.`);
  }

  function installStorageBridge() {
    const originalGet = Storage.prototype.getItem;
    const originalSet = Storage.prototype.setItem;
    const originalRemove = Storage.prototype.removeItem;
    Storage.prototype.getItem = function (key) {
      if (this === window.localStorage && hasRealAuth()) {
        return originalGet.call(this, key);
      }
      const demo = this === window.localStorage ? readSession() : null;
      if (demo && key === REAL_SESSION_KEY) {
        const role = demo.rol === "superadministrador" && currentPage() === "carrito.html" ? "cliente" : demo.rol;
        return JSON.stringify({ ...demo, rol: role });
      }
      if (demo && key === CART_KEY) return JSON.stringify(readState().cart);
      return originalGet.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (this === window.localStorage && hasRealAuth()) {
        return originalSet.call(this, key, value);
      }
      if (this === window.localStorage && readSession() && key === CART_KEY) {
        const state = readState();
        state.cart = JSON.parse(value);
        writeState(state);
        return;
      }
      if (this === window.localStorage && readSession() && key === REAL_SESSION_KEY) return;
      return originalSet.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key) {
      if (this === window.localStorage && hasRealAuth()) {
        return originalRemove.call(this, key);
      }
      if (this === window.localStorage && readSession() && key === CART_KEY) {
        const state = readState();
        state.cart = [];
        writeState(state);
        return;
      }
      if (this === window.localStorage && readSession() && key === REAL_SESSION_KEY) return;
      return originalRemove.call(this, key);
    };
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function pageLabel() {
    return currentPage().replace(".html", "").replace(/-/g, " ");
  }

  function audit(action, detail) {
    const profile = readSession();
    if (!profile) return;
    const state = readState();
    state.audit.unshift({
      at: new Date().toISOString(),
      user: profile.nombre,
      role: profile.rol,
      page: pageLabel(),
      action,
      detail,
      isDemo: true
    });
    state.audit = state.audit.slice(0, 500);
    writeState(state);
    if (currentPage() === "super-administrador.html") renderAudit();
  }

  function installStyles() {
    if (document.getElementById("demo-sim-styles")) return;
    const style = document.createElement("style");
    style.id = "demo-sim-styles";
    style.textContent = `
      .demo-sim-toolbar{position:sticky;top:76px;z-index:19;padding:10px clamp(14px,5vw,72px);display:flex;align-items:center;justify-content:space-between;gap:12px;background:#3B1A2A;color:#fff}
      .demo-sim-toolbar form,.demo-sim-toolbar-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .demo-sim-toolbar strong,.demo-sim-toolbar label{font-size:12px}
      .demo-sim-toolbar select,.demo-sim-toolbar button{min-height:34px;padding:6px 10px;border:1px solid #FFDFEC;border-radius:8px;background:#fff;color:#3B1A2A;font:inherit;font-size:12px}
      .demo-sim-toolbar button{cursor:pointer;font-weight:700}
      .demo-sim-banner,.demo-sim-card,.demo-sim-document,.demo-sim-dialog{border:1px solid #F0D8E2;border-radius:14px;background:#fff}
      .demo-sim-banner{margin:0 0 16px;padding:12px 14px;background:#FFF3F8;color:#8E1046;font-size:12px;font-weight:700}
      .demo-sim-history{width:min(1180px,calc(100% - 40px));margin:0 auto 54px;display:grid;gap:16px}
      .demo-sim-section-head,.demo-sim-row-head,.demo-sim-actions,.demo-sim-filters{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .demo-sim-section-head h2,.demo-sim-section-head h3{margin:0}
      .demo-sim-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
      .demo-sim-card{padding:15px;min-width:0}
      .demo-sim-card p,.demo-sim-muted{color:#765D69;font-size:12px;line-height:1.55}
      .demo-sim-tag{display:inline-flex;padding:4px 8px;border-radius:20px;background:#FFDFEC;color:#8E1046;font-size:10px;font-weight:700}
      .demo-sim-button,.demo-sim-select,.demo-sim-input{min-height:38px;padding:8px 11px;border:1px solid #F0D8E2;border-radius:9px;background:#fff;color:#3B1A2A;font:inherit;font-size:12px}
      .demo-sim-button{cursor:pointer;font-weight:700}
      .demo-sim-button-primary{background:#8E1046;color:#fff}
      .demo-sim-button:disabled{opacity:.55;cursor:not-allowed}
      .demo-sim-table{display:grid;gap:8px}
      .demo-sim-table-row{padding:10px;border:1px solid #F0D8E2;border-radius:10px;display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;font-size:11px;overflow-wrap:anywhere}
      .demo-sim-form{display:grid;gap:8px}
      .demo-sim-form label,.demo-sim-checks label{font-size:12px;font-weight:700}
      .demo-sim-checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      .demo-sim-checks label{display:flex;align-items:center;gap:7px}
      .demo-sim-product-image{width:54px;height:72px;object-fit:contain;background:#fff;border-radius:8px}
      .demo-sim-chart{height:220px;padding:14px;display:flex;align-items:end;gap:8px;border:1px solid #F0D8E2;border-radius:12px;background:#FFFAFC}
      .demo-sim-bar{flex:1;min-width:0;display:grid;align-content:end;justify-items:center;gap:6px;height:100%;font-size:9px;text-align:center}
      .demo-sim-bar i{width:min(100%,34px);min-height:8px;border-radius:7px 7px 0 0;background:#FC4C94}
      .demo-sim-document{min-height:150px;padding:16px;display:grid;align-content:space-between;gap:10px;transform:perspective(800px) rotateX(var(--demo-tilt-x,0deg)) rotateY(var(--demo-tilt-y,0deg));transition:transform .18s ease;transform-style:preserve-3d}
      .demo-sim-dialog{width:min(560px,calc(100% - 28px));max-height:85vh;padding:20px;color:#3B1A2A;box-shadow:0 16px 42px #3B1A2A22}
      .demo-sim-dialog::backdrop{background:#3B1A2A88}
      .demo-sim-dialog h2{margin-top:0}
      .demo-sim-request-status{color:#8E1046;font-size:11px;font-weight:700}
      .demo-sim-purchase-hint{margin:6px 0;color:#8E1046;font-size:10px}
      .demo-sim-hidden{display:none!important}
      @media(max-width:600px){.demo-sim-toolbar{top:105px;align-items:flex-start;flex-direction:column}.demo-sim-toolbar form{width:100%}.demo-sim-toolbar select{flex:1;min-width:130px}.demo-sim-history{width:calc(100% - 28px)}.demo-sim-chart{height:180px}.demo-sim-filters>*{flex:1}}
      @media(prefers-reduced-motion:reduce){.demo-sim-document{transition:none}}
    `;
    document.head.appendChild(style);
  }

  function buildToolbar() {
    if (document.querySelector(".demo-sim-toolbar")) return;
    const active = readSession();
    const bar = document.createElement("section");
    bar.className = "demo-sim-toolbar";
    bar.setAttribute("aria-label", "Selector temporal de simulación");
    bar.innerHTML = `
      <strong>[SIMULACIÓN] ${active ? `Sesión: ${escapeHtml(roleById(active.rol).label)}` : "Sin sesión simulada"}</strong>
      <form data-demo-sim-role-form>
        <label for="demo-sim-role">Vista/rol</label>
        <select class="demo-sim-select" id="demo-sim-role" name="role">
          ${ROLES.map(role => `<option value="${role.id}" ${active?.rol === role.id ? "selected" : ""}>${role.label}</option>`).join("")}
        </select>
        <button type="submit">${active ? "Cambiar rol" : "Activar simulación"}</button>
        ${active ? '<button type="button" data-demo-sim-exit>Salir de simulación</button>' : ""}
      </form>`;
    const header = document.querySelector(".site-header");
    if (header) header.insertAdjacentElement("afterend", bar);
    else document.body.prepend(bar);
  }

  function decorateHeader() {
    const container = document.querySelector("[data-auth-header]");
    if (!container) return;
    const profile = readSession();
    const link = container.querySelector(".demo-sim-orders, a[href='cliente.html']");
    if (profile?.rol === "cliente" && !link) {
      const orders = document.createElement("a");
      orders.className = "header-link demo-sim-orders";
      orders.href = "cliente.html";
      orders.textContent = "Mis pedidos";
      const profileMenu = container.querySelector(".profile-menu");
      container.insertBefore(orders, profileMenu || null);
    } else if (profile?.rol !== "cliente" && link) {
      link.remove();
    }
    if (profile?.rol === "superadministrador" && currentPage() === "carrito.html") {
      const role = container.querySelector("[data-profile-role]");
      if (role) role.textContent = "Rol: Superadministrador [SIMULACIÓN]";
    }
  }

  function addBanner(main, text) {
    if (main.querySelector(".demo-sim-banner")) return;
    const banner = document.createElement("p");
    banner.className = "demo-sim-banner";
    banner.textContent = `[SIMULACIÓN] ${text}`;
    main.prepend(banner);
  }

  function orderTotal(order) {
    return order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  }

  function formatMoney(value) {
    return Number(value).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function orderItems(order) {
    return order.items.map(item => `<li>${item.quantity} × ${escapeHtml(item.name)} · ${escapeHtml(item.color)}</li>`).join("");
  }

  function paymentName(value) {
    return String(value).replace("Movil", "Móvil");
  }

  function renderCustomerHistory() {
    const profile = readSession();
    if (profile?.rol !== "cliente" || !["index.html", "carrito.html"].includes(currentPage())) return;
    const main = document.querySelector("main");
    if (!main) return;
    document.querySelector(".demo-sim-history")?.remove();
    const state = readState();
    const orders = state.orders.filter(order => order.owner === profile.id);
    const history = document.createElement("section");
    history.className = "demo-sim-history";
    history.id = "demo-sim-client-history";
    history.innerHTML = `
      <header class="demo-sim-section-head"><div><span class="demo-sim-tag">[SIMULACIÓN]</span><h2>Mis pedidos</h2></div><p class="demo-sim-muted">Actividad ficticia guardada solo en esta pestaña.</p></header>
      <section><h3>Historial de pedidos</h3><div class="demo-sim-grid">${orders.map(customerOrderCard).join("") || '<p class="demo-sim-card">Todavía no hay pedidos simulados.</p>'}</div></section>
      <section><h3>Notas del pedido</h3><div class="demo-sim-grid">${orders.slice(0, 2).map(documentCard).join("")}</div></section>`;
    main.appendChild(history);
    connectTilt(history);
  }

  function customerOrderCard(order) {
    return `<article class="demo-sim-card"><div class="demo-sim-row-head"><strong>${escapeHtml(order.id)}</strong><span class="demo-sim-tag">${TITLES[order.status]} · [SIMULACIÓN]</span></div><ul>${orderItems(order)}</ul><p>${escapeHtml(paymentName(order.method))} · ref. ${escapeHtml(order.reference)} · ${escapeHtml(order.delivery)}</p><strong>$${formatMoney(orderTotal(order))}</strong></article>`;
  }

  function documentCard(order) {
    return `<article class="demo-sim-document" data-demo-sim-tilt><strong>${escapeHtml(order.id)} · Nota de entrega</strong><span>${escapeHtml(order.client)} · ${escapeHtml(order.delivery)}</span><small>[SIMULACIÓN] No es un comprobante real ni fiscal.</small><button class="demo-sim-button" type="button" data-demo-sim-document="${escapeHtml(order.id)}" data-kind="entrega">Vista previa</button></article>
      <article class="demo-sim-document" data-demo-sim-tilt><strong>${escapeHtml(order.id)} · Nota de factura (no fiscal)</strong><span>${TITLES[order.status]} · $${formatMoney(orderTotal(order))}</span><small>[SIMULACIÓN] No es una factura fiscal.</small><button class="demo-sim-button" type="button" data-demo-sim-document="${escapeHtml(order.id)}" data-kind="factura">Vista previa</button></article>`;
  }

  function connectTilt(root) {
    root.querySelectorAll("[data-demo-sim-tilt]").forEach(card => {
      card.addEventListener("pointermove", event => {
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        card.style.setProperty("--demo-tilt-x", `${-y * 5}deg`);
        card.style.setProperty("--demo-tilt-y", `${x * 5}deg`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--demo-tilt-x", "0deg");
        card.style.setProperty("--demo-tilt-y", "0deg");
      });
    });
  }

  function advisorMetrics(state) {
    const counts = Object.keys(TITLES).map(status => state.orders.filter(order => order.status === status).length);
    return `<section class="role-metrics" aria-label="Resumen de pedidos simulados">${Object.entries(TITLES).map(([status, label], index) => `<article><span>${label}</span><strong>${counts[index]}</strong><small>[SIMULACIÓN] Actividad de prueba</small></article>`).join("")}</section>`;
  }

  function advisorOrder(order) {
    const controls = order.status === "pendiente"
      ? `<button class="button button-primary" type="button" data-demo-sim-confirm="${order.id}">Confirmar pago y descontar stock</button>`
      : "";
    return `<article class="order-card" data-status="${order.status}"><div class="order-card-head"><div><span class="status-badge status-${order.status === "confirmado" ? "confirmed" : order.status === "incidencia" ? "warning" : "pending"}">${TITLES[order.status]}</span><h2>${escapeHtml(order.id)} · [SIMULACIÓN]</h2></div><strong>$${formatMoney(orderTotal(order))}</strong></div><p>${escapeHtml(order.client)}</p><ul>${orderItems(order)}</ul><dl><div><dt>Entrega</dt><dd>${escapeHtml(order.delivery)}</dd></div><div><dt>Pago</dt><dd>${escapeHtml(paymentName(order.method))} · ref. ${escapeHtml(order.reference)}</dd></div></dl><p>${order.advisor ? `Atendió: ${escapeHtml(advisorName(order.advisor))}` : "Sin asesora asignada"}</p><div class="card-actions">${controls}<a class="button button-outline" href="https://wa.me/${STORE_WHATSAPP}" target="_blank" rel="noopener noreferrer" data-demo-sim-whatsapp>WhatsApp de la tienda</a></div></article>`;
  }

  function advisorName(id) {
    return readState().users.find(user => user.id === id)?.nombre || "Asesora de prueba";
  }

  function renderAdvisorPage() {
    // Sin simulación activa, la página muestra los pedidos reales.
    if (currentPage() !== "asesora.html" || !readSession()) return;
    const main = document.querySelector("main");
    const state = readState();
    const oldMetrics = main.querySelector(".role-metrics");
    const oldTabs = main.querySelector(".role-tabs");
    const oldGrid = main.querySelector(".role-grid");
    if (!oldMetrics || !oldGrid) return;
    oldMetrics.outerHTML = advisorMetrics(state);
    oldGrid.innerHTML = state.orders.map(advisorOrder).join("");
    addBanner(main, "Los pedidos, referencias y movimientos mostrados son ficticios; no se consulta ni modifica inventario real.");
  }

  function productRow(product) {
    const variants = product.variants.map(id => COLORS.find(color => color.id === id)?.name || id).join(", ");
    const image = product.image || "img/recortes/vestido-001.png";
    return `<article class="garment-row"><img src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}"><div><h3>${escapeHtml(product.name)}</h3><p>$${formatMoney(product.price)} · ${product.variants.length} variantes</p><p>${escapeHtml(variants)}</p></div><button class="button button-outline" type="button" data-demo-sim-edit="${escapeHtml(product.id)}">Editar</button></article>`;
  }

  function advisorRows(state) {
    return state.users.filter(user => user.rol === "asesora").map(user => {
      const orders = state.orders.filter(order => order.advisor === user.id);
      const confirmed = orders.filter(order => order.status === "confirmado").length;
      return `<article class="demo-sim-card"><strong>${escapeHtml(user.nombre)} · [SIMULACIÓN]</strong><p>${orders.length} pedidos atendidos · ${confirmed} confirmados</p><a class="demo-sim-button" href="https://wa.me/${STORE_WHATSAPP}" target="_blank" rel="noopener noreferrer" data-demo-sim-whatsapp>WhatsApp de la tienda</a></article>`;
    }).join("");
  }

  function chartValues(period) {
    const data = {
      Diario: [3, 2, 1, 1, 0, 0, 0, 0],
      Semanal: [14, 11, 8, 7, 5, 4, 3, 2],
      Mensual: [42, 35, 29, 22, 18, 14, 10, 7]
    };
    return data[period] || data.Diario;
  }

  function chartMarkup(period) {
    const values = chartValues(period);
    const max = Math.max(...values, 1);
    return `<div class="demo-sim-chart" aria-label="Gráfico simulado de prendas más vendidas">${values.map((value, index) => `<div class="demo-sim-bar"><span>${value}</span><i style="height:${Math.max(4, value / max * 80)}%"></i><span>V${String(index + 1).padStart(3, "0")}</span></div>`).join("")}</div>`;
  }

  function renderAdminPage() {
    // Sin simulación activa, la página muestra los productos reales.
    if (currentPage() !== "administradora.html" || !readSession()) return;
    const main = document.querySelector("main");
    const state = readState();
    const catalog = main.querySelector(".catalog-manager");
    const config = main.querySelector(".config-card");
    const advisors = main.querySelector(".advisor-board");
    const report = main.querySelector(".admin-report");
    if (!catalog || !config || !advisors || !report) return;
    catalog.innerHTML = `<div class="role-section-head"><div><p class="eyebrow">Catálogo · [SIMULACIÓN]</p><h2>Prendas y variantes</h2></div><span>${state.products.length} vestidos</span></div><div class="garment-list">${state.products.map(productRow).join("")}</div><button class="demo-sim-button demo-sim-button-primary" type="button" data-demo-sim-add>Agregar vestido</button>`;
    const headingAdd = main.querySelector(".role-heading [data-admin-new]");
    if (headingAdd) {
      headingAdd.removeAttribute("href");
      headingAdd.dataset.demoSimAdd = "";
    }
    renderAdminConfig(config, state);
    advisors.innerHTML = `<div><p class="eyebrow">Equipo de ventas · [SIMULACIÓN]</p><h2>Asesoras registradas</h2><p class="demo-sim-muted">Sin rankings competitivos; actividad de prueba.</p></div><div class="demo-sim-grid">${advisorRows(state)}</div>`;
    renderAdminReport(report, state);
    addBanner(main, "Los productos, parámetros y reportes se guardan únicamente en sessionStorage; no afectan el catálogo real.");
  }

  function renderAdminConfig(config, state) {
    config.innerHTML = `<p class="eyebrow">Parámetros · [SIMULACIÓN]</p><h2>Reglas configurables</h2><label for="demo-sim-min">Mínimo mayorista provisional</label><input id="demo-sim-min" class="demo-sim-input" type="number" min="1" value="${state.minimumWholesale}"><small>Valor de prueba: 6 unidades. No aplica precios; [PENDIENTE-02] debe confirmarse.</small><p class="fine-print">Stock inicial: [PENDIENTE-03] sigue pendiente.</p><button class="demo-sim-button demo-sim-button-primary" type="button" data-demo-sim-save-min>Guardar en esta simulación</button>`;
  }

  function renderAdminReport(report, state) {
    const period = state.reportPeriod || "Diario";
    report.innerHTML = `<div class="role-section-head"><div><p class="eyebrow">Pedidos confirmados · [SIMULACIÓN]</p><h2>Prenda más vendida</h2></div><div class="demo-sim-filters">${["Diario", "Semanal", "Mensual"].map(name => `<button class="demo-sim-button ${period === name ? "demo-sim-button-primary" : ""}" type="button" data-demo-sim-period="${name}">${name}</button>`).join("")}</div></div>${chartMarkup(period)}<p class="demo-sim-muted">Periodo: ${period} · datos ficticios, no representan ventas reales.</p>`;
  }

  function renderSuperPage() {
    // Sin simulación activa o con sesión real autenticada, conserva la vista real del superadministrador.
    if (currentPage() !== "super-administrador.html" || !readSession() || hasRealAuth()) return;
    const main = document.querySelector("main");
    const state = readState();
    const usersBox = main.querySelector(".admin-table-card");
    const auditBox = main.querySelector(".audit-card");
    const quickLinks = main.querySelector(".quick-links");
    if (!usersBox || !auditBox) return;
    renderUsers(usersBox, state);
    if (quickLinks && !quickLinks.querySelector('[href="super-administrador.html"]')) {
      quickLinks.insertAdjacentHTML("beforeend", '<a class="button button-outline" href="super-administrador.html">Superadministrador</a>');
    }
    const filters = auditBox.querySelector(".audit-filters");
    if (filters) filters.innerHTML = `<label for="demo-sim-audit-role">Rol</label><select class="demo-sim-select" id="demo-sim-audit-role"><option value="">Todos</option>${ROLES.map(role => `<option value="${role.id}">${role.label}</option>`).join("")}</select><label for="demo-sim-audit-action">Acción</label><input class="demo-sim-input" id="demo-sim-audit-action" type="search" placeholder="Filtrar acciones">`;
    auditBox.querySelector(".responsive-table").innerHTML = '<div class="demo-sim-table" data-demo-sim-audit-list></div>';
    addBanner(main, "Usuarios, acciones y registros son ficticios; esta bitácora no es una auditoría de producción.");
    renderAudit();
  }

  function renderUsers(container, state) {
    container.innerHTML = `<div class="role-section-head"><div><p class="eyebrow">RBAC · [SIMULACIÓN]</p><h2>Usuarios y roles</h2></div><button class="demo-sim-button demo-sim-button-primary" type="button" data-demo-sim-user-add>Crear usuario de prueba</button></div><div class="demo-sim-table">${state.users.map(user => `<div class="demo-sim-table-row"><strong>${escapeHtml(user.nombre)}</strong><span>${escapeHtml(user.correo)}</span><select class="demo-sim-select" data-demo-sim-user-role="${escapeHtml(user.id)}" aria-label="Rol de ${escapeHtml(user.nombre)}">${ROLES.map(role => `<option value="${role.id}" ${user.rol === role.id ? "selected" : ""}>${role.label}</option>`).join("")}</select></div>`).join("")}</div><p class="demo-sim-muted">La asignación no modifica cuentas reales.</p>`;
  }

  function renderAudit() {
    const list = document.querySelector("[data-demo-sim-audit-list]");
    if (!list) return;
    const state = readState();
    const role = document.getElementById("demo-sim-audit-role")?.value || "";
    const query = document.getElementById("demo-sim-audit-action")?.value.trim().toLowerCase() || "";
    const rows = state.audit.filter(entry => (!role || entry.role === role)
      && (!query || `${entry.action} ${entry.detail}`.toLowerCase().includes(query)));
    list.innerHTML = rows.map(entry => `<div class="demo-sim-table-row"><time>${new Date(entry.at).toLocaleString("es-VE")}</time><strong>${escapeHtml(entry.user)}</strong><span>${escapeHtml(roleById(entry.role).label)}</span><span>${escapeHtml(entry.page)}</span><span>${escapeHtml(entry.action)}</span><span>${escapeHtml(entry.detail)}</span></div>`).join("") || '<p class="demo-sim-muted">No hay acciones para este filtro.</p>';
  }

  function addBannerForRolePage() {
    const main = document.querySelector("main");
    if (!main || !readSession() || main.querySelector(".demo-sim-banner")) return;
    const messages = {
      "asesora.html": "Pedidos, solicitudes y movimientos son datos ficticios.",
      "administradora.html": "Catálogo y parámetros son temporales y no modifican datos reales.",
      "super-administrador.html": "La gestión y auditoría se limitan a esta simulación."
    };
    const message = messages[currentPage()];
    if (message) addBanner(main, message);
  }

  function renderScreens() {
    renderCustomerHistory();
    renderAdvisorPage();
    renderAdminPage();
    renderSuperPage();
    addBannerForRolePage();
    decorateHeader();
  }

  window.bodyloveuDemo = {
    getColorSuggestions() {
      const profile = readSession();
      if (!profile || !["cliente", "administradora", "superadministrador", "asesora", "almacenista"].includes(profile.rol)) {
        throw new Error("No tienes permiso para consultar sugerencias.");
      }
      const suggestions = readColorSuggestions();
      return JSON.parse(JSON.stringify(["cliente", "asesora", "almacenista"].includes(profile.rol)
        ? suggestions.filter(item => item.usuario_id === profile.id)
        : suggestions));
    },
    createColorSuggestion(data) {
      const profile = readSession();
      if (!profile || !["cliente", "administradora", "superadministrador", "asesora", "almacenista"].includes(profile.rol)) {
        throw new Error("Inicia sesión con una cuenta autorizada para sugerir un color.");
      }
      const productId = String(data.prenda_id || "");
      const color = String(data.color_sugerido || "").trim();
      const note = String(data.nota || "").trim();
      if (!/^[a-z0-9_]{3,30}$/i.test(productId) || color.length < 2 || color.length > 80 || note.length > 1000) {
        throw new Error("La prenda, el color o la nota no son válidos.");
      }
      const suggestions = readColorSuggestions();
      const existente_en = existingSuggestionDate(suggestions, profile.id, productId);
      if (existente_en) {
        const error = new Error("Ya enviaste una sugerencia para este vestido.");
        error.disponible_en = existente_en;
        throw error;
      }
      const product = (typeof PRENDAS !== "undefined" ? PRENDAS : []).find(item => item.id === productId);
      const suggestion = {
        id: `demo-suggestion-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        usuario_id: profile.id,
        prenda_id: productId,
        prenda_codigo: productId,
        prenda_nombre: product?.nombre || productId,
        nombre_prenda: product?.nombre || productId,
        usuario_nombre: profile.nombre,
        color_sugerido: color,
        nota: note || null,
        estado: "PENDIENTE",
        respuesta_staff: null,
        respondido_por: null,
        respondido_por_nombre: null,
        creado_en: new Date().toISOString(),
        respondido_en: null,
      };
      suggestions.unshift(suggestion);
      writeColorSuggestions(suggestions);
      audit("Envió sugerencia de color", `${suggestion.prenda_nombre}: ${color}.`);
      return JSON.parse(JSON.stringify(suggestion));
    },
    respondColorSuggestion(id, data) {
      const profile = readSession();
      if (!profile || !["administradora", "superadministrador"].includes(profile.rol)) {
        throw new Error("No tienes permiso para gestionar sugerencias.");
      }
      const estados = ["EN_REVISION", "APROBADA", "DESCARTADA"];
      const estado = String(data.estado || "");
      const respuesta = String(data.respuesta_staff || "").trim();
      if (!estados.includes(estado) || respuesta.length > 1000) {
        throw new Error("El estado o la respuesta no son válidos.");
      }
      const suggestions = readColorSuggestions();
      const suggestion = suggestions.find(item => item.id === id);
      if (!suggestion) throw new Error("La sugerencia ya no está disponible.");
      Object.assign(suggestion, {
        estado,
        respuesta_staff: respuesta || suggestion.respuesta_staff,
        respondido_por: profile.id,
        respondido_por_nombre: profile.nombre,
        respondido_en: new Date().toISOString(),
      });
      writeColorSuggestions(suggestions);
      audit("Respondió sugerencia de color", `${suggestion.prenda_nombre}: ${estado}.`);
      return JSON.parse(JSON.stringify(suggestion));
    },
    getCustomerData() {
      const profile = readSession();
      if (profile?.rol !== "cliente") return null;
      const state = readState();
      return {
        orders: state.orders
          .filter(order => order.owner === profile.id)
          .map(order => JSON.parse(JSON.stringify(order))),
      };
    },
    getCustomerOrder(id) {
      const profile = readSession();
      if (profile?.rol !== "cliente") return null;
      const order = readState().orders.find(item => item.id === id && item.owner === profile.id);
      return order ? JSON.parse(JSON.stringify(order)) : null;
    },
  };

  function updatePermissions() {
    const profile = readSession();
    const canPurchase = !profile || profile.rol === "cliente";
    document.querySelectorAll("[data-add-cart]").forEach(button => {
      if (button.disabled !== !canPurchase) button.disabled = !canPurchase;
      button.setAttribute("aria-disabled", String(!canPurchase));
      const card = button.closest(".product-card");
      if (card && !canPurchase && !card.querySelector(".demo-sim-purchase-hint")) {
        const hint = document.createElement("p");
        hint.className = "demo-sim-purchase-hint";
        hint.textContent = "[SIMULACIÓN] La compra está habilitada solo para clientes.";
        button.insertAdjacentElement("afterend", hint);
      }
    });
  }

  function navigateToRole(roleId) {
    const role = roleById(roleId);
    window.location.href = role.page;
  }

  function activateRole(roleId) {
    const profile = simulatedProfile(roleId);
    sessionStorage.removeItem(DISABLED_KEY);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(profile));
    readState();
    audit("Cambio de rol simulado", `Sesión activada como ${roleById(roleId).label}.`);
    navigateToRole(roleId);
  }

  function notify(message) {
    let node = document.querySelector("[data-demo-sim-notice]");
    if (!node) {
      node = document.createElement("div");
      node.className = "demo-sim-banner";
      node.dataset.demoSimNotice = "";
      node.setAttribute("role", "status");
      document.body.appendChild(node);
    }
    node.textContent = `[SIMULACIÓN] ${message}`;
    window.clearTimeout(node.timer);
    node.timer = window.setTimeout(() => node.remove(), 3500);
  }

  function closeSimulation() {
    audit("Fin de simulación", "Se cerró la sesión temporal.");
    sessionStorage.setItem(DISABLED_KEY, "1");
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(STATE_KEY);
    location.reload();
  }

  function handleToolbarSubmit(event) {
    if (!event.target.matches("[data-demo-sim-role-form]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    activateRole(new FormData(event.target).get("role"));
  }

  function handleProfileSubmit(event) {
    const form = event.target;
    if (!form.matches("[data-profile-form]") || !readSession()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const profile = readSession();
    const data = new FormData(form);
    profile.nombre = String(data.get("nombre") || "").trim();
    profile.telefono = String(data.get("telefono") || "").trim();
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(profile));
    form.closest("[data-auth-header]").querySelector("[data-profile-name]").textContent = profile.nombre;
    audit("Actualizó perfil simulado", `Nombre: ${profile.nombre}.`);
    notify("Perfil actualizado solo en esta pestaña.");
  }

  function handleLoginSubmit(event) {
    if (!event.target.matches('[data-form="login"], [data-form="register"]') || !readSession()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    notify("Usa el selector temporal de rol; no se validan ni guardan credenciales.");
  }

  function checkout(event) {
    if (!event.target.closest("[data-checkout-whatsapp]")) return;
    if (readSession() && readSession().rol !== "cliente") {
      event.preventDefault();
      event.stopImmediatePropagation();
      return notify("Solo el rol Cliente puede crear pedidos simulados.");
    }
    if (!readSession()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const cart = readState().cart;
    if (!cart.length) return notify("Agrega una prenda antes de crear un pedido simulado.");
    const reference = document.querySelector("#referencia")?.value.trim() || "";
    if (!/^\d{4}$/.test(reference)) return notify("Ingresa los últimos 4 dígitos de referencia.");
    createSimulatedOrder(cart, reference);
  }

  function createSimulatedOrder(cart, reference) {
    const profile = readSession();
    const state = readState();
    const items = cart.map(item => ({
      productId: item.prendaId, name: item.nombre, color: item.colorNombre,
      quantity: item.cantidad, price: item.precio
    }));
    const order = {
      id: `BL-SIM-${String(state.orders.length + 1).padStart(3, "0")}`,
      owner: profile.id, client: profile.nombre, status: "pendiente",
      method: document.querySelector('[name="pago"]:checked')?.value || "Pago Móvil",
      reference, delivery: document.querySelector('[name="entrega"]:checked')?.value || "Por coordinar",
      advisor: "", items
    };
    state.orders.unshift(order);
    state.cart = [];
    writeState(state);
    audit("Creó pedido simulado", `${order.id} · referencia ${reference}.`);
    document.querySelector("#referencia").value = "";
    if (typeof window.renderizarCarrito === "function") window.renderizarCarrito();
    document.querySelectorAll("[data-cart-count]").forEach(node => { node.textContent = "0"; });
    renderCustomerHistory();
    notify(`${order.id} quedó Pendiente de pago. No se envió ningún mensaje ni se descontó stock real.`);
  }

  function confirmOrder(id) {
    const profile = readSession();
    if (!["asesora", "superadministrador"].includes(profile?.rol)) {
      return notify("Solo una asesora o superadministrador puede simular esta acción.");
    }
    const state = readState();
    const order = state.orders.find(item => item.id === id);
    if (!order || order.status !== "pendiente") return notify("El pedido no está pendiente de pago.");
    order.status = "confirmado";
    order.advisor = profile.id;
    order.confirmedBy = profile.nombre;
    order.items.forEach(item => state.stockMovements.push({
      orderId: id, productId: item.productId, color: item.color, delta: -item.quantity, isDemo: true
    }));
    writeState(state);
    audit("Confirmó pago y descontó stock simulado", `${id}; existencia real no calculada por [PENDIENTE-03].`);
    renderAdvisorPage();
    renderCustomerHistory();
    notify("Pago confirmado en la simulación. El movimiento no modifica inventario real.");
  }

  function openDocument(id, kind) {
    const order = readState().orders.find(item => item.id === id);
    if (!order) return;
    const dialog = ensureDialog();
    const title = kind === "factura" ? "Nota de factura (no fiscal)" : "Nota de entrega";
    dialog.innerHTML = `<h2>${title}</h2><p><strong>[SIMULACIÓN] · ${escapeHtml(order.id)}</strong></p><p>Cliente: ${escapeHtml(order.client)}</p><ul>${orderItems(order)}</ul><p>Entrega: ${escapeHtml(order.delivery)}</p><p>Pago: ${escapeHtml(paymentName(order.method))} · ref. ${escapeHtml(order.reference)}</p><p>Total simulado: $${formatMoney(orderTotal(order))}</p><small>No es un documento real ni fiscal.</small><form method="dialog"><button class="demo-sim-button demo-sim-button-primary">Cerrar vista previa</button></form>`;
    dialog.showModal();
    audit("Abrió nota simulada", `${title} de ${id}.`);
  }

  function ensureDialog() {
    let dialog = document.querySelector(".demo-sim-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "demo-sim-dialog";
      document.body.appendChild(dialog);
    }
    return dialog;
  }

  function openProductEditor(productId) {
    const state = readState();
    const product = state.products.find(item => item.id === productId);
    const isNew = !product;
    const entry = product || { id: `vestido_${String(state.products.length + 1).padStart(3, "0")}`, name: "", price: 15, variants: COLORS.map(color => color.id), image: "" };
    const dialog = ensureDialog();
    dialog.innerHTML = `<h2>${isNew ? "Agregar vestido" : "Editar vestido"} · [SIMULACIÓN]</h2><form class="demo-sim-form" data-demo-sim-product-form data-product-id="${escapeHtml(entry.id)}"><label for="demo-sim-name">Nombre</label><input class="demo-sim-input" id="demo-sim-name" name="name" required value="${escapeHtml(entry.name)}"><label for="demo-sim-price">Precio de prueba</label><input class="demo-sim-input" id="demo-sim-price" name="price" type="number" min="0" step="0.01" required value="${entry.price}"><fieldset class="demo-sim-checks"><legend>Variantes Prenda + Color</legend>${COLORS.map(color => `<label><input type="checkbox" name="colors" value="${color.id}" ${entry.variants.includes(color.id) ? "checked" : ""}>${color.name}</label>`).join("")}</fieldset><p class="demo-sim-muted">Edición temporal; no cambia el catálogo real.</p><div class="demo-sim-actions"><button class="demo-sim-button demo-sim-button-primary" type="submit">Guardar en simulación</button><button class="demo-sim-button" type="button" data-demo-sim-close>Cerrar</button></div></form>`;
    dialog.showModal();
  }

  function openUserEditor() {
    const dialog = ensureDialog();
    dialog.innerHTML = `<h2>Crear usuario de prueba</h2><form class="demo-sim-form" data-demo-sim-user-form><label for="demo-sim-user-name">Nombre</label><input class="demo-sim-input" id="demo-sim-user-name" name="name" required><label for="demo-sim-user-email">Correo de prueba</label><input class="demo-sim-input" id="demo-sim-user-email" name="email" type="email" required><label for="demo-sim-user-role-new">Rol</label><select class="demo-sim-select" id="demo-sim-user-role-new" name="role">${ROLES.map(role => `<option value="${role.id}">${role.label}</option>`).join("")}</select><p class="demo-sim-muted">No se crea contraseña ni cuenta real.</p><div class="demo-sim-actions"><button class="demo-sim-button demo-sim-button-primary" type="submit">Guardar usuario simulado</button><button class="demo-sim-button" type="button" data-demo-sim-close>Cerrar</button></div></form>`;
    dialog.showModal();
  }

  function saveUser(event) {
    const form = event.target;
    if (!form.matches("[data-demo-sim-user-form]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const data = new FormData(form);
    const state = readState();
    const email = String(data.get("email")).trim().toLowerCase();
    if (state.users.some(user => user.correo.toLowerCase() === email)) return notify("Ese correo ya existe en las cuentas simuladas.");
    const user = {
      id: `demo-user-${Date.now()}`, nombre: String(data.get("name")).trim(),
      correo: email, telefono: "", rol: String(data.get("role")), isDemo: true
    };
    state.users.push(user);
    writeState(state);
    audit("Creó usuario simulado", `${user.nombre} · ${roleById(user.rol).label}.`);
    document.querySelector(".demo-sim-dialog")?.close();
    renderSuperPage();
    notify("Usuario de prueba creado solo en sessionStorage.");
  }

  function saveProduct(event) {
    const form = event.target;
    if (!form.matches("[data-demo-sim-product-form]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const data = new FormData(form);
    if (!data.getAll("colors").length) return notify("Selecciona al menos un color para el vestido.");
    const state = readState();
    const id = form.dataset.productId;
    const existing = state.products.find(item => item.id === id);
    const product = existing || { id, image: "" };
    product.name = String(data.get("name")).trim();
    product.price = Number(data.get("price"));
    product.variants = data.getAll("colors");
    if (existing) Object.assign(existing, product);
    else state.products.push(product);
    writeState(state);
    audit(existing ? "Editó vestido" : "Agregó vestido", `${product.name} · ${product.variants.length} variantes.`);
    document.querySelector(".demo-sim-dialog")?.close();
    renderAdminPage();
    notify("Catálogo de prueba actualizado solo en sessionStorage.");
  }

  function saveWholesaleMinimum() {
    const value = Number(document.getElementById("demo-sim-min")?.value);
    if (!Number.isInteger(value) || value < 1) return notify("El mínimo de prueba debe ser un entero mayor que cero.");
    const state = readState();
    state.minimumWholesale = value;
    writeState(state);
    audit("Cambió mínimo mayorista simulado", `${value} unidades; [PENDIENTE-02] no resuelto.`);
    notify("Parámetro de prueba guardado; no aplica precios mayoristas.");
  }

  function changeReportPeriod(period) {
    const state = readState();
    state.reportPeriod = period;
    writeState(state);
    audit("Filtró reporte de ventas", `Periodo ${period}.`);
    renderAdminPage();
  }

  function changeUserRole(select) {
    const state = readState();
    const user = state.users.find(item => item.id === select.dataset.demoSimUserRole);
    if (!user || !ROLES.some(role => role.id === select.value)) return;
    const oldRole = user.rol;
    user.rol = select.value;
    writeState(state);
    audit("Asignó rol simulado", `${user.nombre}: ${roleById(oldRole).label} → ${roleById(user.rol).label}.`);
    renderSuperPage();
    notify("Rol de prueba actualizado; no se modificó ninguna cuenta real.");
  }

  function handleClick(event) {
    const target = event.target;
    const exit = target.closest("[data-demo-sim-exit]");
    if (exit) return closeSimulation();
    const confirm = target.closest("[data-demo-sim-confirm]");
    if (confirm) return confirmOrder(confirm.dataset.demoSimConfirm);
    const documentButton = target.closest("[data-demo-sim-document]");
    if (documentButton) return openDocument(documentButton.dataset.demoSimDocument, documentButton.dataset.kind);
    const edit = target.closest("[data-demo-sim-edit]");
    if (edit) return openProductEditor(edit.dataset.demoSimEdit);
    if (target.closest("[data-demo-sim-add]")) return openProductEditor("");
    if (target.closest("[data-demo-sim-user-add]")) return openUserEditor();
    if (target.closest("[data-demo-sim-save-min]")) return saveWholesaleMinimum();
    const period = target.closest("[data-demo-sim-period]");
    if (period) return changeReportPeriod(period.dataset.demoSimPeriod);
    if (target.closest("[data-demo-sim-close]")) return document.querySelector(".demo-sim-dialog")?.close();
    if (target.closest("[data-demo-sim-whatsapp]")) audit("Abrió WhatsApp de la tienda", STORE_WHATSAPP);
    const addCart = target.closest("[data-add-cart]");
    if (addCart && readSession()?.rol === "cliente") audit("Agregó producto al carrito", addCart.dataset.addCart);
    const cartAction = target.closest("[data-cart-plus], [data-cart-minus], [data-cart-remove]");
    if (cartAction && readSession()?.rol === "cliente") audit("Actualizó carrito simulado", cartAction.getAttributeNames().join(", "));
    const demoAction = target.closest("[data-demo-action]");
    if (demoAction) audit("Ejecutó acción de maqueta", demoAction.dataset.demoAction);
    const anchor = target.closest("a[href]");
    if (anchor && !anchor.matches("[data-demo-sim-whatsapp]") && !anchor.getAttribute("href").startsWith("#")) {
      audit("Navegó a otra pantalla", anchor.getAttribute("href"));
    }
  }

  function handleChange(event) {
    const target = event.target;
    if (target.matches("[data-demo-sim-user-role]")) changeUserRole(target);
    if (target.id === "demo-sim-audit-role" || target.id === "demo-sim-audit-action") renderAudit();
  }

  function handleCaptureClick(event) {
    const target = event.target;
    if (target.closest("[data-logout]") && readSession()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSimulation();
      return;
    }
    const addCart = target.closest("[data-add-cart]");
    if (addCart && readSession()?.rol !== "cliente") {
      event.preventDefault();
      event.stopImmediatePropagation();
      notify("La compra simulada está reservada al rol Cliente.");
      return;
    }
    if (target.closest("[data-checkout-whatsapp]")) checkout(event);
  }

  function handleCaptureSubmit(event) {
    handleToolbarSubmit(event);
    if (event.defaultPrevented) return;
    handleProfileSubmit(event);
    if (event.defaultPrevented) return;
    handleLoginSubmit(event);
    if (event.defaultPrevented) return;
    saveProduct(event);
    if (event.defaultPrevented) return;
    saveUser(event);
  }

  function observeChanges() {
    const header = document.querySelector("[data-auth-header]");
    if (header) new MutationObserver(decorateHeader).observe(header, { childList: true, subtree: true });
    const observer = new MutationObserver(updatePermissions);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function start() {
    if (hasRealAuth()) return;
    installStyles();
    buildToolbar();
    renderScreens();
    updatePermissions();
    observeChanges();
    document.addEventListener("submit", handleCaptureSubmit, true);
    document.addEventListener("click", handleCaptureClick, true);
    document.addEventListener("click", handleClick);
    document.addEventListener("change", handleChange);
    document.addEventListener("input", handleInput);
  }

  startDefaultSession();
  installStorageBridge();
  document.addEventListener("DOMContentLoaded", start);
})();
