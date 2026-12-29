export interface KvNamespaceLike {
  get(key: string, type?: 'text'): Promise<string | null>;
  put?(
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ): Promise<void>;
  delete?(key: string): Promise<void>;
}

export interface PagesEnv {
  ASSETS: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
  /** Secret key used to authorize /_preview-auth and sign the HttpOnly preview cookie */
  STUDIO_PREVIEW_SECRET?: string;
  /** Optional private GitHub vault repo in "owner/repo" form */
  VAULT_GITHUB_REPO?: string;
  /** Optional fine-grained PAT with Contents: Read on the private vault repository */
  VAULT_GITHUB_TOKEN?: string;
  /** Optional Cloudflare KV namespace binding holding draft HTML files and device vault state */
  STUDIO_DRAFTS_KV?: KvNamespaceLike;
}

export interface PagesContext<P extends Record<string, string> = Record<string, string>> {
  request: Request;
  env: PagesEnv;
  params: P;
  next: () => Promise<Response>;
}

interface HtmlRewriterElement {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string, options?: { html?: boolean }): void;
  append(content: string, options?: { html?: boolean }): void;
}

export interface HtmlRewriterLike {
  on(
    selector: string,
    handlers: { element?: (el: HtmlRewriterElement) => void }
  ): HtmlRewriterLike;
  transform(response: Response): Response;
}

declare global {
  // Cloudflare Pages runtime provides HTMLRewriter natively
  const HTMLRewriter: new () => HtmlRewriterLike;
}

export type DeviceClass = 'mobile' | 'desktop';

export interface EnrolledDevice {
  id: string;
  label: string;
  deviceClass: DeviceClass;
  active: boolean;
  enrolledAt: string;
}

export interface DeviceVaultState {
  version: 2;
  epoch: number;
  enrollmentLocked: boolean;
  devices: EnrolledDevice[];
}

export interface PreviewAuthResult {
  authorized: boolean;
  mode: 'v2' | 'legacy' | 'none';
  deviceId?: string;
  epoch?: number;
  deviceClass?: DeviceClass;
  vault?: DeviceVaultState;
}

export const HOST_PREVIEW_COOKIE_NAME = '__Host-qor_preview';
export const LEGACY_PREVIEW_COOKIE_NAME = 'qor_preview';
export const PREVIEW_COOKIE_NAME = HOST_PREVIEW_COOKIE_NAME;
export const PREVIEW_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days
export const DEVICES_KV_KEY = '_auth/devices.json';
export const PAIR_KV_PREFIX = '_auth/pair/';
export const MAX_ENROLLED_DEVICES = 2;
export const PAIR_TTL_SECONDS = 180;

export const MAIN_SITE_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; media-src 'self' blob: data:; worker-src 'self' blob:; manifest-src 'self'; frame-src 'self' blob: data:; frame-ancestors 'self'; form-action 'self'; upgrade-insecure-requests",
};

export const EXPERIMENT_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy':
    "default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src 'unsafe-inline' 'self' blob: https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh; style-src 'unsafe-inline' 'self' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' blob: data: https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'self'",
};

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateRandomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function getPreviewCookieName(isHttps: boolean): string {
  return isHttps ? HOST_PREVIEW_COOKIE_NAME : LEGACY_PREVIEW_COOKIE_NAME;
}

