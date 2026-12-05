const path = require('path');

const DEFAULT_REMOTE_API_URL = 'https://anty-remote-api.harrisonkauandasilva.workers.dev';
const REMOTE_TIMEOUT_MS = 7500;

function registerChatSupportService({ ipcMain, storage, security, remoteApiUrl }) {
  const apiUrl = String(remoteApiUrl || process.env.ANTY_REMOTE_API_URL || DEFAULT_REMOTE_API_URL)
    .trim()
    .replace(/\/+$/, '');

  function localPathFor(owner) {
    const safeOwner = security.sanitizeSafeId(String(owner || 'guest').toLowerCase()) || 'guest';
    return path.join(storage.DATA_DIR || storage.USER_DATA_DIR, `chat_${safeOwner}.json`);
  }

  async function remoteFetch(routePath, method = 'GET', body = null, token = '') {
    if (!apiUrl) return { ok: false, offline: true };

    const url = `${apiUrl}${routePath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const init = {
        method,
        headers,
        signal: controller.signal
      };

      if (body && method !== 'GET' && method !== 'HEAD') {
        init.body = JSON.stringify(body);
      }

      const resp = await fetch(url, init);
      const data = await resp.json().catch(() => null);
      if (!data) {
        return { ok: false, offline: true, error: `HTTP ${resp.status}` };
      }
      if (!resp.ok && data.ok === undefined) {
        return { ok: false, offline: false, error: data.error || `HTTP ${resp.status}` };
      }
      return data;
    } catch (err) {
      return { ok: false, offline: true, error: err?.message || 'Falha de rede' };
    } finally {
      clearTimeout(timer);
    }
  }

  ipcMain.handle('chat-get-messages', async (_event, payload = {}) => {
    const session = storage.getCurrentSession();
    const currentUser = session?.user;
    if (!session || !currentUser) {
      return { ok: false, messages: [] };
    }

    const requestedOwner = security.sanitizeText(payload?.username || currentUser.username, 32).toLowerCase();
    const isAdmin = security.isAuthenticatedAdminUser(currentUser);
    const owner = isAdmin ? (requestedOwner || currentUser.username) : currentUser.username;

    if (session.token && !String(session.token).startsWith('local_')) {
      const remote = await remoteFetch(
        `/api/chat/messages?owner=${encodeURIComponent(owner)}`,
        'GET',
        null,
        session.token
      );
      if (remote?.ok && Array.isArray(remote.messages)) {
        storage.writeAtomic(localPathFor(owner), JSON.stringify(remote.messages, null, 2));
        return { ok: true, threadOwner: owner, messages: remote.messages };
      }
    }

    const localMsgs = storage.readJsonSafe(localPathFor(owner), []);
    return {
      ok: true,
      threadOwner: owner,
      messages: Array.isArray(localMsgs) ? localMsgs : []
    };
  });

  ipcMain.handle('chat-send-message', async (_event, payload = {}) => {
    const session = storage.getCurrentSession();
    const currentUser = session?.user;
    if (!session || !currentUser) {
      throw new Error('Faça login para enviar mensagens de suporte.');
    }

    const text = security.sanitizeText(payload?.text, 1000);
    if (!text) {
      throw new Error('Digite uma mensagem antes de enviar.');
    }

    const isAdmin = security.isAuthenticatedAdminUser(currentUser);
    const targetUsername = isAdmin
      ? security.sanitizeText(payload?.targetUsername || currentUser.username, 32).toLowerCase()
      : currentUser.username;

    if (session.token && !String(session.token).startsWith('local_')) {
      const remote = await remoteFetch(
        '/api/chat/send',
        'POST',
        { text, targetUsername },
        session.token
      );
      if (remote?.ok) {
        if (Array.isArray(remote.messages)) {
          storage.writeAtomic(localPathFor(targetUsername), JSON.stringify(remote.messages, null, 2));
        }
        return remote;
      }
      if (!remote.offline) {
        throw new Error(remote.error || 'Falha ao enviar mensagem.');
      }
    }

    const filePath = localPathFor(targetUsername);
    const msgs = storage.readJsonSafe(filePath, []);
    const newMsg = {
      id: `local_${Date.now()}`,
      sender: isAdmin ? 'dev' : 'user',
      senderName: isAdmin ? 'Suporte • Anty Proxy' : currentUser.username,
      text,
      timestamp: new Date().toISOString()
    };

    const next = [...(Array.isArray(msgs) ? msgs : []), newMsg];
    storage.writeAtomic(filePath, JSON.stringify(next, null, 2));
    return { ok: true, threadOwner: targetUsername, message: newMsg, messages: next };
  });
}

module.exports = registerChatSupportService;