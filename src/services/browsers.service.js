const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { dialog } = require('electron');
const { chromium } = require('playwright-core');

const KNOWN_WINDOWS_BROWSERS = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    engine: 'chromium',
    paths: [
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
    ]
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    engine: 'chromium',
    paths: [
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe')
    ]
  },
  {
    id: 'brave',
    name: 'Brave',
    engine: 'chromium',
    paths: [
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe')
    ]
  },
  {
    id: 'opera',
    name: 'Opera',
    engine: 'chromium',
    paths: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs\\Opera\\opera.exe'),
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Opera\\opera.exe')
    ]
  },
  {
    id: 'operagx',
    name: 'Opera GX',
    engine: 'chromium',
    paths: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs\\Opera GX\\opera.exe'),
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Opera GX\\opera.exe')
    ]
  },
  {
    id: 'firefox',
    name: 'Mozilla Firefox',
    engine: 'gecko',
    paths: [
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Mozilla Firefox\\firefox.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Mozilla Firefox\\firefox.exe')
    ]
  },
  {
    id: 'tor',
    name: 'Tor Browser',
    engine: 'tor',
    paths: [
      path.join(process.env.DESKTOP || path.join(process.env.USERPROFILE || '', 'Desktop'), 'Tor Browser\\Browser\\firefox.exe'),
      path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Tor Browser\\Browser\\firefox.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Tor Browser\\Browser\\firefox.exe')
    ]
  }
];

function detectInstalledBrowsers() {
  const results = [];
  for (const item of KNOWN_WINDOWS_BROWSERS) {
    const exePath = item.paths.find((p) => p && fs.existsSync(p));
    if (exePath) {
      results.push({
        id: item.id,
        name: item.name,
        engine: item.engine,
        executablePath: exePath,
        detected: true
      });
    }
  }
  return results;
}

function inferBrowserEngine(browserId = '', executablePath = '') {
  const idLower = String(browserId).toLowerCase();
  const exeName = path.basename(String(executablePath || '')).toLowerCase();
  if (idLower === 'tor' || exeName.includes('tor')) return 'tor';
  if (idLower === 'firefox' || exeName === 'firefox.exe') return 'gecko';
  return 'chromium';
}

function normalizeSameSite(val) {
  if (!val) return 'Lax';
  const v = String(val).toLowerCase().trim();
  if (v === 'strict') return 'Strict';
  if (v === 'none' || v === 'no_restriction') return 'None';
  return 'Lax';
}

function parseCookiesInput(rawCookies) {
  if (!rawCookies) return [];
  if (Array.isArray(rawCookies)) {
    return rawCookies
      .filter((c) => c && c.name && c.value !== undefined && c.value !== null)
      .map((c) => {
        const sameSite = normalizeSameSite(c.sameSite);
        const cookie = {
          name: String(c.name).trim(),
          value: String(c.value),
          path: c.path || '/',
          httpOnly: Boolean(c.httpOnly),
          secure: sameSite === 'None' ? true : Boolean(c.secure),
          sameSite
        };
        if (c.url) cookie.url = String(c.url).trim();
        else if (c.domain) cookie.domain = String(c.domain).trim();
        if (typeof c.expires === 'number' && c.expires > 0) cookie.expires = c.expires;
        else if (typeof c.expirationDate === 'number' && c.expirationDate > 0) cookie.expires = c.expirationDate;
        return cookie;
      })
      .filter((c) => c.name && (c.url || c.domain));
  }

  const trimmed = String(rawCookies).trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    return parseCookiesInput(Array.isArray(parsed) ? parsed : [parsed]);
  }
  return [];
}

async function applyCookiesSafely(context, cookies) {
  if (!Array.isArray(cookies) || cookies.length === 0) return;
  try {
    await context.addCookies(cookies);
  } catch {
    for (const c of cookies) {
      try {
        await context.addCookies([c]);
      } catch {}
    }
  }
}

function resolveStartUrl(profile, security) {
  return security.sanitizeHttpUrl(profile.startUrl) || 'https://whoer.net';
}

function notifyProfileClosed(appState, profileId) {
  appState.removeActiveSession(profileId);
  const win = appState.getMainWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send('profile-closed', profileId);
  }
}

