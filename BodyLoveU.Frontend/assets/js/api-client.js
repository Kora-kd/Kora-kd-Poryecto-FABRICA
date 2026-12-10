/**
 * Cliente HTTP para conectar el frontend con la API local.
 */
export class BodyLoveUApiClient {
  constructor(baseUrl = "http://localhost:3000/api") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async request(endpoint, options = {}) {
    const { token, headers, ...rest } = options;
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status} al consultar ${endpoint}`);
    }

    return response.json();
  }

  getPrendas() {
    return this.request("/prendas");
  }

  getUbicacion() {
    return this.request("/ubicacion");
  }
}

export const apiClient = new BodyLoveUApiClient();
