import {
  DeviceVaultState,
  EnrolledDevice,
  LEGACY_PREVIEW_COOKIE_NAME,
  MAIN_SITE_SECURITY_HEADERS,
  MAX_ENROLLED_DEVICES,
  PAIR_KV_PREFIX,
  PAIR_TTL_SECONDS,
  PagesContext,
  authenticatePreviewRequest,
  buildClearCookieHeaders,
  buildPreviewSetCookieHeader,
  createPreviewCookieValue,
  describeDevice,
  detectDeviceClass,
  generateRandomToken,
  loadDeviceVault,
  saveDeviceVault,
  timingSafeEqual,
} from './_lib/previewAuth';
import { renderQrSvg } from './_lib/qrSvg';

const PAIR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;

interface PairTicketRecord {
  createdAt: number;
  expiresAt: number;
  epoch: number;
  nextPath: string;
}

function sanitizeNextPath(raw: string | null, fallback = '/'): string {
  if (!raw) return fallback;
  if (raw === '/') return '/';
  if (/^\/lab\/\d{3,4}-[a-z0-9-]+$/.test(raw)) return raw;
  return fallback;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function notFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: {
      ...MAIN_SITE_SECURITY_HEADERS,
      'Cache-Control': 'no-store',
    },
  });
}

function forbiddenResponse(message = 'Forbidden'): Response {
  return new Response(message, {
    status: 403,
    headers: {
      ...MAIN_SITE_SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function appendSetCookies(headers: Headers, cookies: string[]): void {
  for (const cookie of cookies) {
    headers.append('Set-Cookie', cookie);
  }
}

interface PanelRenderOptions {
  vault: DeviceVaultState;
  currentDeviceId?: string;
  notice?: string;
  error?: string;
  pairUrl?: string;
  qrSvg?: string;
  qrExpiresSec?: number;
  nextPath?: string;
}

function renderDeviceVaultPanel(opts: PanelRenderOptions): string {
  const {
    vault,
    currentDeviceId,
    notice,
    error,
    pairUrl,
    qrSvg,
    qrExpiresSec = PAIR_TTL_SECONDS,
    nextPath = '/lab/002-light-bender-lab',
  } = opts;

  const activeDevices = vault.devices.filter((d) => d.active);
  const canEnrollMore =
    !vault.enrollmentLocked && activeDevices.length < MAX_ENROLLED_DEVICES;

  const deviceRows =
    activeDevices.length === 0
      ? `<div class="empty">No enrolled devices recorded yet.</div>`
      : activeDevices
          .map((dev, idx) => {
            const isCurrent = dev.id === currentDeviceId;
            const slotLabel = `Slot ${idx + 1}`;
            const classBadge = dev.deviceClass === 'mobile' ? 'MOBILE' : 'DESKTOP';
            return `
            <div class="device-row">
              <div class="device-meta">
                <div class="device-title">
                  <span class="slot">${slotLabel}</span>
                  <strong>${escapeHtml(dev.label)}</strong>
                  <span class="badge">${classBadge}</span>
                  ${isCurrent ? '<span class="badge current">THIS DEVICE</span>' : ''}
                </div>
                <div class="device-sub">
                  ID: <code>${escapeHtml(dev.id.slice(0, 10))}…</code> · Enrolled: ${escapeHtml(dev.enrolledAt.slice(0, 19).replace('T', ' '))} UTC
                </div>
              </div>
              <form method="POST" action="/_preview-auth?panel=1">
                <input type="hidden" name="action" value="revoke_device" />
                <input type="hidden" name="deviceId" value="${escapeHtml(dev.id)}" />
                <button type="submit" class="btn danger-outline">Revoke</button>
              </form>
            </div>`;
          })
          .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>QOR — Device Security Vault</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: #050507;
      color: #fafafa;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      display: flex;
      justify-content: center;
      padding: 24px 16px 48px;
    }
    .shell {
      width: 100%;
      max-width: 640px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid rgba(255,255,255,0.1);
    }
    .brand {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.16em;
      color: #e4e4e7;
    }
    .subtitle {
      margin: 4px 0 0;
      font-size: 12px;
      color: #a1a1aa;
    }
    .card {
      background: #0b0b0f;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 16px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .card h2 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      color: #fafafa;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .pill {
      font-size: 11px;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.14);
      color: #e4e4e7;
      font-variant-numeric: tabular-nums;
    }
    .pill.locked {
      background: rgba(245,158,11,0.14);
      border-color: rgba(245,158,11,0.4);
      color: #fcd34d;
    }
    .notice {
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 12px;
      background: rgba(16,185,129,0.12);
      border: 1px solid rgba(16,185,129,0.35);
      color: #a7f3d0;
    }
    .error {
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 12px;
      background: rgba(239,68,68,0.12);
      border: 1px solid rgba(239,68,68,0.35);
      color: #fecaca;
    }
    .device-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px;
      border-radius: 12px;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.08);
    }
    .device-title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-size: 13px;
    }
    .slot {
      font-size: 11px;
      font-weight: 600;
      color: #a1a1aa;
    }
    .badge {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.06em;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(255,255,255,0.08);
      color: #d4d4d8;
    }
    .badge.current {
      background: rgba(52,211,153,0.16);
      color: #6ee7b7;
    }
    .device-sub {
      margin-top: 4px;
      font-size: 11px;
      color: #71717a;
    }
    .empty {
      font-size: 12px;
      color: #71717a;
      padding: 8px 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      appearance: none;
      border: 1px solid rgba(255,255,255,0.16);
      background: #14141b;
      color: #fafafa;
      font: 600 12px/1.2 inherit;
      padding: 10px 14px;
      border-radius: 10px;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn:hover { background: #1c1c26; border-color: rgba(255,255,255,0.28); }
    .btn.primary {
      background: #fafafa;
      color: #050507;
      border-color: #fafafa;
    }
    .btn.primary:hover { background: #e4e4e7; }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .btn.danger {
      background: rgba(239,68,68,0.14);
      border-color: rgba(239,68,68,0.45);
      color: #fca5a5;
    }
    .btn.danger:hover { background: rgba(239,68,68,0.24); }
    .btn.danger-outline {
      padding: 7px 11px;
      font-size: 11px;
      border-color: rgba(239,68,68,0.35);
      color: #fca5a5;
    }
    .pair-link-box {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px;
      border-radius: 14px;
      background: #111118;
      border: 1px solid rgba(52,211,153,0.35);
    }
    .pair-link-label {
      font-size: 12px;
      font-weight: 600;
      color: #a7f3d0;
    }
    .pair-url-code {
      display: block;
      width: 100%;
      padding: 11px 12px;
      border-radius: 10px;
      background: #050507;
      border: 1px solid rgba(255,255,255,0.18);
      color: #fafafa;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      word-break: break-all;
      user-select: all;
      -webkit-user-select: all;
    }
    .pair-note {
      font-size: 12px;
      color: #a1a1aa;
      line-height: 1.6;
    }
    .qr-details {
      margin-top: 4px;
      border-top: 1px solid rgba(255,255,255,0.08);
      padding-top: 10px;
    }
    .qr-details summary {
      cursor: pointer;
      font-size: 12px;
      color: #a1a1aa;
      list-style: none;
    }
    .qr-details summary:hover { color: #fafafa; }
    .qr-box {
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: 14px;
      border-radius: 12px;
      background: #0b0b0f;
      border: 1px solid rgba(255,255,255,0.1);
      text-align: center;
    }
    .qr-frame {
      padding: 10px;
      border-radius: 12px;
      background: #ffffff;
      display: inline-flex;
    }
    .footer-links {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: #a1a1aa;
      padding-top: 4px;
    }
    .footer-links a { color: #d4d4d8; text-decoration: none; }
    .footer-links a:hover { color: #ffffff; text-decoration: underline; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="header">
      <div>
        <div class="brand">QOR · 2-DEVICE SECURITY VAULT</div>
        <p class="subtitle">Epoch #${vault.epoch} · Strict __Host-qor_preview Isolation · Max ${MAX_ENROLLED_DEVICES} Devices</p>
      </div>
      <span class="pill ${vault.enrollmentLocked ? 'locked' : ''}">
        ${vault.enrollmentLocked ? '🔒 Locked' : '🔓 Unlocked'} · ${activeDevices.length}/${MAX_ENROLLED_DEVICES}
      </span>
    </header>

    ${notice ? `<div class="notice">${escapeHtml(notice)}</div>` : ''}
    ${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}

    <section class="card">
      <h2>
        <span>Enrolled Devices</span>
        <span class="pill">${activeDevices.length} of ${MAX_ENROLLED_DEVICES} slots</span>
      </h2>
      ${deviceRows}
    </section>

    <section class="card">
      <h2>
        <span>One-Time Pairing Link</span>
        <span class="pill">Single-Use · ${Math.round(qrExpiresSec / 60)} min · Bot-Safe</span>
      </h2>

      ${
        pairUrl
          ? `<div class="pair-link-box">
              <div class="pair-link-label">🔗 Copy &amp; open this link on your iPhone (click link to select all):</div>
              <code class="pair-url-code">${escapeHtml(pairUrl)}</code>
              <div class="pair-note">
                Valid for <strong>${Math.round(qrExpiresSec / 60)} minutes</strong> and <strong>single-use only</strong>.
                Safe to send via WhatsApp / Telegram Saved Messages — link preview bots cannot consume it until you tap <strong>Pair This Device</strong> on your phone.
              </div>
              ${
                qrSvg
                  ? `<details class="qr-details">
                      <summary>▸ Optional: Show Offline QR Code</summary>
                      <div class="qr-box">
                        <div class="qr-frame">${qrSvg}</div>
                      </div>
                    </details>`
                  : ''
              }
            </div>`
          : ''
      }

      <div class="actions">
        <form method="POST" action="/_preview-auth?panel=1">
          <input type="hidden" name="action" value="generate_qr" />
          <input type="hidden" name="next" value="${escapeHtml(nextPath)}" />
          <button type="submit" class="btn primary" ${canEnrollMore ? '' : 'disabled'}>
            🔗 Generate One-Time Pairing Link (${Math.round(qrExpiresSec / 60)} min)
          </button>
        </form>

        <form method="POST" action="/_preview-auth?panel=1">
          <input type="hidden" name="action" value="toggle_lock" />
          <button type="submit" class="btn">
            ${vault.enrollmentLocked ? '🔓 Unlock Enrollment' : '🔒 Lock Enrollment'}
          </button>
        </form>

        <form method="POST" action="/_preview-auth?panel=1">
          <input type="hidden" name="action" value="revoke_all" />
          <button type="submit" class="btn danger">
            💣 Revoke All Devices (Bump Epoch)
          </button>
        </form>
      </div>
    </section>

    <div class="footer-links">
      <a href="${escapeHtml(nextPath)}">← Return to Lab</a>
      <a href="/_preview-auth?logout=1">Sign Out This Device</a>
    </div>
  </main>
</body>
</html>`;
}

function renderPairConfirmPage(
  pairToken: string,
  nextPath: string,
  deviceLabel: string
): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>QOR — تفعيل الجهاز</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      min-height: 100dvh;
      background: #050507;
      color: #fafafa;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
      display: grid;
      place-items: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: #0b0b0f;
      border: 1px solid rgba(255,255,255,0.14);
      border-radius: 20px;
      padding: 24px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 24px 64px rgba(0,0,0,0.65);
    }
    .brand {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.18em;
      color: #a1a1aa;
    }
    h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      color: #fafafa;
    }
    p {
      margin: 0;
      font-size: 14px;
      line-height: 1.65;
      color: #a1a1aa;
    }
    .device-pill {
      display: inline-block;
      margin: 0 auto;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255,255,255,0.07);
      border: 1px solid rgba(255,255,255,0.14);
      font-size: 12px;
      font-weight: 600;
      color: #e4e4e7;
    }
    .btn {
      width: 100%;
      appearance: none;
      border: 0;
      border-radius: 14px;
      padding: 14px 18px;
      font: 700 15px/1.2 inherit;
      background: #fafafa;
      color: #050507;
      cursor: pointer;
    }
    .btn:active { transform: scale(0.98); }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">QOR · DEVICE VAULT</div>
    <h1>تفعيل استوديو المعاينة</h1>
    <div class="device-pill">📱 ${escapeHtml(deviceLabel)}</div>
    <p>
      اضغط الزر بالأسفل لربط هذا الجهاز بخزينة QOR الخاصة بك لمرة واحدة فقط.
      سيُحذف هذا الرابط نهائياً فور التفعيل.
    </p>
    <p style="font-size:12px;color:#fcd34d">
      💡 تأكد أنك فاتح الرابط في متصفح Safari أو Chrome (وليس المتصفح الداخلي لواتساب/تيليجرام) حتى يبقى التفعيل محفوظاً.
    </p>
    <form method="POST" action="/_preview-auth">
      <input type="hidden" name="action" value="redeem_pair" />
      <input type="hidden" name="pair" value="${escapeHtml(pairToken)}" />
      <input type="hidden" name="next" value="${escapeHtml(nextPath)}" />
      <button type="submit" class="btn">✅ تفعيل هذا الجهاز الآن · Pair Device</button>
    </form>
  </main>
</body>
</html>`;
}

async function enrollNewDevice(
  request: Request,
  env: PagesContext['env'],
  vault: DeviceVaultState
): Promise<{ device: EnrolledDevice; vault: DeviceVaultState } | null> {
  const activeDevices = vault.devices.filter((d) => d.active);
  if (vault.enrollmentLocked || activeDevices.length >= MAX_ENROLLED_DEVICES) {
    return null;
  }

  const device: EnrolledDevice = {
    id: generateRandomToken(32),
    label: describeDevice(request),
    deviceClass: detectDeviceClass(request),
    active: true,
    enrolledAt: new Date().toISOString(),
  };

  const nextVault: DeviceVaultState = {
    ...vault,
    devices: [...activeDevices, device],
  };

  if (env.STUDIO_DRAFTS_KV?.put) {
    await saveDeviceVault(env.STUDIO_DRAFTS_KV, nextVault);
  }

  return { device, vault: nextVault };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const nextPath = sanitizeNextPath(url.searchParams.get('next'), '/lab/002-light-bender-lab');
  const isHttps = url.protocol === 'https:';

  // 1. Logout clears both __Host-qor_preview and legacy qor_preview
  if (url.searchParams.get('logout') === '1') {
    const headers = new Headers({
      ...MAIN_SITE_SECURITY_HEADERS,
      Location: '/',
      'Cache-Control': 'no-store',
    });
    appendSetCookies(headers, buildClearCookieHeaders(isHttps));
    return new Response(null, { status: 302, headers });
  }

  const expectedSecret = context.env.STUDIO_PREVIEW_SECRET?.trim();
  if (!expectedSecret) {
    return notFoundResponse();
  }

  // 2. Private Device Vault Panel (/_preview-auth?panel=1)
  if (url.searchParams.get('panel') === '1') {
    const auth = await authenticatePreviewRequest(context.request, context.env);
    if (!auth.authorized) {
      return notFoundResponse();
    }

    let vault = auth.vault ?? (await loadDeviceVault(context.env.STUDIO_DRAFTS_KV));
    let currentDeviceId = auth.deviceId;
    const setCookies: string[] = [];
    let notice: string | undefined;

    // Seamless Slot 1 upgrade for already-authenticated legacy laptop cookie before lock
    if (auth.mode === 'legacy') {
      const enrolled = await enrollNewDevice(context.request, context.env, vault);
      if (!enrolled) {
        return notFoundResponse();
      }
      vault = enrolled.vault;
      currentDeviceId = enrolled.device.id;
      const v2Value = await createPreviewCookieValue(
        expectedSecret,
        vault.epoch,
        enrolled.device.id
      );
      setCookies.push(buildPreviewSetCookieHeader(v2Value, isHttps));
      if (isHttps) {
        // Retire legacy cookie once upgraded to __Host-qor_preview
        setCookies.push(
          `${LEGACY_PREVIEW_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
        );
      }
      notice = 'Legacy session automatically upgraded to Slot 1 (__Host-qor_preview).';
    }

    const headers = new Headers({
      ...MAIN_SITE_SECURITY_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
    });
    appendSetCookies(headers, setCookies);

    return new Response(
      renderDeviceVaultPanel({
        vault,
        currentDeviceId,
        notice,
        nextPath,
      }),
      { status: 200, headers }
    );
  }

  // 3. Bot-Safe Single-Use Pairing Link Landing Page (/_preview-auth?pair=<token>)
  // Does NOT consume token on GET so WhatsApp/Telegram/iMessage link previews never burn it.
  const pairToken = url.searchParams.get('pair')?.trim() ?? '';
  if (pairToken) {
    const kv = context.env.STUDIO_DRAFTS_KV;
    if (!kv || !PAIR_TOKEN_PATTERN.test(pairToken)) {
      return notFoundResponse();
    }

    const kvKey = `${PAIR_KV_PREFIX}${pairToken}`;
    const rawTicket = await kv.get(kvKey, 'text');
    if (!rawTicket) {
      return notFoundResponse();
    }

    let ticket: PairTicketRecord | null = null;
    try {
      const parsed: unknown = JSON.parse(rawTicket);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        ticket = parsed as PairTicketRecord;
      }
    } catch {
      return notFoundResponse();
    }

    if (!ticket || !Number.isFinite(ticket.expiresAt) || Date.now() > ticket.expiresAt) {
      if (kv.delete) await kv.delete(kvKey);
      return notFoundResponse();
    }

    const vault = await loadDeviceVault(kv);
    if (ticket.epoch !== vault.epoch) {
      return notFoundResponse();
    }

    const activeDevices = vault.devices.filter((d) => d.active);
    if (vault.enrollmentLocked || activeDevices.length >= MAX_ENROLLED_DEVICES) {
      return forbiddenResponse(
        'Device enrollment is locked or maximum 2-device limit reached.'
      );
    }

    const targetNext = sanitizeNextPath(
      url.searchParams.get('next') ?? ticket.nextPath,
      '/lab/002-light-bender-lab'
    );

    return new Response(
      renderPairConfirmPage(pairToken, targetNext, describeDevice(context.request)),
      {
        status: 200,
        headers: {
          ...MAIN_SITE_SECURITY_HEADERS,
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, no-store',
        },
      }
    );
  }

  // 4. Master Secret Bootstrap (/_preview-auth?key=<secret>)
  const providedKey = url.searchParams.get('key')?.trim() ?? '';
  if (!providedKey || !timingSafeEqual(providedKey, expectedSecret)) {
    return notFoundResponse();
  }

  const existingAuth = await authenticatePreviewRequest(context.request, context.env);
  const vault = existingAuth.vault ?? (await loadDeviceVault(context.env.STUDIO_DRAFTS_KV));

  let deviceId: string;
  let activeEpoch = vault.epoch;

  if (existingAuth.authorized && existingAuth.mode === 'v2' && existingAuth.deviceId) {
    deviceId = existingAuth.deviceId;
  } else {
    const enrolled = await enrollNewDevice(context.request, context.env, vault);
    if (!enrolled) {
      return forbiddenResponse(
        'Device enrollment is locked or maximum 2-device limit reached.'
      );
    }
    deviceId = enrolled.device.id;
    activeEpoch = enrolled.vault.epoch;
  }

  const token = await createPreviewCookieValue(expectedSecret, activeEpoch, deviceId);
  const headers = new Headers({
    ...MAIN_SITE_SECURITY_HEADERS,
    Location: sanitizeNextPath(url.searchParams.get('next'), '/'),
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', buildPreviewSetCookieHeader(token, isHttps));

  return new Response(null, { status: 302, headers });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const isHttps = url.protocol === 'https:';

  // Strict same-origin CSRF verification
  const origin = context.request.headers.get('Origin');
  if (!origin || origin !== url.origin) {
    return forbiddenResponse('Cross-origin POST rejected.');
  }

  const expectedSecret = context.env.STUDIO_PREVIEW_SECRET?.trim();
  if (!expectedSecret) {
    return notFoundResponse();
  }

  const bodyText = await context.request.text();
  const form = new URLSearchParams(bodyText);
  const action = form.get('action') ?? '';
  const nextPath = sanitizeNextPath(form.get('next'), '/lab/002-light-bender-lab');

  // Redeem single-use pairing ticket via same-origin POST (immune to messaging link-preview bots)
  if (action === 'redeem_pair') {
    const pairToken = (form.get('pair') ?? '').trim();
    const kv = context.env.STUDIO_DRAFTS_KV;
    if (!kv || !PAIR_TOKEN_PATTERN.test(pairToken)) {
      return notFoundResponse();
    }

    const kvKey = `${PAIR_KV_PREFIX}${pairToken}`;
    const rawTicket = await kv.get(kvKey, 'text');
    if (!rawTicket) {
      return notFoundResponse();
    }

    // Strict single-use: delete immediately before enrollment
    if (kv.delete) {
      await kv.delete(kvKey);
    }

    let ticket: PairTicketRecord | null = null;
    try {
      const parsed: unknown = JSON.parse(rawTicket);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        ticket = parsed as PairTicketRecord;
      }
    } catch {
      return notFoundResponse();
    }

    if (!ticket || !Number.isFinite(ticket.expiresAt) || Date.now() > ticket.expiresAt) {
      return notFoundResponse();
    }

    const vault = await loadDeviceVault(kv);
    if (ticket.epoch !== vault.epoch) {
      return notFoundResponse();
    }

    const enrolled = await enrollNewDevice(context.request, context.env, vault);
    if (!enrolled) {
      return forbiddenResponse(
        'Device enrollment is locked or maximum 2-device limit reached.'
      );
    }

    const cookieValue = await createPreviewCookieValue(
      expectedSecret,
      enrolled.vault.epoch,
      enrolled.device.id
    );
    const targetNext = sanitizeNextPath(
      form.get('next') ?? ticket.nextPath,
      '/lab/002-light-bender-lab'
    );

    const headers = new Headers({
      ...MAIN_SITE_SECURITY_HEADERS,
      Location: targetNext,
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', buildPreviewSetCookieHeader(cookieValue, isHttps));

    return new Response(null, { status: 303, headers });
  }

  const auth = await authenticatePreviewRequest(context.request, context.env);
  if (!auth.authorized) {
    return notFoundResponse();
  }

  const kv = context.env.STUDIO_DRAFTS_KV;
  let vault = auth.vault ?? (await loadDeviceVault(kv));
  let currentDeviceId = auth.deviceId;
  const setCookies: string[] = [];

  if (auth.mode === 'legacy') {
    const enrolled = await enrollNewDevice(context.request, context.env, vault);
    if (!enrolled) {
      return notFoundResponse();
    }
    vault = enrolled.vault;
    currentDeviceId = enrolled.device.id;
    const v2Value = await createPreviewCookieValue(
      expectedSecret,
      vault.epoch,
      enrolled.device.id
    );
    setCookies.push(buildPreviewSetCookieHeader(v2Value, isHttps));
    if (isHttps) {
      setCookies.push(
        `${LEGACY_PREVIEW_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
      );
    }
  }

  let notice: string | undefined;
  let error: string | undefined;
  let pairUrl: string | undefined;
  let qrSvg: string | undefined;

  if (action === 'generate_qr') {
    const activeCount = vault.devices.filter((d) => d.active).length;
    if (!kv?.put) {
      error = 'KV storage binding is required to generate one-time pairing links.';
    } else if (vault.enrollmentLocked) {
      error = 'Enrollment is locked. Unlock enrollment before pairing a new device.';
    } else if (activeCount >= MAX_ENROLLED_DEVICES) {
      error = `Maximum ${MAX_ENROLLED_DEVICES}-device limit reached. Revoke a device slot first.`;
    } else {
      const pairToken = generateRandomToken(32);
      const now = Date.now();
      const ticket: PairTicketRecord = {
        createdAt: now,
        expiresAt: now + PAIR_TTL_SECONDS * 1000,
        epoch: vault.epoch,
        nextPath,
      };
      await kv.put(`${PAIR_KV_PREFIX}${pairToken}`, JSON.stringify(ticket), {
        expirationTtl: PAIR_TTL_SECONDS,
      });
      pairUrl = `${url.origin}/_preview-auth?pair=${pairToken}&next=${encodeURIComponent(nextPath)}`;
      qrSvg = renderQrSvg(pairUrl);
      notice = `Generated a single-use pairing link valid for ${Math.round(PAIR_TTL_SECONDS / 60)} minutes.`;
    }
  } else if (action === 'toggle_lock') {
    if (!kv?.put) {
      error = 'KV storage binding is required to update lock state.';
    } else {
      vault = { ...vault, enrollmentLocked: !vault.enrollmentLocked };
      await saveDeviceVault(kv, vault);
      notice = vault.enrollmentLocked
        ? 'Enrollment locked — no additional devices can pair.'
        : 'Enrollment unlocked.';
    }
  } else if (action === 'revoke_device') {
    const targetId = (form.get('deviceId') ?? '').trim();
    if (!kv?.put) {
      error = 'KV storage binding is required to revoke devices.';
    } else if (!targetId) {
      error = 'Missing device identifier.';
    } else {
      const remaining = vault.devices.filter((d) => d.id !== targetId);
      vault = { ...vault, devices: remaining };
      await saveDeviceVault(kv, vault);
      if (targetId === currentDeviceId) {
        const headers = new Headers({
          ...MAIN_SITE_SECURITY_HEADERS,
          Location: '/',
          'Cache-Control': 'no-store',
        });
        appendSetCookies(headers, buildClearCookieHeaders(isHttps));
        return new Response(null, { status: 303, headers });
      }
      notice = 'Device revoked and slot freed.';
    }
  } else if (action === 'revoke_all') {
    if (!kv?.put) {
      error = 'KV storage binding is required to bump epoch.';
    } else {
      vault = {
        version: 2,
        epoch: vault.epoch + 1,
        enrollmentLocked: false,
        devices: [],
      };
      await saveDeviceVault(kv, vault);
      const headers = new Headers({
        ...MAIN_SITE_SECURITY_HEADERS,
        Location: '/',
        'Cache-Control': 'no-store',
      });
      appendSetCookies(headers, buildClearCookieHeaders(isHttps));
      return new Response(null, { status: 303, headers });
    }
  } else {
    error = 'Unknown vault action.';
  }

  const headers = new Headers({
    ...MAIN_SITE_SECURITY_HEADERS,
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
  });
  appendSetCookies(headers, setCookies);

  return new Response(
    renderDeviceVaultPanel({
      vault,
      currentDeviceId,
      notice,
      error,
      pairUrl,
      qrSvg,
      nextPath,
    }),
    { status: 200, headers }
  );
}
