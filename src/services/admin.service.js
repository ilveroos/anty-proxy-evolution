const crypto = require('crypto');
const licenseService = require('./license.service');

function generateFormattedKey(planId = 'PRO') {
  const prefix = String(planId || 'PRO').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'PRO';
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ANTY-${prefix}-${seg()}-${seg()}-${seg()}`;
}

function registerAdminService({ ipcMain, storage, security, appState }) {
  ipcMain.handle('admin-get-dashboard', () => {
    const plans = licenseService.readPlans(storage);
    const licState = licenseService.readLicenseState(storage);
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
    const plans = licenseService.readPlans(storage);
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

    const licState = licenseService.readLicenseState(storage);
    licState.generatedKeys = [record, ...(licState.generatedKeys || [])];
    licenseService.writeLicenseState(storage, licState);

    // Sincroniza registro com o serviço remoto caso esteja configurado
    const session = storage.getCurrentSession();
    await licenseService.callRemoteLicenseEndpoint(
      '/api/admin/keys/create',
      { action: 'admin_register_key', record },
      session?.token || ''
    );

    return { ok: true, key: newKeyCode, record };
  });

  ipcMain.handle('admin-revoke-key', async (_event, { key }) => {
    const cleanKey = security.sanitizeText(key, 64).toUpperCase();
    if (!cleanKey) throw new Error('Informe a key para revogar.');

    const licState = licenseService.readLicenseState(storage);
    licState.revokedKeys = Array.from(new Set([...(licState.revokedKeys || []), cleanKey]));
    licState.generatedKeys = (licState.generatedKeys || []).map((k) =>
      k.key === cleanKey ? { ...k, revoked: true, revokedAt: new Date().toISOString() } : k
    );
    if (licState.activeLicense?.key === cleanKey) {
      licState.activeLicense = null;
    }
    licenseService.writeLicenseState(storage, licState);

    const session = storage.getCurrentSession();
    await licenseService.callRemoteLicenseEndpoint(
      '/api/admin/keys/revoke',
      { action: 'admin_revoke_key', key: cleanKey },
      session?.token || ''
    );

    return { ok: true, key: cleanKey };
  });

  ipcMain.handle('admin-toggle-block-user', (_event, { username, blocked }) => {
    const cleanUser = security.sanitizeText(username, 60).toLowerCase();
    if (!cleanUser) throw new Error('Usuário inválido.');

    const licState = licenseService.readLicenseState(storage);
    const currentSet = new Set(licState.blockedUsers || []);
    if (blocked) currentSet.add(cleanUser);
    else currentSet.delete(cleanUser);
    licState.blockedUsers = Array.from(currentSet);
    licenseService.writeLicenseState(storage, licState);

    return { ok: true, username: cleanUser, blocked: Boolean(blocked) };
  });

  ipcMain.handle('admin-export-records', (_event, format = 'json') => {
    const licState = licenseService.readLicenseState(storage);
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

module.exports = registerAdminService;