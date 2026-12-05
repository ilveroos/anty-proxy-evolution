const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_EVENTS = new Set(['profile-closed']);

contextBridge.exposeInMainWorld('antyAPI', {
  // Janela & Sistema
  windowControl: (action) => ipcRenderer.invoke('window-control', action),
  getSystemMeta: () => ipcRenderer.invoke('get-system-meta'),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),

  // Autenticação & Sessão
  getSession: () => ipcRenderer.invoke('auth-get-session'),
  login: (payload) => ipcRenderer.invoke('auth-login', payload),
  register: (payload) => ipcRenderer.invoke('auth-register', payload),
  logout: () => ipcRenderer.invoke('auth-logout'),

  // Perfis & Navegadores
  detectBrowsers: () => ipcRenderer.invoke('detect-browsers'),
  pickBrowserExecutable: () => ipcRenderer.invoke('pick-browser-executable'),
  getProfiles: () => ipcRenderer.invoke('profiles-get-all'),
  createProfile: (payload) => ipcRenderer.invoke('profiles-create', payload),
  updateProfile: (payload) => ipcRenderer.invoke('profiles-update', payload),
  cloneProfile: (id) => ipcRenderer.invoke('profiles-clone', id),
  deleteProfile: (id) => ipcRenderer.invoke('profiles-delete', id),
  launchProfile: (id) => ipcRenderer.invoke('profiles-launch', id),
  closeProfile: (id) => ipcRenderer.invoke('profiles-close', id),
  closeAllProfiles: () => ipcRenderer.invoke('profiles-close-all'),
  onProfileClosed: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const channel = 'profile-closed';
    if (!ALLOWED_EVENTS.has(channel)) return () => {};

    const listener = (_event, profileId) => callback(profileId);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // Rede (VPN & Proxy)
  getNetworkNodes: () => ipcRenderer.invoke('network-get-nodes'),
  saveExternalNode: (payload) => ipcRenderer.invoke('network-save-external', payload),
  deleteExternalNode: (id) => ipcRenderer.invoke('network-delete-external', id),
  refreshFreePool: () => ipcRenderer.invoke('network-refresh-free'),
  testNodeLatency: (proxyStr) => ipcRenderer.invoke('network-test-latency', proxyStr),

  // Planos, Licença & Administração
  getPlans: () => ipcRenderer.invoke('license-get-plans'),
  redeemKey: (payload) => ipcRenderer.invoke('license-redeem-key', payload),
  syncLicenseStatus: () => ipcRenderer.invoke('license-sync-status'),
  adminGetDashboard: () => ipcRenderer.invoke('admin-get-dashboard'),
  adminGenerateKey: (payload) => ipcRenderer.invoke('admin-generate-key', payload),
  adminRevokeKey: (payload) => ipcRenderer.invoke('admin-revoke-key', payload),
  adminToggleBlockUser: (payload) => ipcRenderer.invoke('admin-toggle-block-user', payload),
  adminExportRecords: (format) => ipcRenderer.invoke('admin-export-records', format),

  // Ollama Local & Tradutor
  ollamaHealth: () => ipcRenderer.invoke('ollama-health'),
  ollamaChat: (payload) => ipcRenderer.invoke('ollama-chat', payload),
  translateText: (payload) => ipcRenderer.invoke('translate-text', payload),

  // Suporte / Chat Remoto
  chatGetMessages: (username) => ipcRenderer.invoke('chat-get-messages', { username }),
  chatSendMessage: (payload) => ipcRenderer.invoke('chat-send-message', payload),

  // Ferramentas & Auto-Setup
  runAutoSetup: (payload) => ipcRenderer.invoke('tools-run-auto-setup', payload),
  runScript: (name) => ipcRenderer.invoke('tools-run-script', name)
});