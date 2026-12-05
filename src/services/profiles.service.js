const fs = require('fs');
const browsersService = require('./browsers.service');

function readAllProfiles(storage) {
  return storage.readJsonSafe(storage.DB_PATH, []);
}

function readProfilesForUser(storage, user) {
  const all = readAllProfiles(storage);
  if (!user) return [];
  const uLower = String(user.username || '').toLowerCase();
  return all.filter((p) => !p.ownerUsername || String(p.ownerUsername).toLowerCase() === uLower);
}

function writeAllProfiles(storage, profiles) {
  storage.writeAtomic(storage.DB_PATH, JSON.stringify(profiles, null, 2));
}

function requireSessionUser(storage, appState) {
  const session = storage.getCurrentSession();
  const user = appState.getNormalizedUser() || session?.user;
  if (!session || !user) {
    throw new Error('Faça login para gerenciar perfis.');
  }
  return user;
}

function registerProfilesService({ ipcMain, storage, security, appState }) {
  const handleGetAll = () => {
    const user = requireSessionUser(storage, appState);
    const list = readProfilesForUser(storage, user);
    const runningSet = new Set(appState.getRunningIds());
    return list.map((p) => ({
      ...p,
      status: runningSet.has(p.id) ? 'running' : (p.status || 'idle')
    }));
  };

  const handleCreate = (_event, data) => {
    const user = requireSessionUser(storage, appState);
    const allProfiles = readAllProfiles(storage);
    const userProfiles = readProfilesForUser(storage, user);

    if (user.plan !== 'lifetime' && !security.isAuthenticatedAdminUser(user)) {
      const limit = Number(user.max_profiles) || 5;
      if (userProfiles.length >= limit) {
        throw new Error(`Limite de ${limit} perfis atingido no plano atual.`);
      }
    }

    const detectedBrowsers = browsersService.detectInstalledBrowsers();
    const requestedBrowserId = security.sanitizeText(data?.browserId || 'chrome', 40) || 'chrome';
    const matchedBrowser = detectedBrowsers.find((b) => b.id === requestedBrowserId);
    const executablePath = security.sanitizeText(
      data?.executablePath || matchedBrowser?.executablePath || '',
      320
    );
    const browserName = security.sanitizeText(
      data?.browserName || matchedBrowser?.name || 'Chromium Isolado',
      80
    );

    const profileId = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    const newProfile = {
      id: profileId,
      ownerUsername: user.username,
      name: security.sanitizeText(data?.name || 'Perfil Sem Nome', 120),
      browserId: requestedBrowserId,
      browserName,
      executablePath,
      storageDir: storage.getProfileStorageDir(profileId),
      proxy: security.sanitizeText(data?.proxy || '', 240),
      brandIcon: security.sanitizeText(data?.brandIcon || '', 80),
      userAgent: security.sanitizeText(data?.userAgent || '', 320),
      notes: security.sanitizeText(data?.notes || '', 260),
      timezone: security.sanitizeText(data?.timezone || 'America/Sao_Paulo', 80),
      locale: security.sanitizeText(data?.locale || 'pt-BR', 32),
      webrtcMode: data?.webrtcMode === 'allow' ? 'allow' : 'block_udp',
      canvasNoise: data?.canvasNoise !== false,
      viewport: {
        width: Number(data?.viewport?.width) || 1440,
        height: Number(data?.viewport?.height) || 900
      },
      ignoreHTTPSErrors: Boolean(data?.ignoreHTTPSErrors),
      startUrl: security.sanitizeHttpUrl(data?.startUrl),
      cookies: browsersService.parseCookiesInput(data?.cookies),
      status: 'idle',
      createdAt: nowIso,
      lastUsedAt: null
    };

    try {
      allProfiles.push(newProfile);
      writeAllProfiles(storage, allProfiles);
      return newProfile;
    } catch (err) {
      try { fs.rmSync(newProfile.storageDir, { recursive: true, force: true }); } catch {}
      throw err;
    }
  };

  const handleUpdate = (_event, data) => {
    requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(data?.id);
    const profiles = readAllProfiles(storage);
    const idx = profiles.findIndex((p) => p.id === safeId);
    if (idx === -1) throw new Error('Perfil não encontrado.');

    const existing = profiles[idx];
    const updated = {
      ...existing,
      name: data.name !== undefined ? security.sanitizeText(data.name, 120) : existing.name,
      browserId: data.browserId !== undefined ? security.sanitizeText(data.browserId, 40) : existing.browserId,
      browserName: data.browserName !== undefined ? security.sanitizeText(data.browserName, 80) : existing.browserName,
      executablePath: data.executablePath !== undefined ? security.sanitizeText(data.executablePath, 320) : existing.executablePath,
      storageDir: existing.storageDir || storage.getProfileStorageDir(existing.id),
      proxy: data.proxy !== undefined ? security.sanitizeText(data.proxy, 240) : existing.proxy,
      brandIcon: data.brandIcon !== undefined ? security.sanitizeText(data.brandIcon, 80) : existing.brandIcon,
      userAgent: data.userAgent !== undefined ? security.sanitizeText(data.userAgent, 320) : existing.userAgent,
      notes: data.notes !== undefined ? security.sanitizeText(data.notes, 260) : existing.notes,
      timezone: data.timezone !== undefined ? security.sanitizeText(data.timezone, 80) : existing.timezone,
      locale: data.locale !== undefined ? security.sanitizeText(data.locale, 32) : existing.locale,
      webrtcMode: data.webrtcMode !== undefined
        ? (data.webrtcMode === 'allow' ? 'allow' : 'block_udp')
        : (existing.webrtcMode || 'block_udp'),
      canvasNoise: data.canvasNoise !== undefined ? Boolean(data.canvasNoise) : (existing.canvasNoise !== false),
      viewport: {
        width: Number(data.viewport?.width) || existing.viewport?.width || 1440,
        height: Number(data.viewport?.height) || existing.viewport?.height || 900
      },
      ignoreHTTPSErrors: data.ignoreHTTPSErrors !== undefined ? Boolean(data.ignoreHTTPSErrors) : existing.ignoreHTTPSErrors,
      startUrl: data.startUrl !== undefined ? security.sanitizeHttpUrl(data.startUrl) : existing.startUrl,
      cookies: data.cookies !== undefined ? browsersService.parseCookiesInput(data.cookies) : existing.cookies
    };

    profiles[idx] = updated;
    writeAllProfiles(storage, profiles);
    return updated;
  };

  const handleClone = (_event, rawId) => {
    const user = requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(rawId);
    const allProfiles = readAllProfiles(storage);
    const userProfiles = readProfilesForUser(storage, user);

    if (user.plan !== 'lifetime' && !security.isAuthenticatedAdminUser(user)) {
      const limit = Number(user.max_profiles) || 5;
      if (userProfiles.length >= limit) {
        throw new Error(`Limite de ${limit} perfis atingido no plano atual.`);
      }
    }

    const original = allProfiles.find((p) => p.id === safeId);
    if (!original) throw new Error('Perfil original não encontrado.');

    const newId = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newStorageDir = storage.getProfileStorageDir(newId);

    if (original.storageDir && fs.existsSync(original.storageDir)) {
      try {
        fs.cpSync(original.storageDir, newStorageDir, { recursive: true });
      } catch {}
    }

    const cloned = {
      ...original,
      id: newId,
      ownerUsername: user.username,
      name: `${original.name} (Cópia)`,
      storageDir: newStorageDir,
      status: 'idle',
      createdAt: new Date().toISOString(),
      lastUsedAt: null
    };

    allProfiles.push(cloned);
    writeAllProfiles(storage, allProfiles);
    return cloned;
  };

  const handleDelete = async (_event, rawId) => {
    requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(rawId);
    if (!safeId) throw new Error('ID de perfil inválido.');

    if (appState.getActiveSession(safeId)) {
      await appState.closeSessionById(safeId, storage);
    }

    try {
      const dir = storage.getProfileStorageDir(safeId);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch {}

    const remaining = readAllProfiles(storage).filter((p) => p.id !== safeId);
    writeAllProfiles(storage, remaining);
    return { ok: true, id: safeId };
  };

  const handleLaunch = async (_event, rawId) => {
    const user = requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(rawId);
    const profiles = readAllProfiles(storage);
    const idx = profiles.findIndex((p) => p.id === safeId);
    if (idx === -1) throw new Error('Perfil não encontrado.');

    const profile = profiles[idx];
    if (appState.getActiveSession(profile.id)) {
      return { ok: true, alreadyRunning: true, id: profile.id };
    }

    if (user.plan !== 'lifetime' && !security.isAuthenticatedAdminUser(user)) {
      const maxConcurrent = Number(user.max_concurrent) || 1;
      if (appState.getRunningIds().length >= maxConcurrent) {
        throw new Error(`Limite de ${maxConcurrent} sessão(ões) simultânea(s) atingido no plano atual.`);
      }
    }

    const storageDir = profile.storageDir || storage.getProfileStorageDir(profile.id);
    const startUrl = browsersService.resolveStartUrl(profile, security);
    const engine = browsersService.inferBrowserEngine(profile.browserId, profile.executablePath);

    let launchResult;
    if (engine === 'tor') {
      launchResult = browsersService.launchTorBrowserProfile(profile, storageDir, appState, storage);
    } else if (engine === 'gecko') {
      launchResult = browsersService.launchFirefoxIsolated(profile, storageDir, startUrl, appState, storage);
    } else {
      launchResult = await browsersService.launchChromiumIsolated(
        profile,
        storageDir,
        startUrl,
        security,
        appState,
        storage
      );
    }

    profiles[idx] = {
      ...profile,
      storageDir,
      status: 'running',
      lastUsedAt: new Date().toISOString()
    };
    writeAllProfiles(storage, profiles);

    return launchResult;
  };

  const handleClose = async (_event, rawId) => {
    requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(rawId);
    const res = await appState.closeSessionById(safeId, storage);

    const profiles = readAllProfiles(storage);
    const idx = profiles.findIndex((p) => p.id === safeId);
    if (idx !== -1) {
      profiles[idx].status = 'idle';
      writeAllProfiles(storage, profiles);
    }
    return res;
  };

  const handleCloseAll = async () => {
    requireSessionUser(storage, appState);
    const res = await appState.closeAllActiveSessions(storage);
    const profiles = readAllProfiles(storage).map((p) => ({ ...p, status: 'idle' }));
    writeAllProfiles(storage, profiles);
    return res;
  };

  ipcMain.handle('profiles-get-all', handleGetAll);
  ipcMain.handle('profiles-create', handleCreate);
  ipcMain.handle('profiles-update', handleUpdate);
  ipcMain.handle('profiles-clone', handleClone);
  ipcMain.handle('profiles-delete', handleDelete);
  ipcMain.handle('profiles-launch', handleLaunch);
  ipcMain.handle('profiles-close', handleClose);
  ipcMain.handle('profiles-close-all', handleCloseAll);

  ipcMain.handle('get-profiles', handleGetAll);
  ipcMain.handle('create-profile', handleCreate);
  ipcMain.handle('update-profile', handleUpdate);
  ipcMain.handle('clone-profile', handleClone);
  ipcMain.handle('delete-profile', handleDelete);
  ipcMain.handle('launch-profile', handleLaunch);
  ipcMain.handle('close-profile', handleClose);
  ipcMain.handle('close-all-profiles', handleCloseAll);

  ipcMain.handle('export-profile-cookies', (_event, rawId) => {
    requireSessionUser(storage, appState);
    const safeId = security.sanitizeSafeId(rawId);
    const profile = readAllProfiles(storage).find((p) => p.id === safeId);
    if (!profile) throw new Error('Perfil não encontrado.');
    return JSON.stringify(profile.cookies || [], null, 2);
  });
}

module.exports = registerProfilesService;