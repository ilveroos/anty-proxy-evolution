const activeSessions = new Map();
let mainWindowRef = null;
let normalizedUserCache = null;

function setMainWindow(win) {
  mainWindowRef = win;
}

function getMainWindow() {
  return mainWindowRef;
}

function setNormalizedUser(user) {
  normalizedUserCache = user || null;
}

function getNormalizedUser() {
  return normalizedUserCache;
}

function registerActiveSession(profileId, sessionEntry) {
  activeSessions.set(profileId, sessionEntry);
}

function removeActiveSession(profileId) {
  activeSessions.delete(profileId);
}

function getActiveSession(profileId) {
  return activeSessions.get(profileId);
}

function getRunningIds() {
  return Array.from(activeSessions.keys());
}

async function closeSessionById(profileId, storage) {
  const entry = activeSessions.get(profileId);
  if (!entry) return { ok: false, message: 'Perfil não está aberto.' };

  activeSessions.delete(profileId);

  if (entry.context && typeof entry.context.cookies === 'function') {
    try {
      const cookies = await entry.context.cookies();
      if (Array.isArray(cookies) && storage) {
        const all = storage.readJsonSafe(storage.DB_PATH, []);
        const idx = all.findIndex((p) => p.id === profileId);
        if (idx !== -1) {
          all[idx].cookies = cookies;
          all[idx].lastUsedAt = new Date().toISOString();
          storage.writeAtomic(storage.DB_PATH, JSON.stringify(all, null, 2));
        }
      }
    } catch {}
    try { await entry.context.close(); } catch {}
  }

  if (entry.childProcess && !entry.childProcess.killed) {
    try { entry.childProcess.kill(); } catch {}
  }

  return { ok: true, id: profileId };
}

async function closeAllActiveSessions(storage) {
  const ids = Array.from(activeSessions.keys());
  for (const id of ids) {
    await closeSessionById(id, storage);
  }
  return { ok: true, closedCount: ids.length };
}

module.exports = {
  setMainWindow,
  getMainWindow,
  setNormalizedUser,
  getNormalizedUser,
  registerActiveSession,
  removeActiveSession,
  getActiveSession,
  getRunningIds,
  closeSessionById,
  closeAllActiveSessions
};