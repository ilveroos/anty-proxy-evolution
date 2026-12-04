/* ==========================================================================
   ANTY PROXY — EVOLUTION | NETWORK, PROXY & FREE POOL SERVICE
   ========================================================================== */

const net = require('net');
const http = require('http');
const { URL } = require('url');

const SUPPORTED_PROTOCOLS = new Set(['http', 'https', 'socks5']);
const TCP_TIMEOUT_MS = 4000;
const CONNECT_TIMEOUT_MS = 5000;
const FETCH_TIMEOUT_MS = 6500;
const MAX_CANDIDATES = 40;
const MAX_VERIFIED_FREE_NODES = 8;

const FREE_PROXY_SOURCES = [
  {
    id: 'proxyscrape_v4_http',
    url: 'https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=http&proxy_format=protocolipport&format=text&timeout=4000',
    defaultProtocol: 'http'
  },
  {
    id: 'proxyscrape_cdn_http',
    url: 'https://cdn.jsdelivr.net/gh/proxyscrape/free-proxy-list@main/proxies/protocols/http/data.txt',
    defaultProtocol: 'http'
  },
  {
    id: 'proxifly_cdn_socks5',
    url: 'https://cdn.jsdelivr.net/gh/proxifly/free-proxy-list@main/proxies/protocols/socks5/data.txt',
    defaultProtocol: 'socks5'
  }
];

const INITIAL_FREE_NODES = [
  {
    id: 'seed_http_167_99_8_113_8013',
    type: 'PROXY',
    country: 'US',
    label: 'US HTTP Node #01',
    protocol: 'http',
    host: '167.99.8.113',
    port: 8013,
    username: '',
    password: '',
    source: 'free',
    verified: false,
    latencyMs: null
  },
  {
    id: 'seed_socks5_88_198_69_51_1082',
    type: 'PROXY',
    country: 'DE',
    label: 'DE SOCKS5 Node #02',
    protocol: 'socks5',
    host: '88.198.69.51',
    port: 1082,
    username: '',
    password: '',
    source: 'free',
    verified: false,
    latencyMs: null
  },
  {
    id: 'seed_socks5_5_255_117_250_1080',
    type: 'PROXY',
    country: 'NL',
    label: 'NL SOCKS5 Node #03',
    protocol: 'socks5',
    host: '5.255.117.250',
    port: 1080,
    username: '',
    password: '',
    source: 'free',
    verified: false,
    latencyMs: null
  },
  {
    id: 'seed_socks5_216_105_143_146_4145',
    type: 'PROXY',
    country: 'US',
    label: 'US SOCKS5 Node #04',
    protocol: 'socks5',
    host: '216.105.143.146',
    port: 4145,
    username: '',
    password: '',
    source: 'free',
    verified: false,
    latencyMs: null
  }
];

let cachedFreeNodes = INITIAL_FREE_NODES.map((n) => ({ ...n }));

function normalizeProtocol(proto) {
  const clean = String(proto || 'http').toLowerCase().trim();
  return SUPPORTED_PROTOCOLS.has(clean) ? clean : 'http';
}

function isValidIpv4(host) {
  const parts = String(host || '').trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((octet) => {
    if (!/^\d{1,3}$/.test(octet)) return false;
    const n = Number(octet);
    return n >= 0 && n <= 255;
  });
}

function isValidPort(port) {
  const num = Number(port);
  return Number.isInteger(num) && num >= 1 && num <= 65535;
}

function formatNodeProxyString(node) {
  const proto = normalizeProtocol(node?.protocol);
  const host = String(node?.host || '').trim();
  const port = Number(node?.port);
  const user = String(node?.username || '').trim();
  const pass = String(node?.password || '');

  const auth = user
    ? `${encodeURIComponent(user)}:${encodeURIComponent(pass)}@`
    : '';

  return `${proto}://${auth}${host}:${port}`;
}

