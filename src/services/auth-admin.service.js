const crypto = require('crypto');

function getMachineFingerprint() {
  const raw = `${process.env.COMPUTERNAME || 'WIN'}:${process.env.USERNAME || 'USER'}:${process.arch}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function generateFormattedKey(planId = 'PRO') {
  const prefix = String(planId || 'PRO').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'PRO';
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ANTY-${prefix}-${seg()}-${seg()}-${seg()}`;
}

function readPlans(storage) {
  const plans = storage.readJsonSafe(storage.PLANS_CONFIG_PATH, storage.DEFAULT_PLANS);
  return Array.isArray(plans) && plans.length > 0 ? plans : storage.DEFAULT_PLANS;
}

function readLicenseState(storage) {
  return storage.readJsonSafe(storage.LICENSE_CACHE_PATH, {
    activeLicense: null,
    revokedKeys: [],
    blockedUsers: [],
    activationHistory: [],
    generatedKeys: [],
    lastRemoteSyncAt: null,
    offlineGraceDays: 7
  });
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
  if (Array.isArray(licState.revokedKeys) && licState.revokedKeys.includes(normalizedKey)) {
    return { valid: false, mode: 'revoked', reason: 'Esta licença foi revogada pelo administrador.' };
  }

  if (user?.username && Array.isArray(licState.blockedUsers) && licState.blockedUsers.includes(String(user.username).toLowerCase())) {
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
  const graceMs = (Number(licState.offlineGraceDays) || 7) * 24 * 60 * 60 * 1000;
  if (lastSyncMs > 0 && Date.now() - lastSyncMs > graceMs) {
    return {
      valid: false,
      mode: 'offline_grace_exceeded',
      reason: 'Período máximo offline excedido. Conecte-se à internet para revalidar a licença.'
    };
  }

  return {
    valid: true,
    mode: 'verified',
    license: lic,
    offlineWarning: 'Validação offline temporária ativa. Revogações em tempo real exigem sincronização com o serviço remoto.'
  };
}

function applyLicenseAndRoleToUser(storage, appState, rawUser, security) {
  if (!rawUser) return null;

  const isStrictAdmin = security.isAuthenticatedAdminUser(rawUser);
  const status = evaluateLicenseStatus(storage, rawUser);

  if (isStrictAdmin) {
    const adminUser = {
      ...rawUser,
      username: 'harry',
      role: 'admin',
      adminVerified: true,
      plan: 'lifetime',
      planName: 'Administrador Vitalício',
      max_profiles: 999999,
      max_concurrent: 999,
      licenseExpiresAt: null,
      licenseStatus: 'admin_verified'
    };
    appState.setNormalizedUser(adminUser);
    return adminUser;
  }

  // Garante que nenhum usuário comum tenha role admin
  const cleanRole = 'user';
  if (status.valid && status.license) {
    const lic = status.license;
    const isLifetime = lic.planId === 'lifetime' || !lic.expiresAt;
    const normalized = {
      ...rawUser,
      role: cleanRole,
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
    role: cleanRole,
    adminVerified: false,
    plan: 'trial',
    planName: 'Teste / Gratuito',
    max_profiles: Number(rawUser.max_profiles) || 5,
    max_concurrent: Number(rawUser.max_concurrent) || 1,
    licenseExpiresAt: null,
    licenseStatus: status.mode
  };
  appState.setNormalizedUser(fallbackUser);
  return fallbackUser;
}

function registerAuthAdminService({ ipcMain, storage, security, appState, remoteApiUrl, discordInviteUrl }) {
  async function callRemote(routePath, payload, token = '') {
    if (!remoteApiUrl) {
      return { ok: false, offline: true, error: 'Endpoint remoto não configurado.' };
    }
    const baseUrl = remoteApiUrl.replace(/\/+$/, '');
    const targetUrl = baseUrl.endsWith('.php') ? baseUrl : `${baseUrl}${routePath}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const resp = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const data = await resp.json().catch(() => null);
      if (!data) {
        return { ok: false, offline: true, error: `Resposta inválida do serviço remoto (HTTP ${resp.status}).` };
      }
      return data;
    } catch (err) {
      return { ok: false, offline: true, error: err.message || 'Serviço remoto indisponível.' };
    } finally {
      clearTimeout(timer);
    }
  }

  ipcMain.handle('auth-get-session', () => {
    const session = storage.getCurrentSession();
    if (!session || !session.user) {
      return {
        authenticated: false,
        user: null,
        discordInvite: discordInviteUrl,
        remoteApiUrl
      };
    }
    const user = applyLicenseAndRoleToUser(storage, appState, session.user, security);
    return {
      authenticated: true,
      user,
      discordInvite: discordInviteUrl,
      remoteApiUrl
    };
  });

  ipcMain.handle('auth-login', async (_event, { username, password }) => {
    const cleanUser = security.sanitizeText(username, 60);
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) {
      return { ok: false, error: 'Informe usuário e senha.' };
    }

    const licState = readLicenseState(storage);
    if (Array.isArray(licState.blockedUsers) && licState.blockedUsers.includes(cleanUser.toLowerCase())) {
      return { ok: false, error: 'Este usuário está bloqueado.' };
    }

    // Regra estrita de administração: SOMENTE harry + 2305
    if (cleanUser.toLowerCase() === security.ADMIN_USERNAME) {
      if (!security.isAdminCredentials(cleanUser, cleanPass)) {
        return { ok: false, error: 'Credenciais inválidas para o usuário harry.' };
      }
      const adminUser = applyLicenseAndRoleToUser(
        storage,
        appState,
        {
          id: 999,
          username: 'harry',
          role: 'admin',
          adminVerified: true,
          plan: 'lifetime',
          max_profiles: 999999,
          max_concurrent: 999
        },
        security
      );
      storage.saveSession({
        token: `admin_${crypto.randomBytes(16).toString('hex')}`,
        user: adminUser
      });
      return { ok: true, user: adminUser };
    }

    // Tentativa de autenticação remota (ex.: Wrangler/Cloudflare em http://127.0.0.1:8787 ou Worker)
    if (remoteApiUrl) {
      const remoteRes = await callRemote('/api/auth/login', {
        action: 'login',
        username: cleanUser,
        password: cleanPass,
        deviceId: getMachineFingerprint()
      });
      if (remoteRes.ok && remoteRes.user) {
        const safeUserPayload = { ...remoteRes.user, role: 'user', adminVerified: false };
        const normalized = applyLicenseAndRoleToUser(storage, appState, safeUserPayload, security);
        storage.saveSession({ token: remoteRes.token || 'remote_session', user: normalized });
        return { ok: true, user: normalized };
      }
      if (!remoteRes.offline) {
        return { ok: false, error: remoteRes.error || 'Credenciais inválidas.' };
      }
    }

    // Fallback local
    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    const found = users.find((u) => u.username.toLowerCase() === cleanUser.toLowerCase());
    if (!found) {
      return { ok: false, error: 'Usuário não encontrado. Crie uma conta ou inicie o serviço remoto.' };
    }
    const derived = crypto.scryptSync(cleanPass, found.salt, 64).toString('hex');
    if (derived !== found.passwordHash) {
      return { ok: false, error: 'Senha incorreta.' };
    }

    const userObj = {
      id: found.id,
      username: found.username,
      role: 'user',
      adminVerified: false,
      plan: found.plan || 'trial',
      max_profiles: found.max_profiles || 5,
      max_concurrent: found.max_concurrent || 1
    };
    const normalized = applyLicenseAndRoleToUser(storage, appState, userObj, security);
    storage.saveSession({ token: `local_${crypto.randomBytes(16).toString('hex')}`, user: normalized });
    return { ok: true, user: normalized, offlineMode: true };
  });

  ipcMain.handle('auth-register', async (_event, { username, password }) => {
    const cleanUser = security.sanitizeText(username, 60);
    const cleanPass = String(password || '');
    if (cleanUser.length < 3 || cleanPass.length < 4) {
      return { ok: false, error: 'Usuário (mín. 3 caracteres) e senha (mín. 4 caracteres) são obrigatórios.' };
    }
    if (cleanUser.toLowerCase() === security.ADMIN_USERNAME) {
      return { ok: false, error: 'Nome de usuário reservado.' };
    }

    if (remoteApiUrl) {
      const remoteRes = await callRemote('/api/auth/register', {
        action: 'register',
        username: cleanUser,
        password: cleanPass
      });
      if (remoteRes.ok || !remoteRes.offline) {
        return remoteRes;
      }
    }

    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    if (users.some((u) => u.username.toLowerCase() === cleanUser.toLowerCase())) {
      return { ok: false, error: 'Este nome de usuário já está em uso.' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(cleanPass, salt, 64).toString('hex');
    users.push({
      id: Date.now(),
      username: cleanUser,
      salt,
      passwordHash,
      role: 'user',
      plan: 'trial',
      max_profiles: 5,
      max_concurrent: 1,
      blocked: false,
      createdAt: new Date().toISOString()
    });
    storage.writeAtomic(storage.LOCAL_USERS_PATH, JSON.stringify(users, null, 2));
    return { ok: true, message: 'Conta criada com sucesso.' };
  });

  ipcMain.handle('auth-logout', () => {
    storage.clearSavedSession();
    appState.setNormalizedUser(null);
    return { ok: true };
  });

  ipcMain.handle('license-get-plans', () => {
    return readPlans(storage);
  });

  ipcMain.handle('license-redeem-key', async (_event, { key }) => {
    const session = storage.getCurrentSession();
    const user = appState.getNormalizedUser() || session?.user;
    if (!session || !user) throw new Error('Faça login antes de ativar uma licença.');

    const normalizedKey = security.sanitizeText(key, 64).toUpperCase();
    if (!normalizedKey) return { ok: false, error: 'Informe uma chave de licença válida.' };

    const licState = readLicenseState(storage);
    if (Array.isArray(licState.revokedKeys) && licState.revokedKeys.includes(normalizedKey)) {
      return { ok: false, error: 'Esta chave foi revogada.' };
    }

    const deviceId = getMachineFingerprint();

    if (remoteApiUrl) {
      const remoteRes = await callRemote(
        '/api/license/activate',
        { action: 'redeem_key', key: normalizedKey, username: user.username, deviceId },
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
          { key: normalizedKey, username: user.username, planId: licRecord.planId, activatedAt: licRecord.activatedAt },
          ...(licState.activationHistory || [])
        ].slice(0, 200);
        writeLicenseState(storage, licState);

        const updatedUser = applyLicenseAndRoleToUser(storage, appState, user, security);
        storage.saveSession({ ...session, user: updatedUser });
        return { ok: true, message: 'Licença ativada com sucesso!', user: updatedUser };
      }
      if (!remoteRes.offline) {
        return { ok: false, error: remoteRes.error || 'Chave inválida, expirada ou já utilizada.' };
      }
    }

    const localIssued = (licState.generatedKeys || []).find((k) => k.key === normalizedKey);
    if (!localIssued) {
      return { ok: false, error: 'Chave não encontrada.' };
    }
    if (localIssued.revoked) return { ok: false, error: 'Esta chave foi revogada.' };
    if (localIssued.keyExpiresAt && Date.now() > Date.parse(localIssued.keyExpiresAt)) {
      return { ok: false, error: 'Prazo de resgate da chave expirado.' };
    }
    const maxActivations = Number(localIssued.maxActivations) || 1;
    const usedCount = Number(localIssued.activationsUsed) || 0;
    if (usedCount >= maxActivations) {
      return { ok: false, error: 'Limite de ativações da chave atingido.' };
    }

    const plans = readPlans(storage);
    const plan = plans.find((p) => p.id === localIssued.planId) || plans[0];
    const durationDays = localIssued.durationDays !== undefined ? localIssued.durationDays : plan.durationDays;
    const expiresAt = durationDays ? new Date(Date.now() + Number(durationDays) * 86400000).toISOString() : null;

    localIssued.activationsUsed = usedCount + 1;
    const licRecord = {
      key: normalizedKey,
      planId: plan.id,
      planName: plan.name,
      maxProfiles: plan.maxProfiles,
      maxConcurrent: plan.maxConcurrent,
      expiresAt,
      activatedAt: new Date().toISOString(),
      deviceId
    };
    licRecord.integrityHash = computeLocalIntegrityHash(licRecord);
    licState.activeLicense = licRecord;
    licState.lastRemoteSyncAt = new Date().toISOString();
    licState.activationHistory = [
      { key: normalizedKey, username: user.username, planId: plan.id, activatedAt: licRecord.activatedAt },
      ...(licState.activationHistory || [])
    ].slice(0, 200);
    writeLicenseState(storage, licState);

    const updatedUser = applyLicenseAndRoleToUser(storage, appState, user, security);
    storage.saveSession({ ...session, user: updatedUser });
    return { ok: true, message: `Plano ${plan.name} ativado!`, user: updatedUser };
  });

  ipcMain.handle('license-sync-status', async () => {
    const session = storage.getCurrentSession();
    const user = appState.getNormalizedUser() || session?.user;
    if (!session || !user) return { ok: false, error: 'Não autenticado.' };

    const licState = readLicenseState(storage);
    if (remoteApiUrl && licState.activeLicense?.key) {
      const remoteRes = await callRemote(
        '/api/license/verify',
        { action: 'verify_license', key: licState.activeLicense.key, username: user.username, deviceId: getMachineFingerprint() },
        session.token
      );
      if (remoteRes.ok) {
        if (remoteRes.revoked) {
          licState.revokedKeys = Array.from(new Set([...(licState.revokedKeys || []), licState.activeLicense.key]));
          licState.activeLicense = null;
        } else {
          licState.lastRemoteSyncAt = new Date().toISOString();
        }
        writeLicenseState(storage, licState);
      }
    }

    const updatedUser = applyLicenseAndRoleToUser(storage, appState, user, security);
    return { ok: true, user: updatedUser, evaluation: evaluateLicenseStatus(storage, updatedUser) };
  });

  // === HANDLERS ADMINISTRATIVOS (SOMENTE harry + 2305) ===
  ipcMain.handle('admin-get-dashboard', () => {
    security.assertAdminAccess(storage, appState);
    const plans = readPlans(storage);
    const licState = readLicenseState(storage);
    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []).map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      plan: u.plan,
      blocked: Boolean((licState.blockedUsers || []).includes(String(u.username).toLowerCase()))
    }));

    const now = Date.now();
    const keys = (licState.generatedKeys || []).map((k) => {
      const isExpired = k.keyExpiresAt ? now > Date.parse(k.keyExpiresAt) : false;
      const isExhausted = (Number(k.activationsUsed) || 0) >= (Number(k.maxActivations) || 1);
      return {
        ...k,
        status: k.revoked ? 'revoked' : isExpired ? 'expired' : isExhausted ? 'used' : 'available'
      };
    });

    return {
      ok: true,
      plans,
      users,
      keys,
      activationHistory: licState.activationHistory || [],
      revokedKeys: licState.revokedKeys || [],
      blockedUsers: licState.blockedUsers || []
    };
  });

  ipcMain.handle('admin-save-plans', (_event, updatedPlans) => {
    security.assertAdminAccess(storage, appState);
    if (!Array.isArray(updatedPlans) || updatedPlans.length === 0) {
      throw new Error('Lista de planos inválida.');
    }
    const sanitized = updatedPlans.map((p) => ({
      id: security.sanitizeSafeId(p.id) || `plan_${Date.now()}`,
      name: security.sanitizeText(p.name, 60) || 'Plano',
      priceBrl: Math.max(0, Number(p.priceBrl) || 0),
      durationDays: p.durationDays === null || p.durationDays === '' ? null : Math.max(1, Number(p.durationDays) || 30),
      maxProfiles: Math.max(1, Number(p.maxProfiles) || 5),
      maxConcurrent: Math.max(1, Number(p.maxConcurrent) || 1),
      active: p.active !== false
    }));
    storage.writeAtomic(storage.PLANS_CONFIG_PATH, JSON.stringify(sanitized, null, 2));
    return { ok: true, plans: sanitized };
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

    const licState = readLicenseState(storage);
    licState.generatedKeys = [record, ...(licState.generatedKeys || [])];
    writeLicenseState(storage, licState);

    const session = storage.getCurrentSession();
    await callRemote('/api/admin/keys/create', { action: 'admin_register_key', record }, session?.token || '');

    return { ok: true, key: newKeyCode, record };
  });

  ipcMain.handle('admin-revoke-key', async (_event, { key }) => {
    security.assertAdminAccess(storage, appState);
    const cleanKey = security.sanitizeText(key, 64).toUpperCase();
    if (!cleanKey) throw new Error('Informe a key para revogar.');

    const licState = readLicenseState(storage);
    licState.revokedKeys = Array.from(new Set([...(licState.revokedKeys || []), cleanKey]));
    licState.generatedKeys = (licState.generatedKeys || []).map((k) =>
      k.key === cleanKey ? { ...k, revoked: true, revokedAt: new Date().toISOString() } : k
    );
    if (licState.activeLicense?.key === cleanKey) {
      licState.activeLicense = null;
    }
    writeLicenseState(storage, licState);

    const session = storage.getCurrentSession();
    await callRemote('/api/admin/keys/revoke', { action: 'admin_revoke_key', key: cleanKey }, session?.token || '');

    return { ok: true, key: cleanKey };
  });

  ipcMain.handle('admin-toggle-block-user', (_event, { username, blocked }) => {
    security.assertAdminAccess(storage, appState);
    const cleanUser = security.sanitizeText(username, 60).toLowerCase();
    if (!cleanUser || cleanUser === security.ADMIN_USERNAME) {
      throw new Error('Usuário inválido para bloqueio.');
    }

    const licState = readLicenseState(storage);
    const currentSet = new Set(licState.blockedUsers || []);
    if (blocked) currentSet.add(cleanUser);
    else currentSet.delete(cleanUser);
    licState.blockedUsers = Array.from(currentSet);
    writeLicenseState(storage, licState);

    return { ok: true, username: cleanUser, blocked: Boolean(blocked) };
  });

  ipcMain.handle('admin-export-records', (_event, format = 'json') => {
    security.assertAdminAccess(storage, appState);
    const licState = readLicenseState(storage);
    const keys = licState.generatedKeys || [];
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
          activationHistory: licState.activationHistory || []
        },
        null,
        2
      )
    };
  });
}

module.exports = registerAuthAdminService;