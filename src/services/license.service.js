const crypto = require('crypto');

const REMOTE_API_URL =
  process.env.ANTY_REMOTE_API_URL ||
  process.env.ANTIDETECT_API_URL ||
  '';

function getMachineFingerprint() {
  const raw = `${process.env.COMPUTERNAME || 'WIN'}:${process.env.USERNAME || 'USER'}:${process.arch}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

async function callRemoteLicenseEndpoint(routePath, payload, token = '') {
  if (!REMOTE_API_URL) {
    return { ok: false, offline: true, error: 'Serviço remoto de licenças não configurado (ANTY_REMOTE_API_URL).' };
  }

  const baseUrl = REMOTE_API_URL.replace(/\/+$/, '');
  const targetUrl = baseUrl.endsWith('.php') ? baseUrl : `${baseUrl}${routePath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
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
      return { ok: false, error: `Resposta inválida do servidor remoto (HTTP ${resp.status}).` };
    }
    return data;
  } catch (err) {
    return { ok: false, offline: true, error: err.message || 'Falha de rede ao consultar servidor remoto.' };
  } finally {
    clearTimeout(timer);
  }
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

function applyLicenseToUser(storage, appState, rawUser) {
  if (!rawUser) return null;
  const status = evaluateLicenseStatus(storage, rawUser);
  if (status.valid && status.license) {
    const lic = status.license;
    const isLifetime = lic.planId === 'lifetime' || !lic.expiresAt;
    const normalized = {
      ...rawUser,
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

function registerLicenseService({ ipcMain, storage, security, appState, DISCORD_INVITE_URL }) {
  ipcMain.handle('auth-get-session', async () => {
    const session = storage.getCurrentSession();
    if (!session || !session.user) {
      return { authenticated: false, user: null, discordInvite: DISCORD_INVITE_URL, remoteConfigured: Boolean(REMOTE_API_URL) };
    }
    const user = applyLicenseToUser(storage, appState, session.user);
    return {
      authenticated: true,
      user,
      discordInvite: DISCORD_INVITE_URL,
      remoteConfigured: Boolean(REMOTE_API_URL)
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

    if (REMOTE_API_URL) {
      const remoteRes = await callRemoteLicenseEndpoint('/api/auth/login', {
        action: 'login',
        username: cleanUser,
        password: cleanPass,
        deviceId: getMachineFingerprint()
      });
      if (remoteRes.ok && remoteRes.user) {
        const normalized = applyLicenseToUser(storage, appState, remoteRes.user);
        storage.saveSession({ token: remoteRes.token || 'remote_session', user: normalized });
        return { ok: true, user: normalized };
      }
      if (!remoteRes.offline) {
        return { ok: false, error: remoteRes.error || 'Credenciais inválidas.' };
      }
    }

    // Autenticação local para operação offline
    const users = storage.readJsonSafe(storage.LOCAL_USERS_PATH, []);
    const found = users.find((u) => u.username.toLowerCase() === cleanUser.toLowerCase());
    if (!found) {
      return { ok: false, error: 'Usuário não encontrado localmente. Crie uma conta ou conecte-se ao serviço remoto.' };
    }
    const cryptoNode = require('crypto');
    const derived = cryptoNode.scryptSync(cleanPass, found.salt, 64).toString('hex');
    if (derived !== found.passwordHash) {
      return { ok: false, error: 'Senha incorreta.' };
    }

    const userObj = {
      id: found.id,
      username: found.username,
      role: found.role || 'user',
      plan: found.plan || 'trial',
      max_profiles: found.max_profiles || 5,
      max_concurrent: found.max_concurrent || 1
    };
    const normalized = applyLicenseToUser(storage, appState, userObj);
    storage.saveSession({ token: `local_${cryptoNode.randomBytes(16).toString('hex')}`, user: normalized });
    return { ok: true, user: normalized, offlineMode: true };
  });

  ipcMain.handle('auth-register', async (_event, { username, password }) => {
    const cleanUser = security.sanitizeText(username, 60);
    const cleanPass = String(password || '');
    if (cleanUser.length < 3 || cleanPass.length < 4) {
      return { ok: false, error: 'Usuário (mín. 3 caracteres) e senha (mín. 4 caracteres) são obrigatórios.' };
    }

    if (REMOTE_API_URL) {
      const remoteRes = await callRemoteLicenseEndpoint('/api/auth/register', {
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
    return { ok: true, message: 'Conta criada com sucesso no plano Teste/Gratuito.' };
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
    if (!normalizedKey) {
      return { ok: false, error: 'Informe uma chave de licença válida.' };
    }

    const licState = readLicenseState(storage);
    if (Array.isArray(licState.revokedKeys) && licState.revokedKeys.includes(normalizedKey)) {
      return { ok: false, error: 'Esta chave foi revogada.' };
    }

    const deviceId = getMachineFingerprint();

    // 1. Validação prioritária no serviço remoto 24/7 (Cloudflare Worker / D1 ou equivalente)
    if (REMOTE_API_URL) {
      const remoteRes = await callRemoteLicenseEndpoint(
        '/api/license/activate',
        {
          action: 'redeem_key',
          key: normalizedKey,
          username: user.username,
          deviceId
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
          deviceId,
          remoteSignature: remoteRes.license.signature || ''
        };
        licRecord.integrityHash = computeLocalIntegrityHash(licRecord);

        licState.activeLicense = licRecord;
        licState.lastRemoteSyncAt = new Date().toISOString();
        licState.activationHistory = [
          { key: normalizedKey, username: user.username, planId: licRecord.planId, activatedAt: licRecord.activatedAt, source: 'remote' },
          ...(licState.activationHistory || [])
        ].slice(0, 200);
        writeLicenseState(storage, licState);

        const updatedUser = applyLicenseToUser(storage, appState, user);
        storage.saveSession({ ...session, user: updatedUser });
        return { ok: true, message: 'Licença validada e ativada com sucesso!', user: updatedUser };
      }

      if (!remoteRes.offline) {
        return { ok: false, error: remoteRes.error || 'Chave inválida, expirada, já utilizada ou revogada.' };
      }
    }

    // 2. Validação local contra chaves emitidas pelo painel administrativo local (quando sem backend remoto configurado)
    const localIssued = (licState.generatedKeys || []).find((k) => k.key === normalizedKey);
    if (!localIssued) {
      return {
        ok: false,
        error: REMOTE_API_URL
          ? 'Sem conexão com o servidor de licenças para validar esta chave.'
          : 'Chave não encontrada. Configure ANTY_REMOTE_API_URL para validação remota 24/7.'
      };
    }

    if (localIssued.revoked) return { ok: false, error: 'Esta chave foi revogada.' };
    if (localIssued.keyExpiresAt && Date.now() > Date.parse(localIssued.keyExpiresAt)) {
      return { ok: false, error: 'Prazo de resgate desta chave expirou.' };
    }
    const maxActivations = Number(localIssued.maxActivations) || 1;
    const usedCount = Number(localIssued.activationsUsed) || 0;
    if (usedCount >= maxActivations) {
      return { ok: false, error: 'Esta chave já atingiu o limite máximo de ativações.' };
    }

    const plans = readPlans(storage);
    const plan = plans.find((p) => p.id === localIssued.planId) || plans[0];
    const durationDays = localIssued.durationDays !== undefined ? localIssued.durationDays : plan.durationDays;
    const expiresAt = durationDays ? new Date(Date.now() + Number(durationDays) * 86400000).toISOString() : null;

    localIssued.activationsUsed = usedCount + 1;
    localIssued.lastActivatedBy = user.username;
    localIssued.lastActivatedAt = new Date().toISOString();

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
      { key: normalizedKey, username: user.username, planId: plan.id, activatedAt: licRecord.activatedAt, source: 'local_registry' },
      ...(licState.activationHistory || [])
    ].slice(0, 200);
    writeLicenseState(storage, licState);

    const updatedUser = applyLicenseToUser(storage, appState, user);
    storage.saveSession({ ...session, user: updatedUser });
    return { ok: true, message: `Plano ${plan.name} ativado com sucesso!`, user: updatedUser };
  });

  ipcMain.handle('license-sync-status', async () => {
    const session = storage.getCurrentSession();
    const user = appState.getNormalizedUser() || session?.user;
    if (!session || !user) return { ok: false, error: 'Não autenticado.' };

    const licState = readLicenseState(storage);
    if (REMOTE_API_URL && licState.activeLicense?.key) {
      const remoteRes = await callRemoteLicenseEndpoint(
        '/api/license/verify',
        {
          action: 'verify_license',
          key: licState.activeLicense.key,
          username: user.username,
          deviceId: getMachineFingerprint()
        },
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

    const updatedUser = applyLicenseToUser(storage, appState, user);
    return { ok: true, user: updatedUser, evaluation: evaluateLicenseStatus(storage, updatedUser) };
  });
}

module.exports = registerLicenseService;
module.exports.readPlans = readPlans;
module.exports.readLicenseState = readLicenseState;
module.exports.writeLicenseState = writeLicenseState;
module.exports.callRemoteLicenseEndpoint = callRemoteLicenseEndpoint;