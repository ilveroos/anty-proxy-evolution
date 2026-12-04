const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');

const DEFAULT_REMOTE_API_URL = 'http://127.0.0.1:8787';
const REMOTE_API_URL = (
  process.env.ANTY_REMOTE_API_URL ||
  process.env.ANTIDETECT_API_URL ||
  DEFAULT_REMOTE_API_URL
).replace(/\/+$/, '');

const DISCORD_INVITE_URL = 'https://discord.gg/HNFUax37a';
const DEVELOPER_INSTAGRAM_URL = 'https://www.instagram.com/harryilveroo/';

const storage = require('./core/storage');
const security = require('./core/security');
const appState = require('./core/state');

const registerAuthAdminService = require('./services/auth-admin.service');
const registerBrowsersService = require('./services/browsers.service');
const registerProfilesService = require('./services/profiles.service');
const registerNetworkService = require('./services/network.service');
const registerToolsService = require('./services/tools.service');
const registerOllamaService = require('./services/ollama.service');
const registerTranslateService = require('./services/translate.service');
const registerChatService = require('./services/chat.service');

let isQuitting = false;

function resolveAssetPath(relativePath) {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, relativePath),
        path.join(app.getAppPath(), relativePath),
        path.join(__dirname, '..', relativePath)
      ]
    : [
        path.join(__dirname, '..', relativePath),
        path.join(process.cwd(), relativePath)
      ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function getAppIconPath() {
  const icoPath = resolveAssetPath('icon.ico');
  return fs.existsSync(icoPath) ? icoPath : undefined;
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: '#050507',
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false
    }
  });

  appState.setMainWindow(win);
  win.loadFile(path.join(__dirname, '../renderer/index.html'));

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });

  win.on('close', (event) => {
    if (!isQuitting && appState.getRunningIds().length > 0) {
      event.preventDefault();
      isQuitting = true;
      appState.closeAllActiveSessions(storage).finally(() => {
        app.quit();
      });
    }
  });

  return win;
}

function registerSystemHandlers(toolsService) {
  ipcMain.handle('window-control', (_event, action) => {
    const win = appState.getMainWindow();
    if (!win || win.isDestroyed()) return { ok: false };
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') {
      win.close();
    }
    return { ok: true };
  });

  ipcMain.handle('system-get-meta', () => ({
    version: app.getVersion(),
    remoteApiUrl: REMOTE_API_URL,
    discordInvite: DISCORD_INVITE_URL,
    developerInstagram: DEVELOPER_INSTAGRAM_URL,
    platform: process.platform
  }));

  ipcMain.handle('open-external-url', async (_event, rawUrl) => {
    const safeUrl = security.sanitizeHttpUrl(rawUrl);
    if (!safeUrl) throw new Error('URL externa inválida.');
    await shell.openExternal(safeUrl);
    return { ok: true, url: safeUrl };
  });

  // Execução automática obrigatória de ferramentas locais / dependências quando necessário
  if (toolsService && typeof toolsService.runMandatoryAutoSetup === 'function') {
    setTimeout(() => {
      toolsService.runMandatoryAutoSetup({ reason: 'startup' }).catch(() => {});
    }, 1200);
  }
}

app.disableHardwareAcceleration()

app.whenReady().then(() => {
  storage.ensureCoreStorage(resolveAssetPath);

  registerAuthAdminService({
    ipcMain,
    storage,
    security,
    appState,
    remoteApiUrl: REMOTE_API_URL,
    discordInviteUrl: DISCORD_INVITE_URL
  });

  registerBrowsersService({
    ipcMain,
    dialog,
    storage,
    security,
    appState
  });

  registerProfilesService({
    ipcMain,
    storage,
    security,
    appState
  });

  registerNetworkService({
    ipcMain,
    storage,
    security,
    appState,
    resolveAssetPath
  });

  const toolsService = registerToolsService({
    ipcMain,
    storage,
    security,
    appState,
    resolveAssetPath
  });

  registerOllamaService({
    ipcMain,
    security
  });

  registerTranslateService({
    ipcMain,
    security
  });

  registerChatService({
    ipcMain,
    storage,
    security,
    appState
  });

  registerSystemHandlers(toolsService);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', async (event) => {
  if (isQuitting) return;
  if (appState.getRunningIds().length > 0) {
    event.preventDefault();
    isQuitting = true;
    await appState.closeAllActiveSessions(storage);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});