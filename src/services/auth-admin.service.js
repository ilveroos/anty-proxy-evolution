const crypto = require('crypto');

const DEFAULT_REMOTE_API_URL = 'https://anty-remote-api.harrisonkauandasilva.workers.dev';
const DEFAULT_DISCORD_INVITE_URL = 'https://discord.gg/HNFUax37a';
const REMOTE_TIMEOUT_MS = 7500;
const OFFLINE_GRACE_DAYS = 7;

function getMachineFingerprint() {
  const raw = [
    process.env.COMPUTERNAME || 'WIN',
    process.env.USERNAME || 'USER',
    process.arch,
    process.platform
  ].join(':');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function generateFormattedKey(planId = 'PRO') {
  const prefix = String(planId || 'PRO')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'PRO';
  const segment = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ANTY-${prefix}-${segment()}-${segment()}-${segment()}`;
}

function readPlans(storage) {
  const plans = storage.readJsonSafe(storage.PLANS_CONFIG_PATH, storage.DEFAULT_PLANS);
  return Array.isArray(plans) && plans.length > 0 ? plans : storage.DEFAULT_PLANS;
}

function readLicenseState(storage) {
  const raw = storage.readJsonSafe(storage.LICENSE_CACHE_PATH, null);
  return {
    activeLicense: raw?.activeLicense || null,
    revokedKeys: Array.isArray(raw?.revokedKeys) ? raw.revokedKeys : [],
    blockedUsers: Array.isArray(raw?.blockedUsers) ? raw.blockedUsers : [],
    activationHistory: Array.isArray(raw?.activationHistory) ? raw.activationHistory : [],
    generatedKeys: Array.isArray(raw?.generatedKeys) ? raw.generatedKeys : [],
    lastRemoteSyncAt: raw?.lastRemoteSyncAt || null,
    offlineGraceDays: Number(raw?.offlineGraceDays) || OFFLINE_GRACE_DAYS
  };
}

function writeLicenseState(storage, stateObj) {
  storage.writeAtomic(storage.LICENSE_CACHE_PATH, JSON.stringify(stateObj, null, 2));
}

function computeLocalIntegrityHash(lic) {
  const payload = [
    lic.key || '',
    lic.planId || '',
    lic.expiresAt || '',
    lic.maxProfiles || 0,
    lic.maxConcurrent || 0,
    lic.deviceId || ''
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function evaluateLicenseStatus(storage, user) {
  const licState = readLicenseState(storage);
  const lic = licState.activeLicense;
  if (!lic) {
    return { valid: false, mode: 'free', reason: 'Nenhuma licença ativa.' };
  }

  const normalizedKey = String(lic.key || '').trim().toUpperCase();
  if (licState.revokedKeys.includes(normalizedKey)) {
    return { valid: false, mode: 'revoked', reason: 'Esta licença foi revogada pelo administrador.' };
  }

  if (user?.username && licState.blockedUsers.includes(String(user.username).toLowerCase())) {
    return { valid: false, mode: 'blocked', reason: 'Esta conta está bloqueada.' };
  }

  const expectedHash = computeLocalIntegrityHash(lic);
  if (lic.integrityHash && lic.integrityHash !== expectedHash) {
    return { valid: false, mode: 'tampered', reason: 'Registro local de licença adulterado.' };
  }

  if (lic.expiresAt) {
    const expiresMs = Date.parse(lic.expiresAt);
    if (Number.isNaN(expiresMs) || Date.now() > expiresMs) {
      return { valid: false, mode: 'expired', reason: 'Sua licença expirou.' };
    }
  }

  const lastSyncMs = licState.lastRemoteSyncAt ? Date.parse(licState.lastRemoteSyncAt) : 0;
  const graceMs = (Number(licState.offlineGraceDays) || OFFLINE_GRACE_DAYS) * 24 * 60 * 60 * 1000;
  if (lastSyncMs > 0 && Date.now() - lastSyncMs > graceMs) {
    return {
      valid: false,
      mode: 'offline_grace_exceeded',
      reason: 'Período máximo offline excedido. Conecte-se para revalidar a licença.'
    };
  }

  return {
    valid: true,
    mode: 'verified',
    license: lic,
    offlineWarning: 'Validação offline temporária ativa. Revogações em tempo real exigem sincronização remota.'
  };
}

function applyLicenseAndRoleToUser(storage, appState, rawUser, security) {
  if (!rawUser) return null;

  const isStrictAdmin = security.isAuthenticatedAdminUser(rawUser);
  const status = evaluateLicenseStatus(storage, rawUser);

  if (isStrictAdmin) {
    const adminUser = {
      ...rawUser,
      username: String(rawUser.username || security.ADMIN_USERNAME).trim().toLowerCase(),
      role: 'admin',
      adminVerified: true,
      plan: 'lifetime',
      planName: rawUser.planName || 'Administrador',
      max_profiles: 999999,
      max_concurrent: 999,
      licenseExpiresAt: null,
      licenseStatus: 'admin_verified'
    };
    appState.setNormalizedUser(adminUser);
    return adminUser;
  }

  if (status.valid && status.license) {
    const lic = status.license;
    const isLifetime = lic.planId === 'lifetime' || !lic.expiresAt;
    const normalized = {
      ...rawUser,
      role: 'user',
      adminVerified: false,
      plan: lic.planId,
      planName: lic.planName || (isLifetime ? 'Vitalício' : 'Ativo'),
      max_profiles: isLifetime ? 999999 : Number(lic.maxProfiles) || 5,
      max_concurrent: isLifetime ? 999 : Number(lic.maxConcurrent) || 1,
      licenseExpiresAt: lic.expiresAt || null,
      licenseStatus: status.mode,
      offlineWarning: status.offlineWarning
    };
    appState.setNormalizedUser(normalized);
    return normalized;
  }

  const fallbackUser = {
    ...rawUser,
    role: 'user',
    adminVerified: false,
    plan: rawUser.plan || 'trial',
    planName: rawUser.planName || 'Teste / Gratuito',
    max_profiles: Number(rawUser.max_profiles) || 5,
    max_concurrent: Number(rawUser.max_concurrent) || 1,
    licenseExpiresAt: rawUser.licenseExpiresAt || null,
    licenseStatus: rawUser.licenseStatus || status.mode
  };
  appState.setNormalizedUser(fallbackUser);
  return fallbackUser;
}

function createRemoteClient(baseApiUrl) {
  const apiUrl = String(baseApiUrl || DEFAULT_REMOTE_API_URL).trim().replace(/\/+$/, '');

  return async function callRemote(routePath, payload = null, token = '', method = 'POST') {
    if (!apiUrl) {
      return { ok: false, offline: true, error: 'Endpoint remoto não configurado.' };
    }

    const targetUrl = apiUrl.endsWith('.php') ? apiUrl : `${apiUrl}${routePath}`;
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

      if (method !== 'GET' && method !== 'HEAD') {
        init.body = JSON.stringify(payload || {});
      }

      const resp = await fetch(targetUrl, init);
      const data = await resp.json().catch(() => null);

      if (!data) {
        return { ok: false, offline: true, error: `Resposta inválida do serviço remoto (HTTP ${resp.status}).` };
      }

      if (!resp.ok && data.ok === undefined) {
        return { ok: false, offline: false, error: data.error || `Erro HTTP ${resp.status}` };
      }

      return data;
    } catch (err) {
      return { ok: false, offline: true, error: err?.message || 'Serviço remoto indisponível.' };
    } finally {
      clearTimeout(timer);
    }
  };
}

function registerAuthAdminService({ ipcMain, storage, security, appState, remoteApiUrl, discordInviteUrl }) {
  const apiUrl = remoteApiUrl || DEFAULT_REMOTE_API_URL;
  const inviteUrl = discordInviteUrl || DEFAULT_DISCORD_INVITE_URL;
  const callRemote = createRemoteClient(apiUrl);

  ipcMain.handle('auth-get-session', () => {
    const session = storage.getCurrentSession();
    if (!session || !session.user) {
      return {
        authenticated: false,
        user: null,
        discordInvite: inviteUrl,
        remoteApiUrl: apiUrl
      };
    }

    const user = applyLicenseAndRoleToUser(storage, appState, session.user, security);
    return {
      authenticated: true,
      user,
      discordInvite: inviteUrl,
      remoteApiUrl: apiUrl
    };
  });

  ipcMain.handle('auth-login', async (_event, { username, password }) => {
    const cleanUser = security.sanitizeText(username, 60);
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) {
      return { ok: false, error: 'Informe usuário e senha.' };
    }

    const licState = readLicenseState(storage);
    if (licState.blockedUsers.includes(cleanUser.toLowerCase())) {
      return { ok: false, error: 'Este usuário está bloqueado.' };
    }

    const remoteRes = await callRemote('/api/auth/login', {
      action: 'login',
      username: cleanUser,
      password: cleanPass,
      deviceId: getMachineFingerprint(),
      deviceName: process.env.COMPUTERNAME || 'Desktop App',
      platform: process.platform
    });

    if (remoteRes.ok && remoteRes.user && remoteRes.token) {
      const isRemoteAdmin =
        String(remoteRes.user.username || '').trim().toLowerCase() === security.ADMIN_USERNAME &&
        remoteRes.user.role === 'admin';

      const normalized = applyLicenseAndRoleToUser(
        storage,
        appState,
        {
          ...remoteRes.user,
          role: isRemoteAdmin ? 'admin' : 'user',
          adminVerified: isRemoteAdmin
        },
        security
      );

      storage.saveSession({ token: remoteRes.token, user: normalized });
      return { ok: true, user: normalized };
    }

    if (!remoteRes.offline) {
      return { ok: false, error: remoteRes.error || 'Credenciais inválidas.' };
    }

    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    const found = Array.isArray(users)
      ? users.find((u) => String(u.username || '').toLowerCase() === cleanUser.toLowerCase())
      : null;

    if (!found) {
      return { ok: false, error: 'Usuário não encontrado offline. Conecte-se ao serviço remoto para entrar.' };
    }

    const derived = crypto.scryptSync(cleanPass, found.salt, 64).toString('hex');
    if (derived !== found.passwordHash) {
      return { ok: false, error: 'Senha incorreta.' };
    }

    const normalized = applyLicenseAndRoleToUser(
      storage,
      appState,
      {
        id: found.id,
        username: found.username,
        role: 'user',
        adminVerified: false,
        plan: found.plan || 'trial',
        max_profiles: found.max_profiles || 5,
        max_concurrent: found.max_concurrent || 1
      },
      security
    );

    storage.saveSession({ token: `local_${crypto.randomBytes(16).toString('hex')}`, user: normalized });
    return { ok: true, user: normalized, offlineMode: true };
  });

  ipcMain.handle('auth-register', async (_event, { username, password, whatsapp }) => {
    const cleanUser = security.sanitizeText(username, 60);
    const cleanPass = String(password || '');
    const cleanWhatsapp = security.sanitizeText(whatsapp || '', 24);

    if (cleanUser.length < 3 || cleanPass.length < 4) {
      return { ok: false, error: 'Usuário (mín. 3 caracteres) e senha (mín. 4 caracteres) são obrigatórios.' };
    }

    if (cleanUser.toLowerCase() === security.ADMIN_USERNAME) {
      return { ok: false, error: 'Nome de usuário reservado.' };
    }

    const remoteRes = await callRemote('/api/auth/register', {
      action: 'register',
      username: cleanUser,
      password: cleanPass,
      whatsapp: cleanWhatsapp
    });

    if (remoteRes.ok) {
      return remoteRes;
    }

    if (!remoteRes.offline) {
      const msg = String(remoteRes.error || 'Falha no registro remoto.');
      return {
        ok: false,
        error: /exist|uso|already/i.test(msg)
          ? `${msg} (verifique no banco remoto ou tente outro nome de usuário)`
          : msg
      };
    }

    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    const list = Array.isArray(users) ? users : [];
    if (list.some((u) => String(u.username || '').toLowerCase() === cleanUser.toLowerCase())) {
      return { ok: false, error: 'Este nome de usuário já está em uso localmente.' };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(cleanPass, salt, 64).toString('hex');
    list.push({
      id: Date.now(),
      username: cleanUser,
      whatsapp: cleanWhatsapp,
      salt,
      passwordHash,
      role: 'user',
      plan: 'trial',
      max_profiles: 5,
      max_concurrent: 1,
      blocked: false,
      createdAt: new Date().toISOString()
    });

    storage.writeAtomic(storage.LOCAL_USERS_PATH, JSON.stringify(list, null, 2));
    return { ok: true, message: 'Conta criada com sucesso (modo local).' };
  });

  ipcMain.handle('auth-logout', async () => {
    const session = storage.getCurrentSession();
    if (session?.token && !String(session.token).startsWith('local_')) {
      await callRemote('/api/auth/logout', {}, session.token).catch(() => null);
    }
    storage.clearSavedSession();
    appState.setNormalizedUser(null);
    return { ok: true };
  });

  ipcMain.handle('license-get-plans', async () => {
    const remoteRes = await callRemote('/api/plans', null, '', 'GET');
    if (remoteRes?.ok && Array.isArray(remoteRes.plans) && remoteRes.plans.length > 0) {
      return remoteRes.plans;
    }
    return readPlans(storage);
  });

  ipcMain.handle('license-redeem-key', async (_event, { key }) => {
    const session = storage.getCurrentSession();
    const currentUser = appState.getNormalizedUser() || session?.user;
    if (!session || !currentUser) {
      throw new Error('Faça login antes de ativar uma licença.');
    }

    const normalizedKey = security.sanitizeText(key, 64).toUpperCase();
    if (!normalizedKey) {
      return { ok: false, error: 'Informe uma chave de licença válida.' };
    }

    const licState = readLicenseState(storage);
    if (licState.revokedKeys.includes(normalizedKey)) {
      return { ok: false, error: 'Esta chave foi revogada.' };
    }

    const deviceId = getMachineFingerprint();

    const remoteRes = await callRemote(
      '/api/license/activate',
      {
        action: 'redeem_key',
        key: normalizedKey,
        username: currentUser.username,
        deviceId,
        deviceName: process.env.COMPUTERNAME || 'Desktop App',
        platform: process.platform
      },
      session.token
    );

    if (remoteRes.ok && remoteRes.license) {
      const licRecord = {
        key: normalizedKey,
        planId: remoteRes.license.planId,
        planName: remoteRes.license.planName,
        maxProfiles: remoteRes.license.maxProfiles,
        maxConcurrent: remoteRes.license.maxConcurrent,
        expiresAt: remoteRes.license.expiresAt || null,
        activatedAt: new Date().toISOString(),
        deviceId
      };
      licRecord.integrityHash = computeLocalIntegrityHash(licRecord);

      licState.activeLicense = licRecord;
      licState.lastRemoteSyncAt = new Date().toISOString();
      licState.activationHistory = [
        {
          key: normalizedKey,
          username: currentUser.username,
          planId: licRecord.planId,
          activatedAt: licRecord.activatedAt,
          source: 'remote'
        },
        ...licState.activationHistory
      ].slice(0, 200);
      writeLicenseState(storage, licState);

      const updatedUser = applyLicenseAndRoleToUser(
        storage,
        appState,
        {
          ...currentUser,
          ...(remoteRes.user || {}),
          plan: remoteRes.license.planId,
          planName: remoteRes.license.planName,
          max_profiles: remoteRes.license.maxProfiles,
          max_concurrent: remoteRes.license.maxConcurrent,
          licenseExpiresAt: remoteRes.license.expiresAt || null
        },
        security
      );

      storage.saveSession({ ...session, user: updatedUser });
      return { ok: true, message: 'Licença ativada com sucesso!', user: updatedUser };
    }

    if (!remoteRes.offline) {
      return { ok: false, error: remoteRes.error || 'Chave inválida, expirada ou já utilizada.' };
    }

    return { ok: false, error: 'Sem conexão com o servidor remoto para validar a chave.' };
  });

  ipcMain.handle('license-sync-status', async () => {
    const session = storage.getCurrentSession();
    const currentUser = appState.getNormalizedUser() || session?.user;
    if (!session || !currentUser) {
      return { ok: false, error: 'Não autenticado.' };
    }

    const licState = readLicenseState(storage);
    let remoteUserPatch = null;

    if (licState.activeLicense?.key) {
      const remoteRes = await callRemote(
        '/api/license/verify',
        {
          action: 'verify_license',
          key: licState.activeLicense.key,
          username: currentUser.username,
          deviceId: getMachineFingerprint()
        },
        session.token
      );

      if (remoteRes.ok) {
        if (remoteRes.revoked || remoteRes.valid === false) {
          licState.revokedKeys = Array.from(new Set([...licState.revokedKeys, licState.activeLicense.key]));
          licState.activeLicense = null;
        } else {
          licState.lastRemoteSyncAt = new Date().toISOString();
          if (remoteRes.user) remoteUserPatch = remoteRes.user;
        }
        writeLicenseState(storage, licState);
      }
    }

    const updatedUser = applyLicenseAndRoleToUser(
      storage,
      appState,
      { ...currentUser, ...(remoteUserPatch || {}) },
      security
    );
    storage.saveSession({ ...session, user: updatedUser });
    return { ok: true, user: updatedUser, evaluation: evaluateLicenseStatus(storage, updatedUser) };
  });

  ipcMain.handle('admin-get-dashboard', async () => {
    security.assertAdminAccess(storage, appState);
    const plans = readPlans(storage);
    const licState = readLicenseState(storage);
    const session = storage.getCurrentSession();

    const localUsers = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    const users = (Array.isArray(localUsers) ? localUsers : []).map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      plan: u.plan,
      blocked: licState.blockedUsers.includes(String(u.username || '').toLowerCase())
    }));

    const now = Date.now();
    const keys = licState.generatedKeys.map((k) => {
      const isExpired = k.keyExpiresAt ? now > Date.parse(k.keyExpiresAt) : false;
      const isExhausted = (Number(k.activationsUsed) || 0) >= (Number(k.maxActivations) || 1);
      return {
        ...k,
        status: k.revoked ? 'revoked' : isExpired ? 'expired' : isExhausted ? 'used' : 'available'
      };
    });

    const remote = session?.token
      ? await callRemote('/api/admin/overview', null, session.token, 'GET')
      : null;

    return {
      ok: true,
      plans: remote?.ok && Array.isArray(remote.plans) ? remote.plans : plans,
      users: remote?.ok && Array.isArray(remote.users) ? remote.users : users,
      keys: remote?.ok && Array.isArray(remote.keys) ? remote.keys : keys,
      devices: remote?.ok && Array.isArray(remote.devices) ? remote.devices : [],
      logins: remote?.ok && Array.isArray(remote.logins) ? remote.logins : [],
      products: remote?.ok && Array.isArray(remote.products) ? remote.products : [],
      activationHistory: licState.activationHistory,
      revokedKeys: licState.revokedKeys,
      blockedUsers: licState.blockedUsers
    };
  });

  ipcMain.handle('admin-generate-key', async (_event, payload) => {
    security.assertAdminAccess(storage, appState);
    const plans = readPlans(storage);
    const planId = security.sanitizeSafeId(payload?.planId) || 'lifetime';
    const selectedPlan = plans.find((p) => p.id === planId) || plans[0];

    const customPrice = payload?.priceBrl !== undefined && payload?.priceBrl !== ''
      ? Math.max(0, Number(payload.priceBrl))
      : selectedPlan.priceBrl;
    const durationDays = payload?.durationDays !== undefined && payload?.durationDays !== ''
      ? Number(payload.durationDays)
      : selectedPlan.durationDays;
    const validUntilDays = payload?.keyValidDays ? Math.max(1, Number(payload.keyValidDays)) : null;
    const keyExpiresAt = validUntilDays ? new Date(Date.now() + validUntilDays * 86400000).toISOString() : null;
    const maxActivations = Math.max(1, Number(payload?.maxActivations) || 1);
    const description = security.sanitizeText(payload?.description || '', 180);

    const newKeyCode = generateFormattedKey(selectedPlan.id);
    const record = {
      key: newKeyCode,
      planId: selectedPlan.id,
      planName: selectedPlan.name,
      priceBrl: customPrice,
      durationDays,
      keyExpiresAt,
      maxActivations,
      activationsUsed: 0,
      description,
      revoked: false,
      createdAt: new Date().toISOString()
    };

    const session = storage.getCurrentSession();
    const remoteRes = await callRemote('/api/admin/keys/create', { action: 'admin_register_key', record }, session?.token || '');
    if (!remoteRes.ok) {
      throw new Error(remoteRes.error || 'A API remota não confirmou a criação da KEY.');
    }

    const licState = readLicenseState(storage);
    licState.generatedKeys = [record, ...licState.generatedKeys];
    writeLicenseState(storage, licState);
    return { ok: true, key: newKeyCode, record };
  });

  ipcMain.handle('admin-revoke-key', async (_event, { key }) => {
    security.assertAdminAccess(storage, appState);
    const cleanKey = security.sanitizeText(key, 64).toUpperCase();
    if (!cleanKey) {
      throw new Error('Informe a key para revogar.');
    }

    const session = storage.getCurrentSession();
    const remoteRes = await callRemote('/api/admin/keys/revoke', { action: 'admin_revoke_key', key: cleanKey }, session?.token || '');
    if (!remoteRes.ok) {
      throw new Error(remoteRes.error || 'A API remota não confirmou a revogação da KEY.');
    }

    const licState = readLicenseState(storage);
    licState.revokedKeys = Array.from(new Set([...licState.revokedKeys, cleanKey]));
    licState.generatedKeys = licState.generatedKeys.map((k) =>
      k.key === cleanKey ? { ...k, revoked: true, revokedAt: new Date().toISOString() } : k
    );
    if (licState.activeLicense?.key === cleanKey) {
      licState.activeLicense = null;
    }
    writeLicenseState(storage, licState);

    return { ok: true, key: cleanKey };
  });

  ipcMain.handle('admin-toggle-block-user', async (_event, { username, blocked }) => {
    security.assertAdminAccess(storage, appState);
    const cleanUser = security.sanitizeText(username, 60).toLowerCase();
    if (!cleanUser || cleanUser === security.ADMIN_USERNAME) {
      throw new Error('Usuário inválido para bloqueio.');
    }

    const session = storage.getCurrentSession();
    const remoteRes = await callRemote(
      '/api/admin/users/update',
      { username: cleanUser, blocked: Boolean(blocked) },
      session?.token || ''
    );
    if (!remoteRes.ok) {
      throw new Error(remoteRes.error || 'Usuário não encontrado na API remota.');
    }

    const licState = readLicenseState(storage);
    const currentSet = new Set(licState.blockedUsers);
    if (blocked) currentSet.add(cleanUser);
    else currentSet.delete(cleanUser);
    licState.blockedUsers = Array.from(currentSet);
    writeLicenseState(storage, licState);

    return { ok: true, username: cleanUser, blocked: Boolean(blocked) };
  });

  ipcMain.handle('admin-export-records', (_event, format = 'json') => {
    security.assertAdminAccess(storage, appState);
    const licState = readLicenseState(storage);
    const keys = licState.generatedKeys;

    if (format === 'csv') {
      const header = 'key,planName,priceBrl,durationDays,maxActivations,activationsUsed,revoked,createdAt,description';
      const rows = keys.map((k) =>
        [
          k.key,
          `"${String(k.planName || '').replace(/"/g, '""')}"`,
          k.priceBrl,
          k.durationDays ?? 'lifetime',
          k.maxActivations,
          k.activationsUsed,
          k.revoked ? 'true' : 'false',
          k.createdAt,
          `"${String(k.description || '').replace(/"/g, '""')}"`
        ].join(',')
      );
      return { ok: true, format: 'csv', content: [header, ...rows].join('\n') };
    }

    return {
      ok: true,
      format: 'json',
      content: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          keys,
          activationHistory: licState.activationHistory
        },
        null,
        2
      )
    };
  });
}

module.exports = registerAuthAdminService;
module.exports.readPlans = readPlans;
module.exports.readLicenseState = readLicenseState;
module.exports.writeLicenseState = writeLicenseState;