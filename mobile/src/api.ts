// Cliente de la API de AgroMarket para la app móvil (React Native).
// Todas las peticiones van al MISMO API Gateway que usa la web:
//   App ──TLS──► WAF (ModSecurity + OWASP CRS) ──► Gateway (JWT RS256 de Keycloak) ──► microservicios
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface Product {
  id: number; name: string; variety: string; origin: string; unit: string;
  price: number; stock: number; image: string; description: string;
}
export interface OrderItem { product_id: number; name: string; quantity: number; unit_price: number }
export interface Order {
  id: number; status: 'PENDIENTE' | 'PAGADO' | 'CONFIRMADO' | 'RECHAZADO';
  total: number; items: OrderItem[]; reason?: string; created_at: string;
  timeline: { status: string; event: string; at: string }[];
}
export interface Notification { title: string; message: string; kind: 'info' | 'success' | 'error'; at: string }
export interface Session { access: string; refresh: string; username: string }

const REALM = 'agromarket';
const CLIENT_ID = 'agromarket-mobile'; // cliente OIDC propio de la app móvil en Keycloak
const SERVER_KEY = 'agromarket.server';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Acepta "abc.trycloudflare.com", "https://abc.trycloudflare.com/" o "192.168.1.20:8443". */
export function normalizeServer(input: string): string {
  let s = input.trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s;
}

export const loadServer = () => AsyncStorage.getItem(SERVER_KEY);
export const saveServer = (s: string) => AsyncStorage.setItem(SERVER_KEY, s);

/** Decodifica una parte del JWT (base64url → JSON, con soporte UTF-8 para tildes). */
function jwtPart(token: string, i: number) {
  let b64 = token.split('.')[i].replace(/-/g, '+').replace(/_/g, '/');
  b64 += '='.repeat((4 - (b64.length % 4)) % 4);
  const bytes = Array.from(atob(b64), (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return JSON.parse(decodeURIComponent(bytes));
}

/** Lee el JWT (sin verificar la firma: eso lo hace el backend con la llave pública de Keycloak). */
export function jwtInfo(token: string): { alg: string; exp: number; roles: string[] } {
  const h = jwtPart(token, 0); const p = jwtPart(token, 1);
  return { alg: h.alg, exp: p.exp, roles: (p.realm_access?.roles ?? []).filter((r: string) => ['cliente', 'admin'].includes(r)) };
}

async function tokenRequest(server: string, body: Record<string, string>): Promise<Session> {
  const res = await fetch(`${server}/auth/realms/${REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, scope: 'openid', ...body }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'Usuario o contraseña incorrectos.');
    throw new ApiError(res.status, data.error_description || `Keycloak respondió ${res.status}`);
  }
  const username = jwtPart(data.access_token, 1).preferred_username;
  return { access: data.access_token, refresh: data.refresh_token, username };
}

export const login = (server: string, username: string, password: string) =>
  tokenRequest(server, { grant_type: 'password', username, password });

export const refresh = (server: string, s: Session) =>
  tokenRequest(server, { grant_type: 'refresh_token', refresh_token: s.refresh });

export async function health(server: string): Promise<{ gateway: string; tls: string; waf: string }> {
  const res = await fetch(`${server}/api/health`);
  if (!res.ok) throw new ApiError(res.status, `El gateway respondió ${res.status}`);
  return res.json();
}

/** Cliente con renovación automática del token cuando expira (401). */
export function createApi(server: string, getSession: () => Session | null, setSession: (s: Session | null) => void) {
  async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
    const session = getSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session) headers.Authorization = `Bearer ${session.access}`;
    const res = await fetch(`${server}/api${path}`, { ...init, headers });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && session && retry) {
      try {
        setSession(await refresh(server, session));
        return request<T>(path, init, false);
      } catch {
        setSession(null);
        throw new ApiError(401, 'Tu sesión expiró. Vuelve a ingresar.');
      }
    }
    if (!res.ok) {
      if (res.status === 403) throw new ApiError(403, body.error || 'Petición bloqueada por el WAF.');
      if (res.status === 429) throw new ApiError(429, 'Demasiadas solicitudes (rate limiting del gateway).');
      throw new ApiError(res.status, body.error || `Error ${res.status}`);
    }
    return body as T;
  }
  return {
    products: () => request<Product[]>('/catalog/products'),
    createOrder: (items: { product_id: number; quantity: number }[]) =>
      request<{ id: number; status: string; total: number }>('/orders', { method: 'POST', body: JSON.stringify({ items }) }),
    orders: () => request<Order[]>('/orders'),
    notifications: () => request<Notification[]>('/notifications'),
    me: () => request<Record<string, unknown>>('/users/me'),
  };
}

export const money = (n: number) => `S/ ${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