export function detectDeviceClass(request: Request): DeviceClass {
  const chMobile = request.headers.get('Sec-CH-UA-Mobile');
  if (chMobile === '?1') return 'mobile';
  const ua = request.headers.get('User-Agent') || '';
  if (/iPhone|iPad|iPod|Android|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

export function describeDevice(request: Request): string {
  const ua = request.headers.get('User-Agent') || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac Laptop';
  if (/Windows/i.test(ua)) return 'Windows Laptop';
  if (/Linux/i.test(ua)) return 'Linux Desktop';
  return detectDeviceClass(request) === 'mobile' ? 'Mobile Device' : 'Desktop Device';
}

export function createDefaultDeviceVault(): DeviceVaultState {
  return {
    version: 2,
    epoch: 1,
    enrollmentLocked: false,
    devices: [],
  };
}

export async function loadDeviceVault(
  kv?: KvNamespaceLike
): Promise<DeviceVaultState> {
  if (!kv) return createDefaultDeviceVault();
  try {
    const raw = await kv.get(DEVICES_KV_KEY, 'text');
    if (!raw || !raw.trim()) return createDefaultDeviceVault();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createDefaultDeviceVault();
    }
    const obj = parsed as Partial<DeviceVaultState>;
    const epoch =
      typeof obj.epoch === 'number' && Number.isInteger(obj.epoch) && obj.epoch >= 1
        ? obj.epoch
        : 1;
    const enrollmentLocked = Boolean(obj.enrollmentLocked);
    const devices: EnrolledDevice[] = Array.isArray(obj.devices)
      ? obj.devices
          .filter(
            (d): d is EnrolledDevice =>
              Boolean(d) &&
              typeof d === 'object' &&
              typeof d.id === 'string' &&
              d.id.length >= 16 &&
              (d.deviceClass === 'mobile' || d.deviceClass === 'desktop')
          )
          .slice(0, MAX_ENROLLED_DEVICES)
          .map((d) => ({
            id: d.id,
            label: typeof d.label === 'string' && d.label.trim() ? d.label.trim().slice(0, 64) : d.deviceClass,
            deviceClass: d.deviceClass,
            active: d.active !== false,
            enrolledAt:
              typeof d.enrolledAt === 'string' && d.enrolledAt
                ? d.enrolledAt
                : new Date().toISOString(),
          }))
      : [];
    return { version: 2, epoch, enrollmentLocked, devices };
  } catch {
    return createDefaultDeviceVault();
  }
}

export async function saveDeviceVault(
  kv: KvNamespaceLike,
  state: DeviceVaultState
): Promise<void> {
  if (!kv.put) {
    throw new Error('KV binding does not support write operations');
  }
  const normalized: DeviceVaultState = {
    version: 2,
    epoch: Math.max(1, Math.floor(state.epoch)),
    enrollmentLocked: Boolean(state.enrollmentLocked),
    devices: state.devices.slice(0, MAX_ENROLLED_DEVICES),
  };
  await kv.put(DEVICES_KV_KEY, JSON.stringify(normalized));
}

async function signPayload(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

export async function createPreviewCookieValue(
  secret: string,
  epoch = 1,
  deviceId = generateRandomToken(32),
  ttlSeconds = PREVIEW_TTL_SECONDS
): Promise<string> {
  const exp = String(Math.floor(Date.now() / 1000) + ttlSeconds);
  const epochStr = String(epoch);
  const sig = await signPayload(
    secret,
    `qor-preview:v2:${epochStr}:${deviceId}:${exp}`
  );
  return `v2.${epochStr}.${deviceId}.${exp}.${sig}`;
}

export async function createLegacyPreviewCookieValue(
  secret: string,
  ttlSeconds = PREVIEW_TTL_SECONDS
): Promise<string> {
  const exp = String(Math.floor(Date.now() / 1000) + ttlSeconds);
  const sig = await signPayload(secret, `qor-preview:${exp}`);
  return `${exp}.${sig}`;
}

export function buildPreviewSetCookieHeader(
  value: string,
  isHttps: boolean,
  maxAge = PREVIEW_TTL_SECONDS
): string {
  const name = getPreviewCookieName(isHttps);
  const secureAttr = isHttps ? '; Secure' : '';
  return `${name}=${value}; HttpOnly${secureAttr}; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

export function buildClearCookieHeaders(isHttps: boolean): string[] {
  const headers: string[] = [
    `${LEGACY_PREVIEW_COOKIE_NAME}=; HttpOnly${isHttps ? '; Secure' : ''}; SameSite=Lax; Path=/; Max-Age=0`,
  ];
  if (isHttps) {
    headers.push(
      `${HOST_PREVIEW_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
    );
  }
  return headers;
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return part.slice(idx + 1).trim();
  }
  return null;
}

