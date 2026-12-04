/* ==========================================================================
   ANTY PROXY — EVOLUTION | OLLAMA LOCAL SERVICE (src/services/ollama.service.js)
   ========================================================================== */

const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const HEALTH_TIMEOUT_MS = 4500;
const CHAT_TIMEOUT_MS = 120000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_MODEL_NAME_LENGTH = 100;

const SYSTEM_PROMPT = [
  'Você é o assistente técnico integrado do Anty Proxy — Evolution.',
  'Ajude o usuário a configurar perfis isolados, escolher navegadores instalados (Chrome, Firefox, Edge, Brave, Opera, Opera GX, Tor Browser), configurar proxies/VPN, entender os planos e licenças, resolver erros comuns e traduzir textos entre Português (Brasil) e Inglês.',
  'Responda de forma objetiva, clara e prática. Não invente recursos inexistentes.'
].join(' ');

function resolveOllamaBaseUrl() {
  const raw = String(process.env.OLLAMA_HOST || DEFAULT_OLLAMA_BASE_URL).trim();
  return raw.replace(/\/+$/, '') || DEFAULT_OLLAMA_BASE_URL;
}

function normalizeModelEntry(rawModel) {
  const name = typeof rawModel?.name === 'string' ? rawModel.name.trim() : '';
  return {
    name,
    size: Number(rawModel?.size) || 0,
    modifiedAt: rawModel?.modified_at || null,
    digest: typeof rawModel?.digest === 'string' ? rawModel.digest : null
  };
}

function sanitizeChatMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    throw new Error('Envie pelo menos uma mensagem para conversar com o assistente.');
  }

  const normalized = rawMessages
    .slice(-MAX_HISTORY_MESSAGES)
    .map((entry) => {
      const role = entry?.role === 'assistant' ? 'assistant' : 'user';
      const content = typeof entry?.content === 'string' ? entry.content.trim() : '';
      return {
        role,
        content: content.slice(0, MAX_MESSAGE_LENGTH)
      };
    })
    .filter((entry) => entry.content.length > 0);

  if (normalized.length === 0) {
    throw new Error('A mensagem enviada está vazia.');
  }

  return normalized;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    const rawText = await response.text().catch(() => '');
    let parsedJson = null;
    if (rawText) {
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        parsedJson = null;
      }
    }

    return {
      ok: response.ok,
      status: response.status,
      json: parsedJson,
      rawText
    };
  } finally {
    clearTimeout(timer);
  }
}

async function checkOllamaHealth() {
  const baseUrl = resolveOllamaBaseUrl();
  const tagsUrl = `${baseUrl}/api/tags`;

  try {
    const res = await fetchJsonWithTimeout(tagsUrl, { method: 'GET' }, HEALTH_TIMEOUT_MS);

    if (!res.ok) {
      return {
        online: false,
        baseUrl,
        models: [],
        canGenerate: false,
        error: res.json?.error || `O serviço do Ollama respondeu com HTTP ${res.status}.`
      };
    }

    const rawModels = Array.isArray(res.json?.models) ? res.json.models : [];
    const models = rawModels
      .map(normalizeModelEntry)
      .filter((m) => m.name.length > 0);

    return {
      online: true,
      baseUrl,
      models,
      canGenerate: models.length > 0,
      error: models.length === 0 ? 'Ollama online, mas nenhum modelo foi encontrado em /api/tags.' : null
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      online: false,
      baseUrl,
      models: [],
      canGenerate: false,
      error: isTimeout
        ? `Tempo esgotado ao verificar o Ollama em ${baseUrl}.`
        : (err?.message || 'Não foi possível conectar ao serviço local do Ollama.')
    };
  }
}

async function sendOllamaChat({ model, messages }, security) {
  const cleanModel = security.sanitizeText(model, MAX_MODEL_NAME_LENGTH);
  if (!cleanModel) {
    throw new Error('Selecione um modelo instalado no Ollama antes de enviar.');
  }

  const sanitizedHistory = sanitizeChatMessages(messages);
  const baseUrl = resolveOllamaBaseUrl();
  const chatUrl = `${baseUrl}/api/chat`;

  const payload = {
    model: cleanModel,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...sanitizedHistory
    ],
    stream: false
  };

  try {
    const res = await fetchJsonWithTimeout(
      chatUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      },
      CHAT_TIMEOUT_MS
    );

    if (!res.ok) {
      const apiError = res.json?.error || `Falha no Ollama (HTTP ${res.status}).`;
      throw new Error(apiError);
    }

    const assistantReply = typeof res.json?.message?.content === 'string'
      ? res.json.message.content.trim()
      : '';

    if (!assistantReply) {
      throw new Error('O Ollama retornou uma resposta vazia para este modelo.');
    }

    return {
      ok: true,
      model: cleanModel,
      content: assistantReply
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(
        'A geração da resposta excedeu o tempo limite. Verifique se o Ollama está em execução ou tente um modelo mais leve.'
      );
    }
    if (err?.code === 'ECONNREFUSED' || /fetch failed|ECONNREFUSED/i.test(String(err?.message || ''))) {
      throw new Error(
        `Ollama offline em ${baseUrl}. Inicie o serviço do Ollama para usar o assistente.`
      );
    }
    throw err;
  }
}

function registerOllamaService({ ipcMain, security }) {
  ipcMain.handle('ollama-health', async () => {
    return await checkOllamaHealth();
  });

  ipcMain.handle('ollama-chat', async (_event, payload) => {
    return await sendOllamaChat(payload || {}, security);
  });
}

module.exports = registerOllamaService;
module.exports.checkOllamaHealth = checkOllamaHealth;
module.exports.sendOllamaChat = sendOllamaChat;