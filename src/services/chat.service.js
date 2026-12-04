/* ==========================================================================
   ANTY PROXY — EVOLUTION | SUPPORT CHAT SERVICE (src/services/chat.service.js)
   ========================================================================== */

const { generateLocalBotReply } = require('./local-bot.service');

function registerChatService({ ipcMain, storage, security, appState, remoteApiUrl }) {
  function getLocalDb() {
    return storage.readJsonSafe(storage.CHAT_STORAGE_PATH, {});
  }

  function saveLocalDb(db) {
    storage.writeAtomic(storage.CHAT_STORAGE_PATH, JSON.stringify(db, null, 2));
  }

  function ensureLocalThread(db, username) {
    const owner = security.sanitizeText(username, 60).toLowerCase() || 'usuario';
    if (!Array.isArray(db[owner])) {
      db[owner] = [
        {
          id: `welcome_${owner}`,
          sender: 'dev',
          senderName: 'Suporte • Anty Proxy',
          text: `Olá ${owner}! Precisa de ajuda com perfis, navegadores ou ativação da sua KEY? Envie sua mensagem aqui.`,
          timestamp: new Date().toISOString(),
          read: true
        }
      ];
      saveLocalDb(db);
    }
    return db[owner];
  }

  async function callCloudflare(method, routePath, bodyObj = null, queryObj = null) {
    if (!remoteApiUrl) return null;
    const base = String(remoteApiUrl).trim().replace(/\/+$/, '');
    if (base.endsWith('.php')) return null;

    const urlObj = new URL(`${base}${routePath}`);
    if (queryObj && typeof queryObj === 'object') {
      for (const [k, v] of Object.entries(queryObj)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          urlObj.searchParams.set(k, String(v));
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const opts = {
        method,
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal
      };
      if (method !== 'GET' && bodyObj) {
        opts.body = JSON.stringify(bodyObj);
      }
      const resp = await fetch(urlObj.toString(), opts);
      if (resp.status === 404) return null;
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.ok) return null;
      return json;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function getSessionUser() {
    return appState.getNormalizedUser() || storage.getCurrentSession()?.user || null;
  }

  ipcMain.handle('chat-list-threads', async () => {
    const user = getSessionUser();
    if (!user) return [];

    const isAdmin = security.isAuthenticatedAdminUser(user);
    const cfRes = await callCloudflare('GET', '/api/chat/threads', null, { username: user.username });
    if (cfRes && Array.isArray(cfRes.threads)) {
      return cfRes.threads;
    }

    const db = getLocalDb();
    if (!isAdmin) {
      const msgs = ensureLocalThread(db, user.username);
      const last = msgs[msgs.length - 1] || null;
      return [{
        username: user.username.toLowerCase(),
        lastMessage: last?.text || '',
        lastTime: last?.timestamp || '',
        unreadCount: 0
      }];
    }

    const owners = Object.keys(db);
    if (!owners.length) ensureLocalThread(db, user.username);
    return Object.keys(db).map((uname) => {
      const msgs = db[uname] || [];
      const last = msgs[msgs.length - 1] || null;
      return {
        username: uname,
        lastMessage: last?.text || '',
        lastTime: last?.timestamp || '',
        unreadCount: 0
      };
    });
  });

  ipcMain.handle('chat-get-messages', async (_event, targetUsername) => {
    const user = getSessionUser();
    if (!user) return { threadOwner: '', messages: [] };

    const isAdmin = security.isAuthenticatedAdminUser(user);
    const requestedOwner = security.sanitizeText(targetUsername, 60).toLowerCase();
    const owner = isAdmin && requestedOwner ? requestedOwner : user.username.toLowerCase();

    const cfRes = await callCloudflare('GET', '/api/chat/messages', null, {
      owner,
      requester: user.username
    });
    if (cfRes && Array.isArray(cfRes.messages)) {
      return { threadOwner: cfRes.threadOwner || owner, messages: cfRes.messages, source: 'cloudflare' };
    }

    const db = getLocalDb();
    return { threadOwner: owner, messages: ensureLocalThread(db, owner), source: 'local' };
  });

  ipcMain.handle('chat-send-message', async (_event, payload) => {
    const user = getSessionUser();
    if (!user) throw new Error('Faça login para enviar mensagens.');

    const isAdmin = security.isAuthenticatedAdminUser(user);
    const rawText = typeof payload === 'string' ? payload : payload?.text;
    const rawTarget = typeof payload === 'string' ? '' : payload?.targetUsername;
    const autoBot = typeof payload === 'object' && Boolean(payload?.autoBot);

    const cleanText = security.sanitizeText(rawText, 1000);
    if (!cleanText) throw new Error('Digite uma mensagem antes de enviar.');

    const target = isAdmin && rawTarget
      ? security.sanitizeText(rawTarget, 60).toLowerCase()
      : user.username.toLowerCase();

    const cfSend = await callCloudflare('POST', '/api/chat/send', {
      senderUsername: user.username,
      targetUsername: target,
      text: cleanText
    });

    if (cfSend && Array.isArray(cfSend.messages)) {
      let finalMessages = cfSend.messages;
      if (autoBot && !isAdmin) {
        const botReplyText = generateLocalBotReply(cleanText);
        const cfBot = await callCloudflare('POST', '/api/chat/send', {
          senderUsername: 'harry',
          targetUsername: target,
          text: botReplyText
        });
        if (cfBot && Array.isArray(cfBot.messages)) {
          finalMessages = cfBot.messages;
        }
      }
      return { ok: true, threadOwner: target, messages: finalMessages, source: 'cloudflare' };
    }

    const db = getLocalDb();
    const msgs = ensureLocalThread(db, target);
    const msgObj = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: isAdmin ? 'dev' : 'user',
      senderName: isAdmin ? 'Suporte • Anty Proxy' : user.username,
      text: cleanText,
      timestamp: new Date().toISOString(),
      read: false
    };
    msgs.push(msgObj);

    if (autoBot && !isAdmin) {
      msgs.push({
        id: `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sender: 'dev',
        senderName: 'Bot IA Local • Anty Proxy',
        text: generateLocalBotReply(cleanText),
        timestamp: new Date().toISOString(),
        read: false
      });
    }

    db[target] = msgs;
    saveLocalDb(db);
    return { ok: true, threadOwner: target, message: msgObj, messages: msgs, source: 'local' };
  });

  ipcMain.handle('local-bot-ask', (_event, question) => {
    const cleanQ = security.sanitizeText(question, 1000);
    return {
      ok: true,
      content: generateLocalBotReply(cleanQ)
    };
  });
}

module.exports = registerChatService;