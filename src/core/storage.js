const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, safeStorage } = require('electron');

const USER_DATA_DIR = app.getPath('userData');
const DB_PATH = path.join(USER_DATA_DIR, 'profiles_db.json');
const SESSION_PATH = path.join(USER_DATA_DIR, 'auth_session.json');
const LICENSE_CACHE_PATH = path.join(USER_DATA_DIR, 'license_state.json');
const PLANS_CONFIG_PATH = path.join(USER_DATA_DIR, 'plans_config.json');
const LOCAL_USERS_PATH = path.join(USER_DATA_DIR, 'local_users.json');
const NETWORK_NODES_PATH = path.join(USER_DATA_DIR, 'network_nodes.json');
const CHAT_STORAGE_PATH = path.join(USER_DATA_DIR, 'support_chat.json');
const TOOLS_STATE_PATH = path.join(USER_DATA_DIR, 'tools_state.json');
const PROFILES_STORAGE_DIR = path.join(USER_DATA_DIR, 'browser_profiles');

const DEFAULT_PLANS = [
  { id: 'trial', name: 'Teste', priceBrl: 0, durationDays: 3, maxProfiles: 5, maxConcurrent: 1, active: true },
  { id: 'monthly', name: 'Mensal', priceBrl: 49.9, durationDays: 30, maxProfiles: 50, maxConcurrent: 5, active: true },
  { id: 'quarterly', name: 'Trimestral', priceBrl: 119.9, durationDays: 90, maxProfiles: 150, maxConcurrent: 10, active: true },
  { id: 'semiannual', name: 'Semestral', priceBrl: 199.9, durationDays: 180, maxProfiles: 500, maxConcurrent: 20, active: true },
  { id: 'annual', name: 'Anual', priceBrl: 299.9, durationDays: 365, maxProfiles: 1000, maxConcurrent: 50, active: true },
  { id: 'lifetime', name: 'Vitalício', priceBrl: 2000, durationDays: null, maxProfiles: 999999, maxConcurrent: 999, active: true }
];

const DEFAULT_BAT_SCRIPTS = {
  'fix-proxy.bat': '@echo off\r\nnetsh winhttp reset proxy\r\necho Proxy do sistema resetado.\r\n',
  'fix-ssl.bat': '@echo off\r\ncertutil -pulse >nul 2>&1\r\necho Certificados verificados.\r\n',
  'flush-dns.bat': '@echo off\r\nipconfig /flushdns\r\n',
  'repair.bat': '@echo off\r\nipconfig /flushdns >nul 2>&1\r\necho Reparacao concluida.\r\n',
  'install-deps.bat': '@echo off\r\nnpx --yes playwright-core install chromium\r\n'
};

let currentSession = null;

function ensureDir(dirPath) {
  if (!dirPath) return;
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeAtomic(filePath, content) {
  ensureDir(path.dirname(filePath));
  const tempFile = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(tempFile, String(content ?? ''), 'utf-8');
  fs.renameSync(tempFile, filePath);
}

function readJsonSafe(filePath, fallback) {
  if (!filePath || !fs.existsSync(filePath)) {
    return typeof fallback === 'function' ? fallback() : fallback;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return typeof fallback === 'function' ? fallback() : fallback;
  }
}

function getProfileStorageDir(profileId) {
  const safeId = String(profileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('ID de perfil inválido para diretório de armazenamento.');
  }
  const targetDir = path.join(PROFILES_STORAGE_DIR, safeId);
  ensureDir(targetDir);
  return targetDir;
}

function getScriptsDir(resolveAssetPath) {
  if (typeof resolveAssetPath === 'function') {
    return resolveAssetPath('scripts');
  }
  return path.join(__dirname, '..', '..', 'scripts');
}

function ensureScripts(resolveAssetPath) {
  const scriptsDir = getScriptsDir(resolveAssetPath);
  ensureDir(scriptsDir);

  for (const [fileName, content] of Object.entries(DEFAULT_BAT_SCRIPTS)) {
    const targetPath = path.join(scriptsDir, fileName);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, content, 'utf-8');
    }
  }
}