function testTcpSocket(host, port, timeoutMs = TCP_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const socket = new net.Socket();
    let finished = false;

    const done = (ok, error = '') => {
      if (finished) return;
      finished = true;
      try {
        socket.destroy();
      } catch {}
      resolve({
        ok,
        latencyMs: ok ? Math.max(1, Date.now() - startedAt) : null,
        mode: 'tcp',
        error
      });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false, 'Tempo limite excedido na conexão TCP'));
    socket.once('error', (err) => done(false, err?.message || 'Erro de conexão TCP'));
    socket.connect(Number(port), host);
  });
}

function testHttpConnectTunnel(host, port, targetHost = 'example.com', targetPort = 80, timeoutMs = CONNECT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;

    const done = (ok, error = '') => {
      if (settled) return;
      settled = true;
      resolve({
        ok,
        latencyMs: ok ? Math.max(1, Date.now() - startedAt) : null,
        mode: 'http-connect',
        error
      });
    };

    const req = http.request({
      host,
      port: Number(port),
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      timeout: timeoutMs
    });

    req.on('connect', (_res, socket) => {
      try {
        socket.end();
      } catch {}
      done(true);
    });

    req.on('timeout', () => {
      try {
        req.destroy();
      } catch {}
      done(false, 'Tempo limite excedido no túnel HTTP CONNECT');
    });

    req.on('error', (err) => {
      done(false, err?.message || 'Falha no túnel HTTP CONNECT');
    });

    req.end();
  });
}

async function verifyProxyEndpoint(proxyString) {
  const parsedUrl = new URL(proxyString);
  const host = parsedUrl.hostname;
  const port = Number(parsedUrl.port) || (parsedUrl.protocol === 'https:' ? 443 : 80);
  const proto = parsedUrl.protocol.replace(':', '').toLowerCase();

  if (proto === 'http' || proto === 'https') {
    const tunnelResult = await testHttpConnectTunnel(host, port, 'example.com', 80, CONNECT_TIMEOUT_MS);
    if (tunnelResult.ok) {
      return tunnelResult;
    }
  }

  return await testTcpSocket(host, port, TCP_TIMEOUT_MS);
}

async function fetchSourceText(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return '';
    return await resp.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function parseProxyLine(line, fallbackProtocol) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return null;

  let protocol = normalizeProtocol(fallbackProtocol);
  let hostPort = trimmed;

  if (trimmed.includes('://')) {
    const parts = trimmed.split('://');
    protocol = normalizeProtocol(parts[0]);
    hostPort = parts[1] || '';
  }

  const match = hostPort.match(/^([^:]+):(\d{2,5})$/);
  if (!match) return null;

  const host = match[1].trim();
  const port = Number(match[2]);

  if (!isValidIpv4(host) || !isValidPort(port)) {
    return null;
  }

  return { protocol, host, port };
}

async function collectFreeProxyCandidates() {
  const candidates = [];
  const seenEndpoints = new Set();

  for (const source of FREE_PROXY_SOURCES) {
    const text = await fetchSourceText(source.url, FETCH_TIMEOUT_MS);
    if (!text) continue;

    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const parsed = parseProxyLine(line, source.defaultProtocol);
      if (!parsed) continue;

      const uniqueKey = `${parsed.protocol}://${parsed.host}:${parsed.port}`;
      if (seenEndpoints.has(uniqueKey)) continue;
      seenEndpoints.add(uniqueKey);

      candidates.push({
        id: `free_${parsed.protocol}_${parsed.host.replace(/\./g, '_')}_${parsed.port}`,
        type: 'PROXY',
        country: 'AUTO',
        label: `${parsed.protocol.toUpperCase()} ${parsed.host}:${parsed.port}`,
        protocol: parsed.protocol,
        host: parsed.host,
        port: parsed.port,
        username: '',
        password: '',
        source: 'free',
        verified: false,
        latencyMs: null
      });

      if (candidates.length >= MAX_CANDIDATES) {
        return candidates;
      }
    }
  }

  return candidates;
}

function getActiveUser(storage, appState) {
  return appState?.getNormalizedUser?.() || storage?.getCurrentSession?.()?.user || null;
}

