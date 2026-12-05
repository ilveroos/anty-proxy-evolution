const activeSessions = new Map();
let mainWindowRef = null;
let normalizedUserCache = null;

function setMainWindow(win) {
  mainWindowRef = win || null;
}

function getMainWindow() {
  if (!mainWindowRef || (typeof mainWindowRef.isDestroyed === 'function' && mainWindowRef.isDestroyed())) {
    return null;
  }
  return mainWindowRef;
}

function setNormalizedUser(user) {
  normalizedUserCache = user && typeof user === 'object' ? { ...user } : null;
}

function getNormalizedUser() {
  return normalizedUserCache ? { ...normalizedUserCache } : null;
}

function clearSessionCache() {
  normalizedUserCache = null;
}

function registerActiveSession(profileId, sessionEntry) {
  const id = String(profileId || '').trim();
  if (!id || !sessionEntry) return;
  activeSessions.set(id, {
    ...sessionEntry,
    startedAt: sessionEntry.startedAt || new Date().toISOString()
  });
}

function removeActiveSession(profileId) {
  const id = String(profileId || '').trim();
  if (!id) return false;
  return activeSessions.delete(id);
}

function getActiveSession(profileId) {
  const id = String(profileId || '').trim();
  if (!id) return undefined;
  return activeSessions.get(id);
}

function getRunningIds() {
  return Array.from(activeSessions.keys());
}

async function persistCookiesForProfile(profileId, cookies, storage) {
  if (!storage || !Array.isArray(cookies)) return;
  try {
    const allProfiles = storage.readJsonSafe(storage.DB_PATH, []);
    if (!Array.isArray(allProfiles)) return;
    const idx = allProfiles.findIndex((p) => p && p.id === profileId);
    if (idx === -1) return;

    allProfiles[idx] = {
      ...allProfiles[idx],
      cookies,
      status: 'idle',
      lastUsedAt: new Date().toISOString()
    };
    storage.writeAtomic(storage.DB_PATH, JSON.stringify(allProfiles, null, 2));
  } catch {}
}

async function closeSessionById(profileId, storage) {
  const id = String(profileId || '').trim();
  if (!id) {
    return { ok: false, message: 'ID de perfil inválido.' };
  }

  const entry = activeSessions.get(id);
  if (!entry) {
    return { ok: false, id, message: 'Perfil não está em execução.' };
  }

  activeSessions.delete(id);

  if (entry.context) {
    if (typeof entry.context.cookies === 'function') {
      try {
        const latestCookies = await entry.context.cookies();
        await persistCookiesForProfile(id, latestCookies, storage);
      } catch {}
    }
    if (typeof entry.context.close === 'function') {
      try {
        await entry.context.close();
      } catch {}
    }
  }

  if (entry.childProcess && !entry.childProcess.killed) {
    try {
      entry.childProcess.kill();
    } catch {}
  }

  return { ok: true, id };
}

async function closeAllActiveSessions(storage) {
  const ids = Array.from(activeSessions.keys());
  let closedCount = 0;

  for (const id of ids) {
    const res = await closeSessionById(id, storage);
    if (res?.ok) closedCount += 1;
  }

  return {
    ok: true,
    closedCount,
    totalAttempted: ids.length
  };
}

module.exports = {
  setMainWindow,
  getMainWindow,
  setNormalizedUser,
  getNormalizedUser,
  clearSessionCache,
  registerActiveSession,
  removeActiveSession,
  getActiveSession,
  getRunningIds,
  closeSessionById,
  closeAllActiveSessions
};