async function verifyV2CookieRaw(
  raw: string,
  secret: string
): Promise<{ epoch: number; deviceId: string; exp: number } | null> {
  const parts = raw.split('.');
  if (parts.length !== 5 || parts[0] !== 'v2') return null;
  const [, epochStr, deviceId, expStr, sig] = parts;
  if (
    !/^\d+$/.test(epochStr) ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(deviceId) ||
    !/^\d+$/.test(expStr) ||
    !sig
  ) {
    return null;
  }

  const epoch = Number(epochStr);
  const exp = Number(expStr);
  if (
    !Number.isInteger(epoch) ||
    epoch < 1 ||
    !Number.isFinite(exp) ||
    exp < Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  const expected = await signPayload(
    secret,
    `qor-preview:v2:${epochStr}:${deviceId}:${expStr}`
  );
  if (!timingSafeEqual(sig, expected)) return null;
  return { epoch, deviceId, exp };
}

async function verifyLegacyCookieRaw(raw: string, secret: string): Promise<boolean> {
  if (raw.startsWith('v2.')) return false;
  const dot = raw.indexOf('.');
  if (dot <= 0) return false;

  const expStr = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^\d+$/.test(expStr) || !sig) return false;

  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expected = await signPayload(secret, `qor-preview:${expStr}`);
  return timingSafeEqual(sig, expected);
}

export async function authenticatePreviewRequest(
  request: Request,
  env: PagesEnv
): Promise<PreviewAuthResult> {
  const secret = env.STUDIO_PREVIEW_SECRET?.trim();
  if (!secret) return { authorized: false, mode: 'none' };

  const url = new URL(request.url);
  const isHttps = url.protocol === 'https:';
  const hostRaw = getCookie(request, HOST_PREVIEW_COOKIE_NAME);
  const legacyRaw = getCookie(request, LEGACY_PREVIEW_COOKIE_NAME);

  // On HTTPS, prefer __Host-qor_preview; on local HTTP dev, allow v2 inside qor_preview
  const v2Raw = isHttps
    ? hostRaw
    : hostRaw || (legacyRaw?.startsWith('v2.') ? legacyRaw : null);

  if (v2Raw) {
    const verified = await verifyV2CookieRaw(v2Raw, secret);
    if (!verified) return { authorized: false, mode: 'none' };

    if (!env.STUDIO_DRAFTS_KV) {
      return {
        authorized: true,
        mode: 'v2',
        deviceId: verified.deviceId,
        epoch: verified.epoch,
        deviceClass: detectDeviceClass(request),
      };
    }

    const vault = await loadDeviceVault(env.STUDIO_DRAFTS_KV);
    if (verified.epoch !== vault.epoch) {
      return { authorized: false, mode: 'none', vault };
    }

    const enrolled = vault.devices.find(
      (d) => d.id === verified.deviceId && d.active
    );
    if (!enrolled) {
      return { authorized: false, mode: 'none', vault };
    }

    const requestClass = detectDeviceClass(request);
    if (enrolled.deviceClass !== requestClass) {
      return { authorized: false, mode: 'none', vault };
    }

    return {
      authorized: true,
      mode: 'v2',
      deviceId: enrolled.id,
      epoch: verified.epoch,
      deviceClass: requestClass,
      vault,
    };
  }

  // Graceful legacy v1 cookie transition (only before v2 enrollment/lock/epoch bump)
  if (legacyRaw) {
    const validLegacy = await verifyLegacyCookieRaw(legacyRaw, secret);
    if (!validLegacy) return { authorized: false, mode: 'none' };

    if (!env.STUDIO_DRAFTS_KV) {
      return {
        authorized: true,
        mode: 'legacy',
        deviceClass: detectDeviceClass(request),
      };
    }

    const vault = await loadDeviceVault(env.STUDIO_DRAFTS_KV);
    const activeCount = vault.devices.filter((d) => d.active).length;
    if (vault.epoch === 1 && !vault.enrollmentLocked && activeCount === 0) {
      return {
        authorized: true,
        mode: 'legacy',
        epoch: vault.epoch,
        deviceClass: detectDeviceClass(request),
        vault,
      };
    }

    return { authorized: false, mode: 'none', vault };
  }

  return { authorized: false, mode: 'none' };
}

export async function verifyPreviewCookie(
  request: Request,
  env: PagesEnv
): Promise<boolean> {
  const result = await authenticatePreviewRequest(request, env);
  return result.authorized;
}
