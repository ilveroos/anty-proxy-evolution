const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const APP_VERSION = '2.0.0-evolution';
const DEVELOPER_INSTAGRAM = 'https://www.instagram.com/harryilveroo/';
const DISCORD_INVITE_URL = 'https://discord.gg/HNFUax37a';
const OLLAMA_DEFAULT_URL = 'http://127.0.0.1:11434';

// Backend remoto opcional/configurável (ex.: Cloudflare Worker / Supabase Edge / PHP)
// Evita deixar credenciais privilegiadas ou segredos administrativos no código do cliente.
const REMOTE_LICENSE_API_URL =
  process.env.ANTY_REMOTE_API_URL ||
  process.env.ANTIDETECT_API_URL ||
  'http://127.0.0.1/antidetect/api.php';

// Chave pública HMAC/Ed25519 ou segredo de verificação apenas se configurado via ambiente em build/servidor.
// Nunca colocar segredos administrativos ou senhas mestras hardcoded no executável.
const OFFLINE_TOKEN_VERIFY_KEY = process.env.ANTY_LICENSE_PUBLIC_KEY || '';

const USER_DATA_DIR = app.getPath('userData');
const DB_PATH = path.join(USER_DATA_DIR, 'profiles_db.json');
const SESSION_PATH = path.join(USER_DATA_DIR, 'auth_session.json');
const LICENSE_CACHE_PATH = path.join(USER_DATA_DIR, 'license_state.json');
const PLANS_CONFIG_PATH = path.join(USER_DATA_DIR, 'plans_config.json');
const LOCAL_USERS_PATH = path.join(USER_DATA_DIR, 'local_users.json');
const NETWORK_NODES_PATH = path.join(USER_DATA_DIR, 'network_nodes.json');
const CHAT_STORAGE_PATH = path.join(USER_DATA_DIR, 'support_chat.json');
const PROFILES_STORAGE_DIR = path.join(USER_DATA_DIR, 'browser_profiles');
const ICON_PATH = path.join(__dirname, 'icon.ico');

const DEFAULT_PLANS = [
  { id: 'trial', name: 'Teste', priceBrl: 0, durationDays: 3, maxProfiles: 5, maxConcurrent: 1, active: true },
  { id: 'monthly', name: 'Mensal', priceBrl: 49.9, durationDays: 30, maxProfiles: 50, maxConcurrent: 5, active: true },
  { id: 'quarterly', name: 'Trimestral', priceBrl: 119.9, durationDays: 90, maxProfiles: 150, maxConcurrent: 10, active: true },
  { id: 'semiannual', name: 'Semestral', priceBrl: 199.9, durationDays: 180, maxProfiles: 500, maxConcurrent: 20, active: true },
  { id: 'annual', name: 'Anual', priceBrl: 299.9, durationDays: 365, maxProfiles: 1000, maxConcurrent: 50, active: true },
  { id: 'lifetime', name: 'Vitalício', priceBrl: 150, durationDays: null, maxProfiles: 999999, maxConcurrent: 999, active: true }
];

const BUILTIN_FREE_NODES = [
  { id: 'free_us_1', type: 'VPN-PROXY', country: 'US', label: 'US-East Tunnel #01 (Free)', protocol: 'http', host: '47.251.122.81', port: 8888, username: '', password: '', source: 'free' },
  { id: 'free_br_1', type: 'VPN-PROXY', country: 'BR', label: 'BR-São Paulo Node #01 (Free)', protocol: 'http', host: '177.54.144.208', port: 8080, username: '', password: '', source: 'free' },
  { id: 'free_de_1', type: 'VPN-PROXY', country: 'DE', label: 'DE-Frankfurt Shield #02 (Free)', protocol: 'http', host: '159.69.57.20', port: 8880, username: '', password: '', source: 'free' },
  { id: 'free_sg_1', type: 'VPN-PROXY', country: 'SG', label: 'SG-Singapore Relay #03 (Free)', protocol: 'socks5', host: '8.219.97.248', port: 1080, username: '', password: '', source: 'free' },
  { id: 'free_ca_1', type: 'VPN-PROXY', country: 'CA', label: 'CA-Toronto Bridge #04 (Free)', protocol: 'http', host: '198.50.198.93', port: 3128, username: '', password: '', source: 'free' },
  { id: 'free_nl_1', type: 'VPN-PROXY', country: 'NL', label: 'NL-Amsterdam Core #05 (Free)', protocol: 'http', host: '185.199.229.156', port: 7492, username: '', password: '', source: 'free' }
];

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

