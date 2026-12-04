const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('antyAPI', {
  // Janela e sistema
  windowControl: (action) => ipcRenderer.invoke('window-control', action),
  getSystemMeta: () => ipcRenderer.invoke('system-get-meta'),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),

  // Autenticação e licenças
  getSession: () => ipcRenderer.invoke('auth-get-session'),
  login: (payload) => ipcRenderer.invoke('auth-login', payload),
  register: (payload) => ipcRenderer.invoke('auth-register', payload),
  logout: () => ipcRenderer.invoke('auth-logout'),
  getPlans: () => ipcRenderer.invoke('license-get-plans'),
  redeemKey: (payload) => ipcRenderer.invoke('license-redeem-key', payload),
  syncLicenseStatus: () => ipcRenderer.invoke('license-sync-status'),

  // Administração (restrito a harry / 2305 no main process)
  adminGetDashboard: () => ipcRenderer.invoke('admin-get-dashboard'),
  adminSavePlans: (plans) => ipcRenderer.invoke('admin-save-plans', plans),
  adminGenerateKey: (payload) => ipcRenderer.invoke('admin-generate-key', payload),
  adminRevokeKey: (payload) => ipcRenderer.invoke('admin-revoke-key', payload),
  adminToggleBlockUser: (payload) => ipcRenderer.invoke('admin-toggle-block-user', payload),
  adminExportRecords: (format) => ipcRenderer.invoke('admin-export-records', format),

  // Navegadores e perfis
  detectBrowsers: () => ipcRenderer.invoke('detect-browsers'),
  pickBrowserExecutable: () => ipcRenderer.invoke('dialog-pick-browser'),
  getProfiles: () => ipcRenderer.invoke('get-profiles'),
  createProfile: (data) => ipcRenderer.invoke('create-profile', data),
  updateProfile: (data) => ipcRenderer.invoke('update-profile', data),
  cloneProfile: (id) => ipcRenderer.invoke('clone-profile', id),
  exportProfileCookies: (id) => ipcRenderer.invoke('export-profile-cookies', id),
  deleteProfile: (id) => ipcRenderer.invoke('delete-profile', id),
  launchProfile: (id) => ipcRenderer.invoke('launch-profile', id),
  closeProfile: (id) => ipcRenderer.invoke('close-profile', id),
  closeAllProfiles: () => ipcRenderer.invoke('close-all-profiles'),
  onProfileClosed: (callback) => {
    const handler = (_event, profileId) => callback(profileId);
    ipcRenderer.on('profile-closed', handler);
    return () => ipcRenderer.removeListener('profile-closed', handler);
  },

  // Rede / VPN / Proxy
  getNetworkNodes: () => ipcRenderer.invoke('network-get-nodes'),
  saveExternalNode: (data) => ipcRenderer.invoke('network-save-external', data),
  deleteExternalNode: (id) => ipcRenderer.invoke('network-delete-external', id),
  testNodeLatency: (proxyStr) => ipcRenderer.invoke('network-test-latency', proxyStr),
  refreshFreePool: () => ipcRenderer.invoke('network-refresh-free'),

  // Ferramentas e auto-setup
  runScript: (scriptName) => ipcRenderer.invoke('run-script', scriptName),
  runAutoSetup: (options) => ipcRenderer.invoke('tools-auto-setup', options),
  getToolsStatus: () => ipcRenderer.invoke('tools-get-status'),

  // Ollama, Tradução e Chat
  ollamaHealth: () => ipcRenderer.invoke('ollama-health'),
  ollamaChat: (payload) => ipcRenderer.invoke('ollama-chat', payload),
  translateText: (payload) => ipcRenderer.invoke('translate-text', payload),
  chatListThreads: () => ipcRenderer.invoke('chat-list-threads'),
  chatGetMessages: (targetUsername) => ipcRenderer.invoke('chat-get-messages', targetUsername),
  chatSendMessage: (payload) => ipcRenderer.invoke('chat-send-message', payload)
});