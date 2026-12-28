/** Panel real de super administración: gestión de usuarios/roles, tasa BCV automática y bitácora. */
(() => {
  "use strict";

  const ROLES_CANONICOS = [
    { value: "usuario_normal", label: "usuario_normal (Cliente)" },
    { value: "almacenista", label: "almacenista (Inventario)" },
    { value: "administrador", label: "administrador (Administración)" },
    { value: "root", label: "root (Super admin)" },
  ];

  let eventos = [];
  let usuarios = [];
  let sesionActual = null;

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

  function mostrarEstadoUsuarios(mensaje, esError = false) {
    const salida = document.querySelector("[data-super-users-status]");
    if (!salida) return;
    salida.className = esError ? "form-error" : "fine-print";
    salida.textContent = mensaje || "";
  }

  function renderizarUsuarios() {
    const contenedor = document.querySelector("[data-super-users-table]");
    if (!contenedor) return;

    const texto = (document.querySelector("[data-super-user-search]")?.value || "").trim().toLowerCase();
    const filtroRol = document.querySelector("[data-super-user-role-filter]")?.value || "";

    const filtrados = usuarios.filter(u => {
      const coincideRol = !filtroRol || u.rolBase === filtroRol;
      const coincideTexto = !texto || `${u.nombre} ${u.correo} ${u.telefono} ${u.rolBase}`
        .toLowerCase().includes(texto);
      return coincideRol && coincideTexto;
    });

    const cabecera = '<div class="table-row table-head"><strong>Usuario</strong><strong>Rol canónico</strong><strong>Acción</strong></div>';
    if (!filtrados.length) {
      contenedor.innerHTML = `${cabecera}<p class="empty-state">No hay usuarios que coincidan con este filtro.</p>`;
      return;
    }

    contenedor.innerHTML = cabecera + filtrados.map(u => {
      const esMismoUsuario = sesionActual && Number(sesionActual.id) === Number(u.id);
      const opcionesRol = ROLES_CANONICOS.map(item =>
        `<option value="${escapar(item.value)}" ${u.rolBase === item.value ? "selected" : ""}>${escapar(item.label)}</option>`
      ).join("");
      const estadoEtiqueta = u.bloqueado
        ? "Bloqueado"
        : u.activo ? "Activo" : "Suspendido";
      const acciones = esMismoUsuario
        ? '<small>Tu sesión root</small>'
        : `
          <button type="button" data-user-save-role="${escapar(u.id)}">Guardar rol</button>
          <button type="button" data-user-toggle-active="${escapar(u.id)}" data-next-active="${u.activo ? "false" : "true"}">${u.activo ? "Suspender" : "Activar"}</button>
          ${u.bloqueado ? `<button type="button" data-user-unlock="${escapar(u.id)}">Desbloquear</button>` : ""}
        `;

      return `
        <div class="table-row" data-user-row="${escapar(u.id)}">
          <span>
            <strong>${escapar(u.nombre)}</strong><br>
            <small>${escapar(u.correo)}${u.telefono ? ` · ${escapar(u.telefono)}` : ""} · ${escapar(estadoEtiqueta)}</small>
          </span>
          <span>
            <select class="color-select" aria-label="Rol de ${escapar(u.nombre)}" data-user-role-select="${escapar(u.id)}" ${esMismoUsuario ? "disabled" : ""}>
              ${opcionesRol}
            </select>
          </span>
          <span class="card-actions">${acciones}</span>
        </div>
      `;
    }).join("");
  }

  async function cargarUsuarios() {
    const contenedor = document.querySelector("[data-super-users-table]");
    if (!contenedor || !window.apiClient) return;
    const token = localStorage.getItem(window.API_SESSION_KEY || "bodyloveu_api_token");
    if (!token) return;
    if (sesionActual && window.bodyloveuRoles && !window.bodyloveuRoles.coincideRol(sesionActual.rolBase || sesionActual.rol, ["root"])) {
      return;
    }

    try {
      const data = await window.apiClient.getUsers();
      usuarios = Array.isArray(data) ? data : [];
      mostrarEstadoUsuarios(`${usuarios.length} ${usuarios.length === 1 ? "usuario registrado" : "usuarios registrados"} en bodyloveu_db.`);
      renderizarUsuarios();
    } catch (error) {
      console.error("No se pudieron cargar los usuarios:", error);
      contenedor.innerHTML = `<p class="form-error" role="alert">${escapar(error.message || "No se pudieron cargar los usuarios.")}</p>`;
    }
  }

  function configurarGestionUsuarios() {
    const toggleBtn = document.querySelector("[data-super-user-toggle]");
    const form = document.querySelector("[data-super-user-form]");
    const cancelBtn = document.querySelector("[data-super-user-cancel]");
    const table = document.querySelector("[data-super-users-table]");

    if (toggleBtn && form) {
      toggleBtn.addEventListener("click", () => {
        const abrir = form.hidden;
        form.hidden = !abrir;
        toggleBtn.setAttribute("aria-expanded", String(abrir));
      });
    }
    if (cancelBtn && form) {
      cancelBtn.addEventListener("click", () => {
        form.reset();
        form.hidden = true;
        toggleBtn?.setAttribute("aria-expanded", "false");
        const err = form.querySelector("[data-super-user-error]");
        if (err) { err.textContent = ""; err.hidden = true; }
      });
    }

    form?.addEventListener("submit", async evento => {
      evento.preventDefault();
      const err = form.querySelector("[data-super-user-error]");
      const submitBtn = form.querySelector("[data-super-user-submit]");
      if (err) { err.textContent = ""; err.hidden = true; }

      const datos = new FormData(form);
      const payload = {
        nombres: String(datos.get("nombres") || "").trim(),
        apellidos: String(datos.get("apellidos") || "").trim(),
        correo: String(datos.get("correo") || "").trim().toLowerCase(),
        telefono: String(datos.get("telefono") || "").trim(),
        rol: String(datos.get("rol") || "usuario_normal").trim(),
        contrasena: String(datos.get("contrasena") || ""),
      };

      if (submitBtn) submitBtn.disabled = true;
      try {
        const creado = await window.apiClient.createUser(payload);
        usuarios.unshift(creado);
        form.reset();
        form.hidden = true;
        toggleBtn?.setAttribute("aria-expanded", "false");
        renderizarUsuarios();
        mostrarEstadoUsuarios(`Cuenta ${creado.correo} creada con rol ${creado.rolBase}.`);
        await cargarBitacora();
      } catch (error) {
        if (err) {
          err.textContent = error.message || "No se pudo crear la cuenta.";
          err.hidden = false;
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    table?.addEventListener("click", async evento => {
      const btnRol = evento.target.closest("[data-user-save-role]");
      const btnActivo = evento.target.closest("[data-user-toggle-active]");
      const btnUnlock = evento.target.closest("[data-user-unlock]");
      const boton = btnRol || btnActivo || btnUnlock;
      if (!boton) return;

      const userId = Number(boton.dataset.userSaveRole || boton.dataset.userToggleActive || boton.dataset.userUnlock);
      let payload = null;
      if (btnRol) {
        const select = table.querySelector(`[data-user-role-select="${userId}"]`);
        payload = { rol: select?.value };
      } else if (btnActivo) {
        payload = { activo: btnActivo.dataset.nextActive === "true" };
      } else if (btnUnlock) {
        payload = { desbloquear: true };
      }

      boton.disabled = true;
      mostrarEstadoUsuarios("");
      try {
        const actualizado = await window.apiClient.updateUser(userId, payload);
        usuarios = usuarios.map(item => Number(item.id) === Number(actualizado.id) ? actualizado : item);
        renderizarUsuarios();
        mostrarEstadoUsuarios(`Usuario ${actualizado.correo} actualizado (${actualizado.rolBase} · ${actualizado.activo ? "Activo" : "Suspendido"}).`);
        await cargarBitacora();
      } catch (error) {
        mostrarEstadoUsuarios(error.message || "No se pudo actualizar el usuario.", true);
        boton.disabled = false;
      }
    });

    document.querySelector("[data-super-user-search]")?.addEventListener("input", renderizarUsuarios);
    document.querySelector("[data-super-user-role-filter]")?.addEventListener("change", renderizarUsuarios);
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
    if (sesionActual && window.bodyloveuRoles && !window.bodyloveuRoles.coincideRol(sesionActual.rolBase || sesionActual.rol, ["root"])) {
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
    sesionActual = window.authListo ? await window.authListo : null;
    configurarGestionUsuarios();
    await Promise.all([cargarTasaBcv(), cargarUsuarios(), cargarBitacora()]);
    document.querySelector("[data-super-audit-search]")?.addEventListener("input", renderizarBitacora);
    document.querySelector("[data-super-audit-date]")?.addEventListener("change", renderizarBitacora);
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