async function launchChromiumIsolated(profile, storageDir, startUrl, security, appState, storage) {
  const width = Number(profile.viewport?.width) || 1440;
  const height = Number(profile.viewport?.height) || 900;
  const hasProxy = Boolean(profile.proxy && String(profile.proxy).trim());
  const proxyConfig = security.parseProxy(profile.proxy);
  if (hasProxy && !proxyConfig) {
    throw new Error('Configuração de proxy/VPN inválida.');
  }

  const args = [
    `--window-size=${width},${height}`,
    '--proxy-bypass-list=<-loopback>'
  ];

  if ((profile.webrtcMode || 'block_udp') === 'block_udp') {
    args.push(
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--enforce-webrtc-ip-handling-policy'
    );
  }

  const contextOptions = {
    headless: false,
    args,
    viewport: null,
    ignoreHTTPSErrors: Boolean(profile.ignoreHTTPSErrors)
  };

  if (profile.executablePath && fs.existsSync(profile.executablePath)) {
    contextOptions.executablePath = profile.executablePath;
  }
  if (proxyConfig) contextOptions.proxy = proxyConfig;
  if (profile.userAgent) contextOptions.userAgent = profile.userAgent;
  if (profile.timezone) contextOptions.timezoneId = profile.timezone;
  if (profile.locale) contextOptions.locale = profile.locale;

  const context = await chromium.launchPersistentContext(storageDir, contextOptions);

  const profileLabel = String(profile.name || 'Perfil').replace(/["\\]/g, '');
  await context.addInitScript(
    ({ label, useCanvasNoise }) => {
      const applyBadgeTitle = () => {
        const prefix = `[${label}] `;
        if (document.title && !document.title.startsWith(prefix)) {
          document.title = `${prefix}${document.title}`;
        } else if (!document.title) {
          document.title = `${label} — Sessão Isolada`;
        }
      };

      document.addEventListener('DOMContentLoaded', applyBadgeTitle, { once: true });
      window.addEventListener('load', applyBadgeTitle, { once: true });
      setTimeout(applyBadgeTitle, 400);

      if (useCanvasNoise) {
        const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function (...fnArgs) {
          const ctx = this.getContext('2d');
          if (ctx && this.width > 0 && this.height > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.01)';
            ctx.fillRect(0, 0, 1, 1);
          }
          return origToDataURL.apply(this, fnArgs);
        };
      }
    },
    { label: profileLabel, useCanvasNoise: profile.canvasNoise !== false }
  );

  await applyCookiesSafely(context, profile.cookies);

  context.on('close', async () => {
    try {
      const latestCookies = await context.cookies();
      if (Array.isArray(latestCookies)) {
        const all = storage.readJsonSafe(storage.DB_PATH, []);
        const idx = all.findIndex((p) => p.id === profile.id);
        if (idx !== -1) {
          all[idx].cookies = latestCookies;
          all[idx].lastUsedAt = new Date().toISOString();
          storage.writeAtomic(storage.DB_PATH, JSON.stringify(all, null, 2));
        }
      }
    } catch {}
    notifyProfileClosed(appState, profile.id);
  });

  appState.registerActiveSession(profile.id, { context, engine: 'chromium' });

  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();
  await page.goto(startUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});

  return { ok: true, id: profile.id, engine: 'chromium' };
}

function launchFirefoxIsolated(profile, storageDir, startUrl, appState, storage) {
  const exePath = profile.executablePath;
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Executável do Firefox não encontrado. Selecione o caminho do firefox.exe.');
  }

  storage.ensureDir(storageDir);
  const args = ['-profile', storageDir, '-no-remote'];
  if (startUrl) args.push('-new-window', startUrl);

  const childProcess = spawn(exePath, args, {
    detached: false,
    stdio: 'ignore',
    windowsHide: false
  });

  childProcess.on('exit', () => notifyProfileClosed(appState, profile.id));
  childProcess.on('error', () => notifyProfileClosed(appState, profile.id));

  appState.registerActiveSession(profile.id, { childProcess, engine: 'gecko' });
  return { ok: true, id: profile.id, engine: 'gecko' };
}

function launchTorBrowserProfile(profile, storageDir, appState, storage) {
  const exePath = profile.executablePath;
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('Executável do Tor Browser não encontrado. Selecione o firefox.exe dentro da pasta Tor Browser.');
  }

  storage.ensureDir(storageDir);
  const childProcess = spawn(exePath, ['-profile', storageDir], {
    detached: false,
    stdio: 'ignore',
    windowsHide: false
  });

  childProcess.on('exit', () => notifyProfileClosed(appState, profile.id));
  childProcess.on('error', () => notifyProfileClosed(appState, profile.id));

  appState.registerActiveSession(profile.id, { childProcess, engine: 'tor' });
  return { ok: true, id: profile.id, engine: 'tor' };
}

function registerBrowsersService({ ipcMain, dialog: injectedDialog, appState }) {
  const dlg = injectedDialog || dialog;

  ipcMain.handle('detect-browsers', () => detectInstalledBrowsers());

  const pickHandler = async () => {
    const win = appState.getMainWindow();
    const res = await dlg.showOpenDialog(win, {
      title: 'Selecionar Executável do Navegador',
      properties: ['openFile'],
      filters: [
        { name: 'Executáveis Windows', extensions: ['exe'] },
        { name: 'Todos os Arquivos', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) {
      return { canceled: true, executablePath: '' };
    }
    return { canceled: false, executablePath: res.filePaths[0] };
  };

  ipcMain.handle('pick-browser-executable', pickHandler);
  ipcMain.handle('dialog-pick-browser', pickHandler);

  return {
    detectInstalledBrowsers,
    inferBrowserEngine,
    parseCookiesInput,
    resolveStartUrl,
    launchChromiumIsolated,
    launchFirefoxIsolated,
    launchTorBrowserProfile
  };
}

module.exports = registerBrowsersService;
module.exports.detectInstalledBrowsers = detectInstalledBrowsers;
module.exports.inferBrowserEngine = inferBrowserEngine;
module.exports.parseCookiesInput = parseCookiesInput;
module.exports.resolveStartUrl = resolveStartUrl;
module.exports.launchChromiumIsolated = launchChromiumIsolated;
module.exports.launchFirefoxIsolated = launchFirefoxIsolated;
module.exports.launchTorBrowserProfile = launchTorBrowserProfile;
