const path = require('path');
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');

app.disableHardwareAcceleration();
process.env.ELECTRON_DISABLE_CRASH_REPORTER = '1';

const DEFAULT_REMOTE_API_URL = 'https://anty-remote-api.harrisonkauandasilva.workers.dev';
const DEFAULT_DISCORD_INVITE_URL = 'https://discord.gg/HNFUax37a';

const REMOTE_API_URL = String(process.env.ANTY_REMOTE_API_URL || DEFAULT_REMOTE_API_URL).trim();
const DISCORD_INVITE_URL = String(process.env.ANTY_DISCORD_INVITE_URL || DEFAULT_DISCORD_INVITE_URL).trim();

const security = require('./src/core/security');
const storage = require('./src/core/storage');
const appState = require('./src/core/state');

const registerAuthAdminService = require('./src/services/auth-admin.service');
const registerBrowsersService = require('./src/services/browsers.service');
const registerProfilesService = require('./src/services/profiles.service');
const registerNetworkService = require('./src/services/network.service');
const registerOllamaService = require('./src/services/ollama.service');
const registerTranslateService = require('./src/services/translate.service');
const registerToolsService = require('./src/services/tools.service');
const registerChatSupportService = require('./src/services/chat-support.service');

let mainWindow = null;

function resolveAssetPath(relFolder) {
  const cleanFolder = String(relFolder || '').replace(/^[/\\]+/, '');
  if (app.isPackaged) {
    return path.join(process.resourcesPath, cleanFolder);
  }
  return path.join(__dirname, cleanFolder);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    backgroundColor: '#050507',
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  appState.setMainWindow(mainWindow);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    appState.setMainWindow(null);
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const safeUrl = security.sanitizeHttpUrl(url);
    if (safeUrl) {
      shell.openExternal(safeUrl).catch(() => {});
    }
    return { action: 'deny' };
  });
}

function registerSystemHandlers() {
  ipcMain.handle('window-control', (_event, action) => {
    const win = appState.getMainWindow();
    if (!win) return { ok: false };

    if (action === 'minimize') {
      win.minimize();
    } else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') {
      win.close();
    }

    return { ok: true };
  });

  ipcMain.handle('get-system-meta', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    remoteApiUrl: REMOTE_API_URL,
    discordInviteUrl: DISCORD_INVITE_URL
  }));

  ipcMain.handle('open-external-url', async (_event, rawUrl) => {
    const safeUrl = security.sanitizeHttpUrl(rawUrl);
    if (!safeUrl) {
      return { ok: false, error: 'URL externa inválida ou não permitida.' };
    }
    await shell.openExternal(safeUrl);
    return { ok: true };
  });
}

function safeRegister(name, fn) {
  try {
    if (typeof fn !== 'function') {
      throw new TypeError(`Registrador inválido para ${name}`);
    }
    return fn();
  } catch (err) {
    console.error(`[Service Init Error] ${name}:`, err?.message || err);
    return null;
  }
}

function registerAllServices() {
  safeRegister('SystemHandlers', registerSystemHandlers);

  safeRegister('AuthAdminService', () =>
    registerAuthAdminService({
      ipcMain,
      storage,
      security,
      appState,
      remoteApiUrl: REMOTE_API_URL,
      discordInviteUrl: DISCORD_INVITE_URL
    })
  );

  safeRegister('BrowsersService', () =>
    registerBrowsersService({
      ipcMain,
      dialog,
      appState
    })
  );

  safeRegister('ProfilesService', () =>
    registerProfilesService({
      ipcMain,
      storage,
      security,
      appState
    })
  );

  safeRegister('NetworkService', () =>
    registerNetworkService({
      ipcMain,
      storage,
      security,
      appState
    })
  );

  safeRegister('OllamaService', () =>
    registerOllamaService({
      ipcMain,
      security
    })
  );

  safeRegister('TranslateService', () =>
    registerTranslateService({
      ipcMain,
      security
    })
  );

  const toolsMod = safeRegister('ToolsService', () =>
    registerToolsService({
      ipcMain,
      storage,
      security,
      appState,
      resolveAssetPath
    })
  );

  safeRegister('ChatSupportService', () =>
    registerChatSupportService({
      ipcMain,
      storage,
      security,
      remoteApiUrl: REMOTE_API_URL
    })
  );

  return toolsMod;
}

app.whenReady().then(async () => {
  storage.ensureCoreStorage(resolveAssetPath);

  const savedSession = storage.loadSavedSession();
  if (savedSession?.user) {
    appState.setNormalizedUser(savedSession.user);
  }

  const toolsMod = registerAllServices();
  createMainWindow();

  if (toolsMod && typeof toolsMod.runMandatoryAutoSetup === 'function') {
    toolsMod.runMandatoryAutoSetup({ reason: 'startup' }).catch(() => {});
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  try {
    await appState.closeAllActiveSessions(storage);
  } catch {}

  if (process.platform !== 'darwin') {
    app.quit();
  }
});