const activeSessions = new Map();
let cachedFreeNodes = [...BUILTIN_FREE_NODES];
let mainWindow = null;
let currentAuth = null;

// ================= FUNÇÕES DE SISTEMA DE ARQUIVOS E ARMAZENAMENTO =================
function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeAtomic(filePath, content) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getProfileStorageDir(profileId) {
  const safeId = String(profileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) throw new Error('ID de perfil inválido.');
  const dir = path.join(PROFILES_STORAGE_DIR, safeId);
  ensureDir(dir);
  return dir;
}

function ensureCoreStorage() {
  ensureDir(USER_DATA_DIR);
  ensureDir(PROFILES_STORAGE_DIR);

  if (!fs.existsSync(DB_PATH)) {
    writeAtomic(DB_PATH, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(NETWORK_NODES_PATH)) {
    writeAtomic(NETWORK_NODES_PATH, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(CHAT_STORAGE_PATH)) {
    writeAtomic(CHAT_STORAGE_PATH, JSON.stringify({}, null, 2));
  }
  if (!fs.existsSync(PLANS_CONFIG_PATH)) {
    writeAtomic(PLANS_CONFIG_PATH, JSON.stringify(DEFAULT_PLANS, null, 2));
  }
  if (!fs.existsSync(LICENSE_CACHE_PATH)) {
    writeAtomic(
      LICENSE_CACHE_PATH,
      JSON.stringify(
        {
          activeLicense: null,
          revokedKeys: [],
          blockedUsers: [],
          lastRemoteSyncAt: null,
          offlineGraceDays: 7
        },
        null,
        2
      )
    );
  }
  if (!fs.existsSync(LOCAL_USERS_PATH)) {
    const ephemeralSalt = crypto.randomBytes(16).toString('hex');
    const bootstrapPass = process.env.ANTY_LOCAL_ADMIN_PASS || crypto.randomBytes(12).toString('hex');
    const passwordHash = crypto.scryptSync(bootstrapPass, ephemeralSalt, 64).toString('hex');
    writeAtomic(
      LOCAL_USERS_PATH,
      JSON.stringify(
        [
          {
            id: 1,
            username: 'local_operator',
            salt: ephemeralSalt,
            passwordHash,
            role: 'user',
            plan: 'trial',
            max_profiles: 5,
            max_concurrent: 1,
            blocked: false
          }
        ],
        null,
        2
      )
    );
  }
}

function getScriptsDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'scripts')
    : path.join(__dirname, 'scripts');
}

function getIconsDir() {
  const localIcons = path.join(__dirname, 'icons');
  if (fs.existsSync(localIcons)) return localIcons;
  return path.join(process.resourcesPath || __dirname, 'icons');
}

function ensureScripts() {
  const scriptsDir = getScriptsDir();
  ensureDir(scriptsDir);

  const defaultScripts = {
    'fix-proxy.bat': '@echo off\r\nnetsh winhttp reset proxy\r\necho Proxy do sistema resetado.\r\n',
    'fix-ssl.bat': '@echo off\r\necho Verificando configuracoes SSL...\r\n',
    'repair.bat': '@echo off\r\necho Verificando integridade dos arquivos...\r\n',
    'install-deps.bat': '@echo off\r\necho Execute: npx playwright install chromium\r\n'
  };

  for (const [fileName, content] of Object.entries(defaultScripts)) {
    const targetPath = path.join(scriptsDir, fileName);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, content, 'utf-8');
    }
  }
}