function registerNetworkService({ ipcMain, storage, security, appState }) {
  ipcMain.handle('network-get-nodes', () => {
    const user = getActiveUser(storage, appState);
    const savedExternal = storage.readJsonSafe(storage.NETWORK_NODES_PATH, []);

    const external = (Array.isArray(savedExternal) ? savedExternal : [])
      .filter((node) => !user || !node.ownerUsername || node.ownerUsername === user.username)
      .map((node) => ({
        ...node,
        proxyString: formatNodeProxyString(node)
      }));

    const free = cachedFreeNodes.map((node) => ({
      ...node,
      proxyString: formatNodeProxyString(node)
    }));

    return { free, external };
  });

  ipcMain.handle('network-save-external', (_event, nodeData) => {
    const user = getActiveUser(storage, appState);
    const host = security.sanitizeText(nodeData?.host, 120);
    const port = Number(nodeData?.port);

    if (!host || !isValidPort(port)) {
      throw new Error('Informe um Host/IP válido e uma Porta entre 1 e 65535.');
    }

    const savedExternal = storage.readJsonSafe(storage.NETWORK_NODES_PATH, []);
    const list = Array.isArray(savedExternal) ? savedExternal : [];
    const protocol = normalizeProtocol(nodeData?.protocol);
    const country = security.sanitizeText(nodeData?.country || 'EXT', 6).toUpperCase() || 'EXT';
    const label = security.sanitizeText(nodeData?.label || `${host}:${port}`, 80) || `${host}:${port}`;

    const createdNode = {
      id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ownerUsername: user?.username || 'local',
      type: nodeData?.type === 'VPN' ? 'VPN' : 'PROXY',
      country,
      label,
      protocol,
      host,
      port,
      username: security.sanitizeText(nodeData?.username || '', 80),
      password: security.sanitizeText(nodeData?.password || '', 80),
      source: 'external',
      verified: false,
      latencyMs: null,
      createdAt: new Date().toISOString()
    };

    list.push(createdNode);
    storage.writeAtomic(storage.NETWORK_NODES_PATH, JSON.stringify(list, null, 2));

    return {
      ...createdNode,
      proxyString: formatNodeProxyString(createdNode)
    };
  });

  ipcMain.handle('network-delete-external', (_event, rawId) => {
    const safeId = security.sanitizeSafeId(rawId);
    const savedExternal = storage.readJsonSafe(storage.NETWORK_NODES_PATH, []);
    const list = Array.isArray(savedExternal) ? savedExternal : [];
    const filtered = list.filter((node) => node.id !== safeId);
    storage.writeAtomic(storage.NETWORK_NODES_PATH, JSON.stringify(filtered, null, 2));
    return { ok: true, id: safeId };
  });

  ipcMain.handle('network-test-latency', async (_event, rawProxyInput) => {
    const parsedProxy = security.parseProxy(rawProxyInput);
    if (!parsedProxy || !parsedProxy.server) {
      throw new Error('Endereço de proxy/VPN inválido. Use formato ip:porta ou protocolo://ip:porta.');
    }

    const checkResult = await verifyProxyEndpoint(parsedProxy.server);
    return {
      ok: checkResult.ok,
      server: parsedProxy.server,
      latencyMs: checkResult.latencyMs,
      mode: checkResult.mode,
      error: checkResult.error || ''
    };
  });

  ipcMain.handle('network-refresh-free', async () => {
    const candidates = await collectFreeProxyCandidates();
    const verifiedNodes = [];

    for (const candidate of candidates) {
      const proxyStr = formatNodeProxyString(candidate);
      const check = await verifyProxyEndpoint(proxyStr);
      if (check.ok) {
        verifiedNodes.push({
          ...candidate,
          verified: true,
          latencyMs: check.latencyMs
        });
      }
      if (verifiedNodes.length >= MAX_VERIFIED_FREE_NODES) {
        break;
      }
    }

    if (verifiedNodes.length > 0) {
      cachedFreeNodes = verifiedNodes;
    }

    return cachedFreeNodes.map((node) => ({
      ...node,
      proxyString: formatNodeProxyString(node)
    }));
  });
}

module.exports = registerNetworkService;