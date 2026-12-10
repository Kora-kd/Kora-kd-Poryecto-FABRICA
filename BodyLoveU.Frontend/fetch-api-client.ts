/**
 * Cliente HTTP base para conectar BodyLoveU.Frontend con BodyLoveU.Backend.
 * Rutas base correspondientes a BodyLoveU.Backend/routes/:
 * - /api/auth
 * - /api/prendas
 * - /api/pedidos
 * - /api/notas
 * - /api/ubicacion
 */

export interface ApiRequestOptions extends RequestInit {
  token?: string;
}

export class BodyLoveUApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = "http://localhost:3000/api") {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async request<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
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

    return (await response.json()) as T;
  }

  getPrendas() {
    return this.request("/prendas");
  }

  getUbicacion() {
    return this.request("/ubicacion");
  }
}

export const apiClient = new BodyLoveUApiClient();