// ================= COMUNICAÇÃO REMOTA & LICENCIAMENTO =================
async function callRemoteApi(payload, token = '') {
  if (typeof fetch !== 'function') {
    throw new Error('Fetch indisponível no ambiente.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const resp = await fetch(REMOTE_LICENSE_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await resp.json().catch(() => null);
    if (!data) {
      throw new Error(`Resposta inválida do serviço remoto (HTTP ${resp.status}).`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function readPlans() {
  ensureCoreStorage();
  const parsed = readJsonSafe(PLANS_CONFIG_PATH, DEFAULT_PLANS);
  return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PLANS;
}

function readLicenseState() {
  ensureCoreStorage();
  return readJsonSafe(LICENSE_CACHE_PATH, {
    activeLicense: null,
    revokedKeys: [],
    blockedUsers: [],
    lastRemoteSyncAt: null,
    offlineGraceDays: 7
  });
}

function writeLicenseState(stateObj) {
  ensureCoreStorage();
  writeAtomic(LICENSE_CACHE_PATH, JSON.stringify(stateObj, null, 2));
}

function computeLicenseFingerprint(lic) {
  const payload = `${lic.key || ''}|${lic.planId || ''}|${lic.expiresAt || ''}|${lic.maxProfiles || 0}|${lic.maxConcurrent || 0}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function verifyOfflineLicense(lic, username) {
  if (!lic || typeof lic !== 'object') {
    return { valid: false, reason: 'Nenhuma licença local encontrada.' };
  }
  const licState = readLicenseState();
  const normalizedKey = String(lic.key || '').trim().toUpperCase();

  if (!normalizedKey) {
    return { valid: false, reason: 'Chave ausente.' };
  }
  if (Array.isArray(licState.revokedKeys) && licState.revokedKeys.includes(normalizedKey)) {
    return { valid: false, reason: 'Licença revogada.' };
  }
  if (username && Array.isArray(licState.blockedUsers) && licState.blockedUsers.includes(String(username).toLowerCase())) {
    return { valid: false, reason: 'Usuário bloqueado.' };
  }
  if (lic.expiresAt) {
    const expMs = Date.parse(lic.expiresAt);
    if (Number.isNaN(expMs) || Date.now() > expMs) {
      return { valid: false, reason: 'Licença expirada.' };
    }
  }
  if (lic.signature) {
    const expectedSig = computeLicenseFingerprint(lic);
    if (lic.signature !== expectedSig) {
      return { valid: false, reason: 'Assinatura de integridade inválida.' };
    }
  }
  if (OFFLINE_TOKEN_VERIFY_KEY && lic.remoteProof) {
    const expectedProof = crypto
      .createHmac('sha256', OFFLINE_TOKEN_VERIFY_KEY)
      .update(`${normalizedKey}:${lic.planId || ''}:${lic.expiresAt || ''}`)
      .digest('hex');
    if (lic.remoteProof !== expectedProof) {
      return { valid: false, reason: 'Prova criptográfica offline inválida.' };
    }
  }

  return {
    valid: true,
    note: 'Validação offline temporária (revogações em tempo real exigem conexão com o serviço remoto).'
  };
}

function normalizeUserObject(u) {
  if (!u) return null;
  const licState = readLicenseState();
  const activeLic = licState.activeLicense;
  const offlineCheck = activeLic ? verifyOfflineLicense(activeLic, u.username) : { valid: false };

  if (offlineCheck.valid && activeLic) {
    const isLifetime = activeLic.planId === 'lifetime' || !activeLic.expiresAt;
    return {
      ...u,
      plan: activeLic.planId || 'lifetime',
      planName: activeLic.planName || (isLifetime ? 'Vitalício' : 'Ativo'),
      max_profiles: isLifetime ? 999999 : Number(activeLic.maxProfiles) || 5,
      max_concurrent: isLifetime ? 999 : Number(activeLic.maxConcurrent) || 1,
      licenseExpiresAt: activeLic.expiresAt || null,
      licenseMode: 'offline_verified'
    };
  }

  return {
    ...u,
    role: u.role === 'admin' ? 'admin' : 'user',
    plan: u.plan || 'trial',
    planName: u.planName || 'Teste',
    max_profiles: Number(u.max_profiles) || 5,
    max_concurrent: Number(u.max_concurrent) || 1,
    licenseMode: 'standard'
  };
}

function requireLoggedInUser() {
  if (!currentAuth || !currentAuth.user) {
    throw new Error('Faça login para utilizar o aplicativo.');
  }
  return normalizeUserObject(currentAuth.user);
}

function saveSession(authData) {
  currentAuth = authData;
  writeAtomic(SESSION_PATH, JSON.stringify(authData, null, 2));
}

function loadSavedSession() {
  const parsed = readJsonSafe(SESSION_PATH, null);
  if (parsed && parsed.token && parsed.user) {
    currentAuth = {
      ...parsed,
      user: normalizeUserObject(parsed.user)
    };
    return currentAuth;
  }
  return null;
}

function clearSavedSession() {
  currentAuth = null;
  if (fs.existsSync(SESSION_PATH)) {
    try { fs.unlinkSync(SESSION_PATH); } catch {}
  }
}

// ================= PERFIS, NAVEGADORES E REDE =================
function readAllProfiles() {
  ensureCoreStorage();
  const parsed = readJsonSafe(DB_PATH, []);
  return Array.isArray(parsed) ? parsed : [];
}

function readProfilesForUser(user) {
  const all = readAllProfiles();
  if (!user) return [];
  return all.filter((p) => !p.ownerUsername || p.ownerUsername === user.username);
}

function writeAllProfiles(profiles) {
  ensureCoreStorage();
  writeAtomic(DB_PATH, JSON.stringify(profiles, null, 2));
}

function detectInstalledBrowsers() {
  const found = [];
  for (const browser of KNOWN_WINDOWS_BROWSERS) {
    const matchedPath = browser.paths.find((p) => p && fs.existsSync(p));
    if (matchedPath) {
      found.push({
        id: browser.id,
        name: browser.name,
        engine: browser.engine,
        executablePath: matchedPath,
        detected: true
      });
    }
  }
  return found;
}

function formatNodeProxyString(node) {
  const proto = (node.protocol || 'http').toLowerCase();
  const auth = node.username
    ? `${encodeURIComponent(node.username)}:${encodeURIComponent(node.password || '')}@`
    : '';
  return `${proto}://${auth}${node.host}:${node.port}`;
}

function parseProxy(proxyStr) {
  if (!proxyStr || !String(proxyStr).trim()) return undefined;
  let input = String(proxyStr).trim();
  const colonParts = input.split(':');
  if (!input.includes('@') && colonParts.length === 4 && /^\d+\.\d+\.\d+\.\d+$/.test(colonParts[0])) {
    const [host, port, user, pass] = colonParts;
    input = `http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  } else if (!/^https?:\/\/|^socks5h?:\/\//i.test(input)) {
    input = `http://${input}`;
  }
  const url = new URL(input);
  if (!url.hostname) throw new Error('Endereço de proxy/VPN inválido.');
  const proxyConfig = {
    server: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}`
  };
  if (url.username) proxyConfig.username = decodeURIComponent(url.username);
  if (url.password) proxyConfig.password = decodeURIComponent(url.password);
  return proxyConfig;
}

function testTcpEndpoint(host, port, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (ok, reason = '') => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      resolve({
        ok,
        latencyMs: ok ? Math.max(1, Date.now() - start) : null,
        error: reason
      });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'Timeout na conexão'));
    socket.once('error', (err) => finish(false, err.message || 'Falha de conexão'));
    socket.connect(Number(port), host);
  });
}

function sanitizeHttpUrl(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return '';
  const withScheme = /^https?:\/\//i.test(candidate)
    ? candidate
    : (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(candidate) ? `https://${candidate}` : '');
  if (!withScheme) return '';
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return '';
}

function resolveDefaultStartUrl(profile) {
  const safeCustom = sanitizeHttpUrl(profile.startUrl);
  if (safeCustom) return safeCustom;
  const hasFbCookie =
    Array.isArray(profile.cookies) &&
    profile.cookies.some((c) => String(c.domain || c.url || '').toLowerCase().includes('facebook.com'));
  return hasFbCookie ? 'https://www.facebook.com' : 'https://whoer.net';
}

function resolveScriptPath(scriptName) {
  const allowed = {
    'fix-proxy': 'fix-proxy.bat',
    'fix-ssl': 'fix-ssl.bat',
    'repair': 'repair.bat',
    'install-deps': 'install-deps.bat'
  };
  const fileName = allowed[scriptName];
  if (!fileName || path.basename(fileName) !== fileName) {
    throw new Error('Script não permitido.');
  }
  return path.join(getScriptsDir(), fileName);
}

function executeBatchScript(scriptName) {
  return new Promise((resolve, reject) => {
    ensureScripts();
    let scriptPath;
    try {
      scriptPath = resolveScriptPath(scriptName);
    } catch (err) {
      return reject(err);
    }
    if (!fs.existsSync(scriptPath)) {
      return reject(new Error(`Arquivo de script não encontrado: ${scriptPath}`));
    }
    const child = spawn('cmd.exe', ['/c', scriptPath], { windowsHide: false });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
  });
}

async function persistContextCookies(profileId, context) {
  try {
    if (!context || typeof context.cookies !== 'function') return;
    const latestCookies = await context.cookies();
    if (!Array.isArray(latestCookies)) return;
    const latestProfiles = readAllProfiles();
    const idx = latestProfiles.findIndex((p) => p.id === profileId);
    if (idx !== -1) {
      latestProfiles[idx].cookies = latestCookies;
      latestProfiles[idx].lastUsedAt = new Date().toISOString();
      writeAllProfiles(latestProfiles);
    }
  } catch {}
}

// ================= JANELA PRINCIPAL DO CÉREBRO =================
function createWindow() {
  const winOptions = {
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 620,
    frame: false,
    backgroundColor: '#040508',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };
  if (fs.existsSync(ICON_PATH)) winOptions.icon = ICON_PATH;
  mainWindow = new BrowserWindow(winOptions);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  ensureCoreStorage();
  ensureScripts();
  loadSavedSession();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  for (const [id, session] of activeSessions.entries()) {
    if (session && session.context) {
      await persistContextCookies(id, session.context);
      try { await session.context.close(); } catch {}
    } else if (session && session.childProcess && !session.childProcess.killed) {
      try { session.childProcess.kill(); } catch {}
    }
  }
  activeSessions.clear();
  if (process.platform !== 'darwin') app.quit();
});

// ================= CANAIS IPC NÚCLEO =================
ipcMain.handle('window-control', (_event, action) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') mainWindow.close();
});

ipcMain.handle('system-get-meta', () => {
  const u = currentAuth?.user ? normalizeUserObject(currentAuth.user) : null;
  return {
    appName: 'Anty Proxy — Evolution',
    version: APP_VERSION,
    developerInstagram: DEVELOPER_INSTAGRAM,
    discordInvite: DISCORD_INVITE_URL,
    remoteApiUrl: REMOTE_LICENSE_API_URL,
    ollamaUrl: OLLAMA_DEFAULT_URL,
    plans: readPlans(),
    user: u
  };
});

ipcMain.handle('open-external-url', async (_event, rawUrl) => {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) throw new Error('URL externa inválida.');
  await shell.openExternal(safe);
  return { ok: true, url: safe };
});

ipcMain.handle('detect-browsers', () => {
  requireLoggedInUser();
  return detectInstalledBrowsers();
});

ipcMain.handle('ollama-health', async () => {
  requireLoggedInUser();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(`${OLLAMA_DEFAULT_URL}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) {
      return { online: false, baseUrl: OLLAMA_DEFAULT_URL, models: [], error: `HTTP ${resp.status}` };
    }
    const data = await resp.json().catch(() => ({}));
    const models = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    return { online: true, baseUrl: OLLAMA_DEFAULT_URL, models };
  } catch (err) {
    return { online: false, baseUrl: OLLAMA_DEFAULT_URL, models: [], error: err.message || 'Ollama offline' };
  }
});

ipcMain.handle('ollama-chat', async (_event, { model, messages }) => {
  requireLoggedInUser();
  if (!model || !Array.isArray(messages) || messages.length === 0) {
    throw new Error('Modelo e mensagens são obrigatórios para consultar o Ollama.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch(`${OLLAMA_DEFAULT_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false }),
      signal: controller.signal
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.message?.content) {
      throw new Error(data?.error || `Falha na resposta do Ollama (HTTP ${resp.status}).`);
    }
    return { ok: true, content: data.message.content, model };
  } finally {
    clearTimeout(timer);
  }
});

