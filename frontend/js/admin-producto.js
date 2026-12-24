(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const form = $("form-prenda");
  let code = new URLSearchParams(window.location.search).get("codigo");
  let product = null;
  let colors = [];

  function showError(message) {
    const output = $("form-error");
    output.className = "form-error ancho";
    output.textContent = message;
    output.hidden = false;
  }

  function hideError() {
    const output = $("form-error");
    output.className = "form-error ancho";
    output.textContent = "";
    output.hidden = true;
  }

  function drawColors(existing = []) {
    const linked = new Map(existing.map(color => [color.id_color, color]));
    $("color-options").innerHTML = colors.map(color => {
      const current = linked.get(color.id_color);
      const checked = Boolean(current);
      const stock = current?.stock ?? 0;
      return `<label class="catalog-color-option">
        <input type="checkbox" data-color="${color.id_color}" ${checked ? "checked" : ""} ${checked ? "disabled" : ""}>
        <span class="catalog-color-swatch" style="--swatch:${escaparHtml(color.codigo_hex || "#D8C8CF")}" aria-hidden="true"></span>
        <span class="catalog-color-name">${escaparHtml(color.nombre_color)}</span>
        <span class="catalog-stock-input"><span>Stock</span>
          <input type="number" min="0" max="10000000" step="1" value="${stock}"
            data-stock="${color.id_color}" ${checked ? "" : "disabled"} aria-label="Stock de ${escaparHtml(color.nombre_color)}">
        </span>
      </label>`;
    }).join("") || '<p class="empty-state">No hay colores registrados en la base aprobada.</p>';
  }

  function fillForm() {
    if (!product) return;
    const fields = form.elements;
    fields.nombre.value = product.nombre;
    fields.descripcion.value = product.descripcion;
    fields.id_categoria.value = String(product.id_categoria);
    fields.minimo_mayor_n.value = product.minimo_mayor_n;
    fields.precio_detal_usd.value = product.precio_detal_usd ?? product.precio_detal;
    fields.precio_mayor_usd.value = product.precio_mayor_usd ?? product.precio_mayor;
    fields.activa.checked = product.activa;
    $("titulo").textContent = "Editar prenda";
    $("estado").textContent = product.activa ? "Publicada" : "Borrador";
    $("estado").className = `status-badge ${product.activa ? "status-confirmed" : "status-pending"}`;
  }

  function chosenColors() {
    return [...document.querySelectorAll("[data-color]")]
      .filter(checkbox => checkbox.checked)
      .map(checkbox => {
        const stock = document.querySelector(`[data-stock="${checkbox.dataset.color}"]`);
        return { id_color: Number(checkbox.dataset.color), stock: Number(stock.value) };
      });
  }

  async function load() {
    const [options, existing] = await Promise.all([
      window.apiClient.request("/prendas/opciones"),
      code ? window.apiClient.admin("GET", `/productos/${encodeURIComponent(code)}`) : Promise.resolve(null),
    ]);
    colors = options.colores;
    product = existing;

    const category = form.elements.id_categoria;
    category.innerHTML = options.categorias.map(item =>
      `<option value="${item.id_categoria}">${escaparHtml(item.nombre_categoria)}</option>`).join("");
    fillForm();
    drawColors(product?.colores || []);
  }

  form.addEventListener("change", event => {
    const checkbox = event.target.closest("[data-color]");
    if (!checkbox) return;
    const stock = document.querySelector(`[data-stock="${checkbox.dataset.color}"]`);
    stock.disabled = !checkbox.checked;
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    hideError();
    if (!form.reportValidity()) return;

    const fields = form.elements;
    const body = {
      nombre: fields.nombre.value.trim(),
      descripcion: fields.descripcion.value.trim(),
      id_categoria: Number(fields.id_categoria.value),
      minimo_mayor_n: Number(fields.minimo_mayor_n.value),
      precio_detal_usd: Number(fields.precio_detal_usd.value),
      precio_mayor_usd: Number(fields.precio_mayor_usd.value),
      activa: fields.activa.checked,
      colores: chosenColors(),
    };
    if (!body.colores.length) {
      showError("Selecciona al menos un color para la prenda.");
      return;
    }

    const submit = event.submitter || form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      product = product
        ? await window.apiClient.admin("PATCH", `/productos/${encodeURIComponent(code)}`, { body })
        : await window.apiClient.admin("POST", "/productos", { body });
      if (!code) {
        code = product.codigo;
        window.history.replaceState(null, "", `?codigo=${encodeURIComponent(product.codigo)}`);
      }
      $("titulo").textContent = "Editar prenda";
      $("estado").textContent = product.activa ? "Publicada" : "Borrador";
      $("estado").className = `status-badge ${product.activa ? "status-confirmed" : "status-pending"}`;
      drawColors(product.colores || []);
      const output = $("form-error");
      output.className = "form-success ancho";
      output.textContent = "Prenda guardada.";
      output.hidden = false;
    } catch (error) {
      showError(error.message || "No se pudo guardar la prenda.");
    } finally {
      submit.disabled = false;
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    load().catch(error => {
      console.error("No se pudo cargar el formulario del catálogo:", error);
      showError(error.message || "No se pudo cargar el catálogo.");
    });
  });
})();
