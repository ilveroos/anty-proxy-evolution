const { URL } = require('url');

const SUPPORTED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

/**
 * A senha administrativa nunca é validada localmente; a autenticação
 * e o papel 'admin' vêm exclusivamente da API remota autorizada.
 */
function isAdminCredentials() {
  return false;
}

function normalizeUsername(username) {
  return String(username ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .toLowerCase();
}

function isAuthenticatedAdminUser(user) {
  if (!user || typeof user !== 'object') return false;
  const normalizedName = normalizeUsername(user.username);
  return Boolean(
    normalizedName &&
    user.role === 'admin' &&
    user.adminVerified === true
  );
}

function assertAdminAccess(storage, appState) {
  const session = typeof storage?.getCurrentSession === 'function' ? storage.getCurrentSession() : null;
  const cachedUser = typeof appState?.getNormalizedUser === 'function' ? appState.getNormalizedUser() : null;
  const user = cachedUser || session?.user || null;

  if (!session || !isAuthenticatedAdminUser(user)) {
    throw new Error('Acesso negado: apenas o administrador autorizado pode executar esta ação.');
  }

  return user;
}

function sanitizeHttpUrl(rawUrl) {
  const candidate = String(rawUrl ?? '').trim();
  if (!candidate) return '';

  const hasScheme = /^https?:\/\//i.test(candidate);
  const looksLikeDomain = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:[/:?#].*)?$/.test(candidate);
  const withScheme = hasScheme ? candidate : (looksLikeDomain ? `https://${candidate}` : '');

  if (!withScheme) return '';

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }

  return '';
}

function sanitizeText(value, maxLen = 240) {
  const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) > 0 ? Number(maxLen) : 240;
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, limit);
}

function sanitizeSafeId(rawId) {
  return String(rawId ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
}

function isValidPortNumber(portValue) {
  const num = Number(portValue);
  return Number.isInteger(num) && num >= 1 && num <= 65535;
}

function parseProxy(proxyStr) {
  if (proxyStr === undefined || proxyStr === null) return undefined;
  const raw = String(proxyStr).trim();
  if (!raw) return undefined;

  let normalizedInput = raw;
  const colonSegments = raw.split(':');

  // Suporte ao formato comum ip:porta:usuario:senha
  if (
    !raw.includes('@') &&
    colonSegments.length === 4 &&
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(colonSegments[0])
  ) {
    const [host, port, user, pass] = colonSegments;
    if (!isValidPortNumber(port)) {
      throw new Error('Porta de proxy/VPN inválida.');
    }
    normalizedInput = `http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  } else if (!/^[a-zA-Z0-9+.-]+:\/\//.test(raw)) {
    normalizedInput = `http://${raw}`;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(normalizedInput);
  } catch {
    throw new Error('Endereço de proxy/VPN inválido. Use ip:porta ou protocolo://ip:porta.');
  }

  if (!SUPPORTED_PROXY_PROTOCOLS.has(parsedUrl.protocol.toLowerCase())) {
    throw new Error(`Protocolo de proxy não suportado: ${parsedUrl.protocol}`);
  }

  const hostname = String(parsedUrl.hostname || '').trim();
  if (!hostname) {
    throw new Error('Host/IP do proxy/VPN não informado.');
  }

  if (parsedUrl.port && !isValidPortNumber(parsedUrl.port)) {
    throw new Error('Porta de proxy/VPN fora do intervalo válido (1-65535).');
  }

  const portSegment = parsedUrl.port ? `:${parsedUrl.port}` : '';
  const proxyConfig = {
    server: `${parsedUrl.protocol.toLowerCase()}//${hostname}${portSegment}`
  };

  if (parsedUrl.username) {
    proxyConfig.username = decodeURIComponent(parsedUrl.username);
  }
  if (parsedUrl.password) {
    proxyConfig.password = decodeURIComponent(parsedUrl.password);
  }

  return proxyConfig;
}

module.exports = {
  normalizeUsername,
  isAdminCredentials,
  isAuthenticatedAdminUser,
  assertAdminAccess,
  sanitizeHttpUrl,
  sanitizeText,
  sanitizeSafeId,
  isValidPortNumber,
  parseProxy
};