function buildInitialLicenseState() {
  return {
    activeLicense: null,
    revokedKeys: [],
    blockedUsers: [],
    activationHistory: [],
    generatedKeys: [],
    lastRemoteSyncAt: null,
    offlineGraceDays: 7
  };
}

function ensureCoreStorage(resolveAssetPath) {
  ensureDir(USER_DATA_DIR);
  ensureDir(PROFILES_STORAGE_DIR);
  ensureScripts(resolveAssetPath);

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
  if (!fs.existsSync(TOOLS_STATE_PATH)) {
    writeAtomic(
      TOOLS_STATE_PATH,
      JSON.stringify({ lastAutoSetupAt: null, lastAutoSetupReason: null, lastReport: null }, null, 2)
    );
  }
  if (!fs.existsSync(LICENSE_CACHE_PATH)) {
    writeAtomic(LICENSE_CACHE_PATH, JSON.stringify(buildInitialLicenseState(), null, 2));
  }
  if (!fs.existsSync(LOCAL_USERS_PATH)) {
    const salt = crypto.randomBytes(16).toString('hex');
    const randomInitialSecret = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(randomInitialSecret, salt, 64).toString('hex');
    writeAtomic(
      LOCAL_USERS_PATH,
      JSON.stringify(
        [
          {
            id: 1,
            username: 'local_operator',
            salt,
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

function saveSession(sessionData) {
  currentSession = sessionData
    ? {
        token: String(sessionData.token || ''),
        user: sessionData.user ? { ...sessionData.user } : null
      }
    : null;

  try {
    if (!safeStorage.isEncryptionAvailable()) {
      if (fs.existsSync(SESSION_PATH)) fs.unlinkSync(SESSION_PATH);
      return;
    }

    const encryptedToken = safeStorage.encryptString(String(sessionData?.token || '')).toString('base64');
    writeAtomic(
      SESSION_PATH,
      JSON.stringify(
        {
          version: 1,
          user: sessionData?.user || null,
          tokenEncrypted: encryptedToken
        },
        null,
        2
      )
    );
  } catch {
    try {
      if (fs.existsSync(SESSION_PATH)) fs.unlinkSync(SESSION_PATH);
    } catch {}
  }
}

function loadSavedSession() {
  const parsed = readJsonSafe(SESSION_PATH, null);
  try {
    if (
      parsed?.version === 1 &&
      parsed?.tokenEncrypted &&
      parsed?.user &&
      safeStorage.isEncryptionAvailable()
    ) {
      const token = safeStorage.decryptString(Buffer.from(parsed.tokenEncrypted, 'base64'));
      if (token) {
        currentSession = { token, user: parsed.user };
        return { token, user: { ...parsed.user } };
      }
    }
  } catch {}

  try {
    if (fs.existsSync(SESSION_PATH)) fs.unlinkSync(SESSION_PATH);
  } catch {}

  currentSession = null;
  return null;
}

function clearSavedSession() {
  currentSession = null;
  if (fs.existsSync(SESSION_PATH)) {
    try {
      fs.unlinkSync(SESSION_PATH);
    } catch {}
  }
}

function getCurrentSession() {
  if (!currentSession) return null;
  return {
    token: String(currentSession.token || ''),
    user: currentSession.user ? { ...currentSession.user } : null
  };
}

module.exports = {
  USER_DATA_DIR,
  DB_PATH,
  SESSION_PATH,
  LICENSE_CACHE_PATH,
  PLANS_CONFIG_PATH,
  LOCAL_USERS_PATH,
  NETWORK_NODES_PATH,
  CHAT_STORAGE_PATH,
  TOOLS_STATE_PATH,
  PROFILES_STORAGE_DIR,
  DEFAULT_PLANS,
  ensureDir,
  writeAtomic,
  readJsonSafe,
  getProfileStorageDir,
  getScriptsDir,
  ensureCoreStorage,
  saveSession,
  loadSavedSession,
  clearSavedSession,
  getCurrentSession
};