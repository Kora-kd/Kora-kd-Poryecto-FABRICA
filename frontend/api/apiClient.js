(() => {
  "use strict";

  const TOKEN_KEY = "bodyloveu_api_token";
  const configuredBaseUrl = window.BODYLOVEU_API_BASE_URL
    || document.querySelector('meta[name="api-base-url"]')?.content;
  const localHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  // Live Server (5500) y el servidor estático de Python (8000) no sirven la API.
  const separateLocalFrontend = localHost
    && ["5500", "8000"].includes(window.location.port);
  const localApiOrigin = window.location.protocol === "https:"
    ? `https://${window.location.hostname}:3000`
    : `http://${window.location.hostname || "localhost"}:3000`;
  const baseUrl = (configuredBaseUrl
    || (separateLocalFrontend || window.location.origin === "null"
      ? `${localApiOrigin}/api`
      : `${window.location.origin}/api`)).replace(/\/+$/, "");

  class BodyLoveUApiClient {
    async request(endpoint, options = {}) {
      const { token, headers = {}, body, file, asBlob, ...rest } = options;
      const storedToken = token || localStorage.getItem(TOKEN_KEY);
      const requestHeaders = { ...headers };
      if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
      if (file) requestHeaders["Content-Type"] = file.type;
      if (storedToken) requestHeaders.Authorization = `Bearer ${storedToken}`;

      const response = await fetch(`${baseUrl}${endpoint}`, {
        ...rest,
        credentials: "include",
        headers: requestHeaders,
        body: file || (body === undefined ? undefined : JSON.stringify(body)),
      });
      if (asBlob && response.ok) return response.blob();
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          throw new Error("El servidor devolvió una respuesta inválida.");
        }
      }
      if (!response.ok) {
        const error = new Error(payload?.error || `Error HTTP ${response.status}.`);
        error.status = response.status;
        error.disponibleEn = payload?.disponible_en;
        throw error;
      }
      return payload;
    }

    getPrendas() {
      return this.request("/prendas");
    }

    getPrenda(code) {
      return this.request(`/prendas/${encodeURIComponent(code)}`);
    }

    /** Vista previa de una combinación { idCapa: codigoColor }. */
    getVistaPrevia(code, colors, signal) {
      const combination = Object.entries(colors).map(([layer, color]) => `${layer}:${color}`).join(",");
      return this.request(`/prendas/${encodeURIComponent(code)}/vista?c=${encodeURIComponent(combination)}`, { signal });
    }

    /** Rutas de /api/admin. `options` admite body, file y asBlob. */
    admin(method, path, options = {}) {
      return this.request(`/admin${path}`, { method, ...options });
    }

    getColorSuggestions() {
      return this.request("/sugerencias-color");
    }

    createColorSuggestion(suggestion) {
      return this.request("/sugerencias-color", { method: "POST", body: suggestion });
    }

    respondColorSuggestion(id, response) {
      return this.request(`/sugerencias-color/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: response,
      });
    }

    register(user) {
      return this.request("/auth/register", { method: "POST", body: user });
    }

    login(credentials) {
      return this.request("/auth/login", { method: "POST", body: credentials });
    }

    me() {
      return this.request("/auth/me");
    }

    updateProfile(profile) {
      return this.request("/auth/me", { method: "PATCH", body: profile });
    }

    logout() {
      return this.request("/auth/logout", { method: "POST" });
    }

    createOrder(order) {
      return this.request("/pedidos", { method: "POST", body: order });
    }

    getOrders() {
      return this.request("/pedidos");
    }

    updateOrderStatus(id, estado) {
      return this.request(`/pedidos/${encodeURIComponent(id)}/estado`, {
        method: "PATCH",
        body: { estado },
      });
    }

    getDeliveryNote(number) {
      return this.request(`/notas/${encodeURIComponent(number)}`);
    }

    createDeliveryNote(orderId) {
      return this.request("/notas", { method: "POST", body: { pedido_id: orderId } });
    }

    getAuditLog() {
      return this.request("/bitacora");
    }

    getUbicacion() {
      return this.request("/ubicacion");
    }

    getMunicipios(estadoId) {
      return this.request(`/ubicacion/estados/${encodeURIComponent(estadoId)}/municipios`);
    }

    getCiudades(estadoId) {
      return this.request(`/ubicacion/estados/${encodeURIComponent(estadoId)}/ciudades`);
    }

    getParroquias(municipioId) {
      return this.request(`/ubicacion/municipios/${encodeURIComponent(municipioId)}/parroquias`);
    }

    getBcvRate() {
      return this.request("/tasa/bcv");
    }

    getRoles() {
      return this.request("/usuarios/roles");
    }

    getUsers(params = {}) {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params || {})) {
        if (value !== undefined && value !== null && String(value).trim() !== "") {
          search.set(key, String(value).trim());
        }
      }
      const suffix = search.toString() ? `?${search.toString()}` : "";
      return this.request(`/usuarios${suffix}`);
    }

    createUser(user) {
      return this.request("/usuarios", { method: "POST", body: user });
    }

    updateUser(id, data) {
      return this.request(`/usuarios/${encodeURIComponent(id)}`, { method: "PATCH", body: data });
    }

    getInventory() {
      return this.request("/prendas/inventario");
    }

    adjustGarmentStock(code, data) {
      return this.request(`/prendas/${encodeURIComponent(code)}/stock`, { method: "PATCH", body: data });
    }
  }

  /** Las imágenes generadas (/media/…) viven en el servidor de la API. */
  function resolverImagen(url) {
    return url?.startsWith("/media/") ? baseUrl.replace(/\/api$/, "") + url : url || "";
  }

  const apiClient = new BodyLoveUApiClient();
  window.apiClient = apiClient;
  window.resolverImagen = resolverImagen;
  window.API_SESSION_KEY = TOKEN_KEY;
  window.API_BASE_URL = baseUrl;
  window.apiLogin = credentials => apiClient.login(credentials);
  window.apiLogout = () => apiClient.logout();
  window.apiObtenerPrendas = () => apiClient.getPrendas();
  window.apiCrearPedido = order => apiClient.createOrder(order);
  window.apiObtenerNotaEntrega = number => apiClient.getDeliveryNote(number);
  window.apiCrearNotaEntrega = orderId => apiClient.createDeliveryNote(orderId);
  window.apiObtenerBitacora = () => apiClient.getAuditLog();
})();
