/**
 * QOR — Catalog & Governance regression tests.
 *
 * Runs on the built-in Node.js test runner (zero extra dependencies):
 *   npm test
 *
 * Covered:
 *   1. Catalog structure, id/day uniqueness and bilingual copy.
 *   2. `scripts/governance-check.mjs` must pass on a healthy repository.
 *   3. `scripts/activate-experiment.mjs` must reject malformed ids,
 *      path-traversal attempts, the native lab, and missing files —
 *      without ever mutating the catalog.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_FILE = path.join(ROOT, 'src', 'domain', 'experiments.catalog.json');
const GOVERNANCE_SCRIPT = path.join(ROOT, 'scripts', 'governance-check.mjs');
const ACTIVATE_SCRIPT = path.join(ROOT, 'scripts', 'activate-experiment.mjs');

const ALLOWED_TRACKS = new Set(['space', 'physics', 'engineering', 'art-math', 'games']);
const ALLOWED_PLATFORMS = new Set(['Cross-Platform', 'Mobile First', 'Desktop 3D']);
const ALLOWED_STATUSES = new Set(['live', 'scheduled']);
const EXPERIMENT_ID_PATTERN = /^\d{3,4}-[a-z0-9-]+$/;
const ARABIC_PATTERN = /[\u0600-\u06FF]/;
const LATIN_PATTERN = /[A-Za-z]/;
const HTML_PATH_PATTERN = /^\/experiments\/[a-z0-9/_-]+\.html$/;
const NATIVE_EXPERIMENT_ID = '001-black-hole';

function readCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
}

function runScript(scriptPath, args = []) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

function snapshotCatalog() {
  return fs.readFileSync(CATALOG_FILE, 'utf8');
}

test('catalog is a well-formed array of 30 experiment records', () => {
  const catalog = readCatalog();

  assert.ok(Array.isArray(catalog), 'catalog root must be an array');
  assert.equal(catalog.length, 30, 'Season 01 must contain exactly 30 records');
});

test('experiment ids and days are unique and correctly formatted', () => {
  const catalog = readCatalog();
  const ids = new Set();
  const days = new Set();

  for (const record of catalog) {
    assert.match(record.id, EXPERIMENT_ID_PATTERN, `invalid id: ${record.id}`);
    assert.ok(!ids.has(record.id), `duplicate id: ${record.id}`);
    ids.add(record.id);

    assert.ok(Number.isInteger(record.day) && record.day >= 1, `invalid day for ${record.id}`);
    assert.ok(!days.has(record.day), `duplicate day: ${record.day}`);
    days.add(record.day);
  }
});

test('every record carries valid taxonomy and a bilingual EN/AR copy', () => {
  const catalog = readCatalog();

  for (const record of catalog) {
    for (const field of ['id', 'titleEn', 'titleAr', 'summaryEn', 'summaryAr']) {
      assert.equal(typeof record[field], 'string', `${record.id}: ${field} must be a string`);
      assert.ok(
        record[field].trim().length > 0,
        `${record.id}: ${field} must not be empty`
      );
    }

    assert.match(record.titleEn, LATIN_PATTERN, `${record.id}: titleEn must contain Latin text`);
    assert.match(record.summaryEn, LATIN_PATTERN, `${record.id}: summaryEn must contain Latin text`);
    assert.match(record.titleAr, ARABIC_PATTERN, `${record.id}: titleAr must contain Arabic text`);
    assert.match(record.summaryAr, ARABIC_PATTERN, `${record.id}: summaryAr must contain Arabic text`);

    assert.ok(ALLOWED_TRACKS.has(record.track), `${record.id}: unknown track "${record.track}"`);
    assert.ok(
      ALLOWED_PLATFORMS.has(record.platform),
      `${record.id}: unknown platform "${record.platform}"`
    );
    assert.ok(
      ALLOWED_STATUSES.has(record.status),
      `${record.id}: unknown status "${record.status}"`
    );
  }
});

test('the native lab stays live and every other live experiment ships a verified htmlPath', () => {
  const catalog = readCatalog();
  const live = catalog.filter((record) => record.status === 'live');

  assert.ok(live.length >= 1, 'at least one experiment must be live');

  const native = live.find((record) => record.id === NATIVE_EXPERIMENT_ID);
  assert.ok(native, `the native lab ${NATIVE_EXPERIMENT_ID} must stay live`);
  assert.equal(native.htmlPath, undefined, 'the native lab must not declare an htmlPath');

  for (const record of live) {
    if (record.id === NATIVE_EXPERIMENT_ID) continue;
    assert.match(
      record.htmlPath ?? '',
      HTML_PATH_PATTERN,
      `${record.id}: a published experiment must declare a verified htmlPath`
    );
  }
});

test('governance-check passes on the current repository', () => {
  const result = runScript(GOVERNANCE_SCRIPT);

  assert.equal(
    result.status,
    0,
    `governance-check failed:\n${result.stdout}\n${result.stderr}`
  );
  assert.match(result.stdout, /Governance Gate PASSED/);
});

test('activate-experiment rejects malformed ids and path traversal attempts', () => {
  const before = snapshotCatalog();
  const rejected = [
    '../evil',
    '../../etc/passwd',
    '002-light-bender-lab/../../escape',
    '..%2F..%2Fetc',
    'not-an-id',
    '001-black-hole',
    '999-does-not-exist',
  ];

  for (const attempt of rejected) {
    const result = runScript(ACTIVATE_SCRIPT, [attempt]);
    assert.notEqual(
      result.status,
      0,
      `activate-experiment must reject "${attempt}" but exited 0`
    );
    assert.ok(
      (result.stderr || '').trim().length > 0,
      `activate-experiment must explain why "${attempt}" was rejected`
    );
  }

  assert.equal(snapshotCatalog(), before, 'catalog must not be mutated by rejected attempts');

  const catalog = readCatalog();
  assert.ok(
    catalog.filter((record) => record.status === 'live').length >= 1,
    'no experiment may be activated by a rejected attempt'
  );
});

test('activate-experiment rejects ids without any argument', () => {
  const before = snapshotCatalog();
  const result = runScript(ACTIVATE_SCRIPT);

  assert.notEqual(result.status, 0);
  assert.equal(snapshotCatalog(), before);
});

function parseCloudflareHeadersFile(content) {
  const blocks = new Map();
  let currentRoute = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
      currentRoute = line;
      if (!blocks.has(currentRoute)) blocks.set(currentRoute, []);
    } else if (currentRoute) {
      blocks.get(currentRoute).push(line);
    }
  }
  return blocks;
}

test('Cloudflare _headers keeps strict CSP on /* and detaches it on /experiments/* and /studio-preview', () => {
  const headersPath = path.join(ROOT, 'public', '_headers');
  const blocks = parseCloudflareHeadersFile(fs.readFileSync(headersPath, 'utf8'));

  const rootRules = blocks.get('/*') ?? [];
  const rootCsp = rootRules.find((r) => r.startsWith('Content-Security-Policy:'));
  assert.ok(rootCsp, '/* must declare a Content-Security-Policy header');
  assert.match(rootCsp, /script-src 'self';/, '/* must keep strict script-src self');
  assert.doesNotMatch(
    rootCsp,
    /script-src[^;]*'unsafe-inline'/,
    '/* must not allow unsafe-inline scripts on the main app'
  );

  for (const route of ['/experiments/*', '/studio-preview', '/studio-preview/*']) {
    const rules = blocks.get(route) ?? [];
    assert.ok(rules.length > 0, `_headers must define a rule block for ${route}`);
    assert.ok(
      rules.includes('! Content-Security-Policy'),
      `${route} must detach inherited /* Content-Security-Policy (! Content-Security-Policy)`
    );
    assert.ok(
      rules.includes('! Referrer-Policy'),
      `${route} must detach inherited /* Referrer-Policy (! Referrer-Policy)`
    );
    const csp = rules.find((r) => r.startsWith('Content-Security-Policy:'));
    assert.ok(csp, `${route} must set its own Content-Security-Policy`);
    assert.match(
      csp,
      /script-src[^;]*'unsafe-inline'/,
      `${route} must allow inline scripts for standalone HTML simulations`
    );
  }

  for (const route of ['/studio-preview', '/studio-preview/*']) {
    const rules = blocks.get(route) ?? [];
    const csp = rules.find((r) => r.startsWith('Content-Security-Policy:')) ?? '';
    assert.match(
      csp,
      /frame-src[^;]*'self'/,
      `${route} must allow self frame-src so the inner srcdoc preview frame can mount`
    );
  }
});

test('Studio preview bridge isolates untrusted local HTML from the host app', () => {
  const bridgePath = path.join(ROOT, 'public', 'studio-preview', 'index.html');
  assert.ok(fs.existsSync(bridgePath), 'public/studio-preview/index.html must exist');
  const bridgeHtml = fs.readFileSync(bridgePath, 'utf8');

  assert.match(
    bridgeHtml,
    /event\.origin\s*!==\s*window\.location\.origin/,
    'studio preview bridge must verify event.origin === window.location.origin'
  );
  assert.match(
    bridgeHtml,
    /event\.source\s*!==\s*window\.parent/,
    'studio preview bridge must verify event.source === window.parent'
  );
  assert.doesNotMatch(
    bridgeHtml,
    /allow-same-origin/,
    'inner srcdoc preview iframe must not grant allow-same-origin'
  );

  const stagePath = path.join(ROOT, 'src', 'features', 'lab-shell', 'HtmlExperimentStage.tsx');
  const stageSrc = fs.readFileSync(stagePath, 'utf8');
  assert.match(
    stageSrc,
    /\/studio-preview\/index\.html/,
    'HtmlExperimentStage must load local previews via the /studio-preview/index.html bridge'
  );
  assert.doesNotMatch(
    stageSrc,
    /\bsrcDoc\s*=/,
    'HtmlExperimentStage must not render untrusted local HTML directly via srcDoc under /* CSP'
  );
});

test('QOR brand assets exist and public footer hides Creator Studio', () => {
  for (const rel of [
    'public/favicon.svg',
    'public/og-cover.jpg',
    'public/covers/001-black-hole.jpg',
    'public/brand/qor-mark.png',
    'public/brand/qor-mark-512.png',
    'public/brand/qor-banner.jpg',
    'public/brand/qor-card.jpg',
  ]) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing required brand asset: ${rel}`);
    assert.ok(fs.statSync(full).size > 200, `brand asset looks empty: ${rel}`);
  }

  const css = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8');
  assert.match(css, /color-scheme:\s*dark/, 'index.css must enforce dark color-scheme for native scrollbars');
  assert.match(css, /html\[dir="rtl"\]\s+\.font-mono-tabular/, 'index.css must override font-mono-tabular in RTL to preserve Arabic cursive joining');

  const footerSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'features', 'navigation', 'SiteFooter.tsx'),
    'utf8'
  );
  assert.doesNotMatch(
    footerSrc,
    /onUnlockCreator|Creator Studio/i,
    'SiteFooter must keep Creator Studio hidden from public visitors'
  );
});

test('Cloudflare Pages Functions enforce secret preview auth and Dynamic OG security headers', () => {
  const authFn = fs.readFileSync(path.join(ROOT, 'functions', '_preview-auth.ts'), 'utf8');
  assert.match(authFn, /timingSafeEqual/, '_preview-auth must use constant-time comparison');
  assert.match(authFn, /HttpOnly/, '_preview-auth cookie must be HttpOnly');
  assert.match(authFn, /status:\s*404/, '_preview-auth must return 404 on invalid/unconfigured key');

  const draftFn = fs.readFileSync(
    path.join(ROOT, 'functions', 'preview-drafts', '[id].ts'),
    'utf8'
  );
  assert.match(draftFn, /verifyPreviewCookie/, 'preview-drafts must verify signed preview cookie');
  assert.match(draftFn, /EXPERIMENT_SECURITY_HEADERS/, 'preview-drafts must attach experiment CSP');

  const labFn = fs.readFileSync(path.join(ROOT, 'functions', 'lab', '[id].ts'), 'utf8');
  assert.match(labFn, /MAIN_SITE_SECURITY_HEADERS/, 'lab OG function must preserve strict main CSP');
  assert.match(labFn, /HTMLRewriter/, 'lab OG function must rewrite OG metadata cleanly');
});

test('preview-drafts enforces cookie auth, optional KV overlay injection, and kill-switch while /experiments/* stays clean', async () => {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const draftMod = await server.ssrLoadModule('/functions/preview-drafts/[id].ts');
    const authMod = await server.ssrLoadModule('/functions/_lib/previewAuth.ts');

    const secret = 'test-preview-secret-key-32-chars-min';
    const desktopUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
    const deviceId = 'desktop-device-id-0123456789abcdef';
    const validCookie = await authMod.createPreviewCookieValue(secret, 1, deviceId);
    const enrolledVault = JSON.stringify({
      version: 2,
      epoch: 1,
      enrollmentLocked: false,
      devices: [
        {
          id: deviceId,
          label: 'Windows Laptop',
          deviceClass: 'desktop',
          active: true,
          enrolledAt: new Date().toISOString(),
        },
      ],
    });
    const sampleHtml = '<!doctype html><html><body><canvas id="c"></canvas></body></html>';
    const sampleProfile = JSON.stringify({
      schema: 'qor-cinema-profile/v1',
      experimentId: '002-light-bender-lab',
      note: '</script><script>alert(1)</script>',
    });
    const sampleDirector = 'window.__DIRECTOR_RAN__ = true;';

    // 1. Unauthenticated request -> 404 with zero KV reads
    let kvReadsUnauth = 0;
    const unauthRes = await draftMod.onRequestGet({
      request: new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab'),
      params: { id: '002-light-bender-lab' },
      env: {
        STUDIO_PREVIEW_SECRET: secret,
        STUDIO_DRAFTS_KV: {
          async get() {
            kvReadsUnauth += 1;
            return sampleHtml;
          },
        },
      },
      next: async () => new Response('next'),
    });
    assert.equal(unauthRes.status, 404, 'unauthenticated /preview-drafts/* must return 404');
    assert.equal(kvReadsUnauth, 0, 'unauthenticated request must never touch KV');

    // 2. Authorized request with kill-switch (no _studio/director.js in KV) -> untouched HTML
    const killSwitchKv = new Map([
      ['_auth/devices.json', enrolledVault],
      ['drafts/002-light-bender-lab.html', sampleHtml],
      ['_studio/profiles/002-light-bender-lab.json', sampleProfile],
    ]);
    const killSwitchRes = await draftMod.onRequestGet({
      request: new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab', {
        headers: {
          Cookie: `${authMod.PREVIEW_COOKIE_NAME}=${validCookie}`,
          'User-Agent': desktopUa,
        },
      }),
      params: { id: '002-light-bender-lab' },
      env: {
        STUDIO_PREVIEW_SECRET: secret,
        STUDIO_DRAFTS_KV: {
          async get(key) {
            return killSwitchKv.get(key) ?? null;
          },
        },
      },
      next: async () => new Response('next'),
    });
    assert.equal(killSwitchRes.status, 200);
    assert.equal(await killSwitchRes.text(), sampleHtml, 'kill-switch must leave draft HTML byte-for-byte untouched');

    // 3. Authorized request with _studio/director.js + profile in KV -> safely injected before </body>
    const activeKv = new Map([
      ['_auth/devices.json', enrolledVault],
      ['drafts/002-light-bender-lab.html', sampleHtml],
      ['_studio/director.js', sampleDirector],
      ['_studio/profiles/002-light-bender-lab.json', sampleProfile],
    ]);
    const activeRes = await draftMod.onRequestGet({
      request: new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab', {
        headers: {
          Cookie: `${authMod.PREVIEW_COOKIE_NAME}=${validCookie}`,
          'User-Agent': desktopUa,
        },
      }),
      params: { id: '002-light-bender-lab' },
      env: {
        STUDIO_PREVIEW_SECRET: secret,
        STUDIO_DRAFTS_KV: {
          async get(key) {
            return activeKv.get(key) ?? null;
          },
        },
      },
      next: async () => new Response('next'),
    });
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.headers.get('Cache-Control'), 'private, no-store');
    const body = await activeRes.text();
    assert.match(body, /window\.__QOR_CINEMA_PROFILE__=/, 'must inject cinema profile when director.js is active');
    assert.match(body, /window\.__DIRECTOR_RAN__ = true;/, 'must inject inline director script');
    assert.ok(
      body.indexOf('window.__DIRECTOR_RAN__') < body.lastIndexOf('</body>'),
      'overlay script must be injected before </body>'
    );
    assert.doesNotMatch(
      body,
      /<\/script><script>alert\(1\)<\/script>/,
      'inline JSON serialization must escape </script> sequences'
    );
  } finally {
    await server.close();
  }

  // 4. Verify public /experiments/* has zero studio injection footprint
  const publicExperimentsDir = path.join(ROOT, 'public', 'experiments');
  if (fs.existsSync(publicExperimentsDir)) {
    const stack = [publicExperimentsDir];
    while (stack.length) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.toLowerCase().endsWith('.html')) {
          const html = fs.readFileSync(full, 'utf8');
          assert.doesNotMatch(
            html,
            /__QOR_CINEMA_PROFILE__|_studio\/director\.js/,
            `public experiment ${entry.name} must remain completely clean of studio code`
          );
        }
      }
    }
  }

  // 5. Verify public-safe QOR Ecosystem Contract documentation
  const contractPath = path.join(ROOT, 'docs', 'QOR-ECOSYSTEM-CONTRACT.md');
  assert.ok(fs.existsSync(contractPath), 'docs/QOR-ECOSYSTEM-CONTRACT.md must exist');
  const contractText = fs.readFileSync(contractPath, 'utf8');
  for (const attr of [
    'data-qor-stage',
    'data-qor-stage-mode',
    'data-qor-start',
    'data-qor-hook',
    'data-qor-control',
    'data-qor-range',
    'data-qor-drawer-toggle',
    'data-qor-lang',
    'data-qor-danger',
  ]) {
    assert.ok(contractText.includes(attr), `contract doc must document ${attr}`);
  }
  assert.match(contractText, /navigator\.language/, 'contract doc must document navigator.language auto-init');
  assert.match(contractText, /\?lang=ar\|en/, 'contract doc must document ?lang=ar|en query override');
  assert.doesNotMatch(
    contractText,
    /\bCloudflare KV\b|\bSTUDIO_DRAFTS_KV\b|_studio\/|private vault/i,
    'public contract doc must not mention KV storage or private infrastructure'
  );
});

test('CSP and security headers in functions/_lib/previewAuth.ts stay in exact parity with public/_headers', async () => {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const authMod = await server.ssrLoadModule('/functions/_lib/previewAuth.ts');
    const headersPath = path.join(ROOT, 'public', '_headers');
    const blocks = parseCloudflareHeadersFile(fs.readFileSync(headersPath, 'utf8'));

    const parseBlockHeaders = (route) => {
      const map = new Map();
      for (const line of blocks.get(route) ?? []) {
        if (line.startsWith('!')) continue;
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
      }
      return map;
    };

    const rootHeaders = parseBlockHeaders('/*');
    for (const [key, value] of Object.entries(authMod.MAIN_SITE_SECURITY_HEADERS)) {
      assert.equal(
        value,
        rootHeaders.get(key),
        `MAIN_SITE_SECURITY_HEADERS["${key}"] must match /* in public/_headers`
      );
    }

    const expHeaders = parseBlockHeaders('/experiments/*');
    assert.equal(
      authMod.EXPERIMENT_SECURITY_HEADERS['Content-Security-Policy'],
      expHeaders.get('Content-Security-Policy'),
      'EXPERIMENT_SECURITY_HEADERS CSP must match /experiments/* in public/_headers'
    );
    assert.equal(
      authMod.EXPERIMENT_SECURITY_HEADERS['Referrer-Policy'],
      expHeaders.get('Referrer-Policy'),
      'EXPERIMENT_SECURITY_HEADERS Referrer-Policy must match /experiments/* in public/_headers'
    );
    for (const inherited of ['X-Content-Type-Options', 'X-Frame-Options', 'Permissions-Policy']) {
      assert.equal(
        authMod.EXPERIMENT_SECURITY_HEADERS[inherited],
        rootHeaders.get(inherited),
        `EXPERIMENT_SECURITY_HEADERS["${inherited}"] must match inherited /* header`
      );
    }
  } finally {
    await server.close();
  }
});

test('2-device security vault enforces 404 gating, single-use 60s QR pairing, 2-device cap, lock, epoch revoke, and __Host-qor_preview attributes', async () => {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const authFn = await server.ssrLoadModule('/functions/_preview-auth.ts');
    const authLib = await server.ssrLoadModule('/functions/_lib/previewAuth.ts');
    const qrMod = await server.ssrLoadModule('/functions/_lib/qrSvg.ts');

    const secret = 'vault-enterprise-secret-2026-qor-xyz';
    const desktopUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
    const iphoneUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';

    const store = new Map();
    const ttls = new Map();
    const kv = {
      async get(key) {
        return store.has(key) ? store.get(key) : null;
      },
      async put(key, value, options) {
        store.set(key, value);
        if (options?.expirationTtl !== undefined) {
          ttls.set(key, options.expirationTtl);
        }
      },
      async delete(key) {
        store.delete(key);
      },
    };
    const env = { STUDIO_PREVIEW_SECRET: secret, STUDIO_DRAFTS_KV: kv };
    const next = async () => new Response('next');

    const extractCookiePair = (res, cookieName) => {
      const setCookies =
        typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie()
          : [res.headers.get('Set-Cookie')].filter(Boolean);
      const found = setCookies.find((c) => c.startsWith(`${cookieName}=`));
      assert.ok(found, `Expected Set-Cookie for ${cookieName}, got: ${setCookies.join(' | ')}`);
      return found;
    };

    // 1. Unauthenticated GET & POST to /_preview-auth?panel=1 return 404
    const unauthPanelGet = await authFn.onRequestGet({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1'),
      params: {},
      env,
      next,
    });
    assert.equal(unauthPanelGet.status, 404, 'unauthenticated GET panel must return 404');

    const unauthPanelPost = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'action=generate_qr',
      }),
      params: {},
      env,
      next,
    });
    assert.equal(unauthPanelPost.status, 404, 'unauthenticated POST panel must return 404');

    // Cross-origin POST rejected with 403
    const crossOriginPost = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'action=generate_qr',
      }),
      params: {},
      env,
      next,
    });
    assert.equal(crossOriginPost.status, 403, 'cross-origin POST must be rejected with 403');

    // 2. Seamless legacy qor_preview -> Slot 1 upgrade to __Host-qor_preview on HTTPS
    const legacyCookie = await authLib.createLegacyPreviewCookieValue(secret);
    const upgradeRes = await authFn.onRequestGet({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        headers: {
          Cookie: `qor_preview=${legacyCookie}`,
          'User-Agent': desktopUa,
        },
      }),
      params: {},
      env,
      next,
    });
    assert.equal(upgradeRes.status, 200, 'legacy cookie should seamlessly upgrade on ?panel=1');
    const hostCookieHeader = extractCookiePair(upgradeRes, '__Host-qor_preview');
    assert.match(hostCookieHeader, /HttpOnly/, '__Host-qor_preview must set HttpOnly');
    assert.match(hostCookieHeader, /Secure/, '__Host-qor_preview must set Secure on HTTPS');
    assert.match(hostCookieHeader, /SameSite=Lax/, '__Host-qor_preview must set SameSite=Lax');
    assert.match(hostCookieHeader, /Path=\//, '__Host-qor_preview must set Path=/');
    assert.doesNotMatch(hostCookieHeader, /Domain=/i, '__Host-qor_preview must never set Domain');

    const laptopCookieValue = hostCookieHeader.split(';')[0];

    // Device-class mismatch: replaying laptop desktop cookie from iPhone UA must fail
    const stolenCheck = await authLib.verifyPreviewCookie(
      new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab', {
        headers: { Cookie: laptopCookieValue, 'User-Agent': iphoneUa },
      }),
      env
    );
    assert.equal(stolenCheck, false, 'desktop cookie must fail when replayed with mobile User-Agent');

    // Local HTTP dev fallback uses qor_preview without Secure attribute
    const httpCookie = authLib.buildPreviewSetCookieHeader('v2.1.testdeviceid123456.9999999999.sig', false);
    assert.ok(httpCookie.startsWith('qor_preview='), 'HTTP dev cookie must use qor_preview');
    assert.doesNotMatch(httpCookie, /;\s*Secure\b/, 'HTTP dev cookie must omit Secure');

    // 3. Authenticated POST generates 180s one-time bot-safe pairing link + optional offline SVG QR
    const genQrRes = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          Cookie: laptopCookieValue,
          'User-Agent': desktopUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'action=generate_qr&next=%2Flab%2F002-light-bender-lab',
      }),
      params: {},
      env,
      next,
    });
    assert.equal(genQrRes.status, 200);
    const qrHtml = await genQrRes.text();
    assert.match(qrHtml, /https:\/\/qor-lab\.pages\.dev\/_preview-auth\?pair=/, 'panel must display copyable one-time pairing link');
    assert.match(qrHtml, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, 'panel must render inline local SVG QR');
    assert.doesNotMatch(qrHtml, /chart\.googleapis|api\.qrserver|quickchart/i, 'panel must never use external QR APIs');

    const pairKeys = [...store.keys()].filter((k) => k.startsWith('_auth/pair/'));
    assert.equal(pairKeys.length, 1, 'exactly one pair token should be written to KV');
    assert.equal(ttls.get(pairKeys[0]), 180, 'pair token must use 180-second (3 min) KV TTL');
    const pairToken = pairKeys[0].slice('_auth/pair/'.length);

    // Sanity-check standalone QR matrix finder pattern + dark module
    const matrix = qrMod.buildQrMatrix(`https://qor-lab.pages.dev/_preview-auth?pair=${pairToken}`);
    assert.ok(matrix.size >= 21, 'QR matrix must be at least Version 1 (21x21)');
    assert.equal(matrix.modules[0], 1, 'top-left finder corner must be dark');
    assert.equal(matrix.modules[(matrix.size - 8) * matrix.size + 8], 1, 'QR dark module must be set');

    // Bot-safe GET landing page: messaging link preview (WhatsApp/Telegram) MUST NOT consume token
    const botPreviewRes = await authFn.onRequestGet({
      request: new Request(
        `https://qor-lab.pages.dev/_preview-auth?pair=${pairToken}&next=%2Flab%2F002-light-bender-lab`,
        { headers: { 'User-Agent': 'WhatsApp/2.24.0' } }
      ),
      params: {},
      env,
      next,
    });
    assert.equal(botPreviewRes.status, 200, 'GET pairing link must render safe confirmation page');
    assert.equal(store.has(pairKeys[0]), true, 'GET link preview must NOT consume the one-time token');
    assert.equal(botPreviewRes.headers.get('Set-Cookie'), null, 'GET confirmation page must never issue a cookie');

    // Same-origin POST redeem_pair on iPhone enrolls Slot 2, deletes pair token, issues __Host-qor_preview
    const firstPairRes = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          'User-Agent': iphoneUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `action=redeem_pair&pair=${encodeURIComponent(pairToken)}&next=%2Flab%2F002-light-bender-lab`,
      }),
      params: {},
      env,
      next,
    });
    assert.equal(firstPairRes.status, 303, 'first pair redemption must redirect');
    assert.equal(firstPairRes.headers.get('Location'), '/lab/002-light-bender-lab');
    assert.equal(store.has(pairKeys[0]), false, 'pair token must be deleted immediately on first redemption');
    const iphoneCookieHeader = extractCookiePair(firstPairRes, '__Host-qor_preview');
    const iphoneCookieValue = iphoneCookieHeader.split(';')[0];

    // Second redemption attempt (POST or GET) -> 404
    const secondPairRes = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          'User-Agent': iphoneUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `action=redeem_pair&pair=${encodeURIComponent(pairToken)}`,
      }),
      params: {},
      env,
      next,
    });
    assert.equal(secondPairRes.status, 404, 'reused pair token must return 404');

    // 4. 2-device cap rejects 3rd device enrollment
    const thirdDeviceRes = await authFn.onRequestGet({
      request: new Request(`https://qor-lab.pages.dev/_preview-auth?key=${secret}`, {
        headers: { 'User-Agent': desktopUa },
      }),
      params: {},
      env,
      next,
    });
    assert.equal(thirdDeviceRes.status, 403, '3rd device enrollment must be rejected when 2 slots are occupied');

    // Lock enrollment blocks pairing even after freeing a slot
    const vaultAfter2 = JSON.parse(store.get('_auth/devices.json'));
    const iphoneId = vaultAfter2.devices[1].id;
    await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          Cookie: laptopCookieValue,
          'User-Agent': desktopUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `action=revoke_device&deviceId=${encodeURIComponent(iphoneId)}`,
      }),
      params: {},
      env,
      next,
    });
    // iPhone cookie is now invalid after revoke
    assert.equal(
      await authLib.verifyPreviewCookie(
        new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab', {
          headers: { Cookie: iphoneCookieValue, 'User-Agent': iphoneUa },
        }),
        env
      ),
      false,
      'revoked device cookie must be rejected'
    );

    // Toggle lock ON
    await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          Cookie: laptopCookieValue,
          'User-Agent': desktopUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'action=toggle_lock',
      }),
      params: {},
      env,
      next,
    });
    assert.equal(JSON.parse(store.get('_auth/devices.json')).enrollmentLocked, true);

    const lockedEnrollRes = await authFn.onRequestGet({
      request: new Request(`https://qor-lab.pages.dev/_preview-auth?key=${secret}`, {
        headers: { 'User-Agent': iphoneUa },
      }),
      params: {},
      env,
      next,
    });
    assert.equal(lockedEnrollRes.status, 403, 'locked vault must reject new enrollment even with free slot');

    // 5. Global epoch revocation invalidates all active cookies immediately
    const revokeAllRes = await authFn.onRequestPost({
      request: new Request('https://qor-lab.pages.dev/_preview-auth?panel=1', {
        method: 'POST',
        headers: {
          Origin: 'https://qor-lab.pages.dev',
          Cookie: laptopCookieValue,
          'User-Agent': desktopUa,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'action=revoke_all',
      }),
      params: {},
      env,
      next,
    });
    assert.equal(revokeAllRes.status, 303);
    assert.equal(JSON.parse(store.get('_auth/devices.json')).epoch, 2, 'revoke_all must increment global epoch');

    const afterRevokeAll = await authLib.verifyPreviewCookie(
      new Request('https://qor-lab.pages.dev/preview-drafts/002-light-bender-lab', {
        headers: { Cookie: laptopCookieValue, 'User-Agent': desktopUa },
      }),
      env
    );
    assert.equal(afterRevokeAll, false, 'bumping epoch must invalidate all existing device cookies');
  } finally {
    await server.close();
  }
});
