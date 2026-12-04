// === src/services/translate.service.js ===
const ollamaService = require('./ollama.service');

function registerTranslateService({ ipcMain, security }) {
  ipcMain.handle('translate-text', async (_event, { text, targetLang, model }) => {
    const rawText = String(text || '').trim().slice(0, 5000);
    if (!rawText) throw new Error('Informe o texto para traduzir.');
    const lang = targetLang === 'en' ? 'Inglês (English)' : 'Português Brasileiro (PT-BR)';

    const health = await ollamaService.checkOllamaHealth();
    const chosenModel = security.sanitizeText(model, 100) || health.models?.[0]?.name;

    if (health.online && chosenModel) {
      const prompt = [
        `Traduza o texto abaixo para ${lang}.`,
        'REGRAS: Retorne apenas a tradução final, sem explicações extras. Não traduza chaves de licença (ANTY-...), URLs, caminhos de arquivos, comandos, códigos JSON ou siglas técnicas como WebRTC, SOCKS5, HTTP, DNS, SSL.',
        '',
        rawText
      ].join('\n');

      const resp = await fetch(`${health.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: chosenModel, prompt, stream: false })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.response) {
        return { ok: true, translatedText: data.response.trim(), engine: `ollama:${chosenModel}` };
      }
    }

    return {
      ok: true,
      translatedText: rawText,
      engine: 'passthrough',
      notice: 'Inicie o Ollama com um modelo instalado para tradução livre de textos; a interface já alterna nativamente entre PT-BR e EN.'
    };
  });
}

module.exports = registerTranslateService;