ipcMain.handle('run-script', (_event, scriptName) => {
  requireLoggedInUser();
  return executeBatchScript(scriptName);
});

ipcMain.handle('run-repair', () => {
  requireLoggedInUser();
  return executeBatchScript('repair');
});

ipcMain.handle('run-installer', () => {
  requireLoggedInUser();
  return executeBatchScript('install-deps');
});

// Exporta utilitários centrais para os módulos ("órgãos") que serão adicionados nas próximas etapas
module.exports = {
  APP_VERSION,
  DEVELOPER_INSTAGRAM,
  DISCORD_INVITE_URL,
  OLLAMA_DEFAULT_URL,
  REMOTE_LICENSE_API_URL,
  USER_DATA_DIR,
  PROFILES_STORAGE_DIR,
  ensureDir,
  writeAtomic,
  readJsonSafe,
  getProfileStorageDir,
  ensureCoreStorage,
  callRemoteApi,
  readPlans,
  readLicenseState,
  writeLicenseState,
  verifyOfflineLicense,
  normalizeUserObject,
  requireLoggedInUser,
  saveSession,
  loadSavedSession,
  clearSavedSession,
  readAllProfiles,
  readProfilesForUser,
  writeAllProfiles,
  detectInstalledBrowsers,
  formatNodeProxyString,
  parseProxy,
  testTcpEndpoint,
  sanitizeHttpUrl,
  resolveDefaultStartUrl,
  persistContextCookies,
  activeSessions,
  cachedFreeNodes,
  getMainWindow: () => mainWindow
};