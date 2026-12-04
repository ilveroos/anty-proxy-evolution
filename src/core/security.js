const crypto = require('crypto');
const { URL } = require('url');

const ADMIN_USERNAME = 'harry';
const ADMIN_PASSWORD_HASH = crypto.createHash('sha256').update('2305').digest('hex');

function isAdminCredentials(username, password) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  if (cleanUser !== ADMIN_USERNAME) return false;
  const passHash = crypto.createHash('sha256').update(cleanPass).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(passHash, 'hex'), Buffer.from(ADMIN_PASSWORD_HASH, 'hex'));
}

function isAuthenticatedAdminUser(user) {
  return Boolean(
    user &&
    String(user.username || '').trim().toLowerCase() === ADMIN_USERNAME &&
    user.role === 'admin' &&
    user.adminVerified === true
  );
}

function assertAdminAccess(storage, appState) {
  const session = storage.getCurrentSession();
  const user = appState.getNormalizedUser() || session?.user;
  if (!session || !isAuthenticatedAdminUser(user)) {
    throw new Error('Acesso negado: apenas o administrador autorizado pode usar este recurso.');
  }
  return user;
}

function sanitizeHttpUrl(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return '';
  const withScheme = /^https?:\/\//i.test(candidate)
    ? candidate
    : (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(candidate) ? `https://${candidate}` : '');
  if (!withScheme) return '';
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return '';
}

function sanitizeText(value, maxLen = 240) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeSafeId(rawId) {
  return String(rawId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

function parseProxy(proxyStr) {
  if (!proxyStr || !String(proxyStr).trim()) return undefined;
  let input = String(proxyStr).trim();
  const colonParts = input.split(':');
  if (!input.includes('@') && colonParts.length === 4 && /^\d+\.\d+\.\d+\.\d+$/.test(colonParts[0])) {
    const [host, port, user, pass] = colonParts;
    input = `http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  } else if (!/^https?:\/\/|^socks5h?:\/\//i.test(input)) {
    input = `http://${input}`;
  }
  const url = new URL(input);
  if (!url.hostname) throw new Error('Endereço de proxy/VPN inválido.');
  const proxyConfig = {
    server: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}`
  };
  if (url.username) proxyConfig.username = decodeURIComponent(url.username);
  if (url.password) proxyConfig.password = decodeURIComponent(url.password);
  return proxyConfig;
}

module.exports = {
  ADMIN_USERNAME,
  isAdminCredentials,
  isAuthenticatedAdminUser,
  assertAdminAccess,
  sanitizeHttpUrl,
  sanitizeText,
  sanitizeSafeId,
  parseProxy
};