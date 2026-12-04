/* ==========================================================================
   ANTY PROXY — EVOLUTION | LOCAL PRE-TRAINED AI BOT (local-bot.service.js)
   ========================================================================== */

const KNOWLEDGE_BASE = [
  {
    id: 'profiles',
    keywords: ['perfil', 'perfis', 'profile', 'isolado', 'clonar', 'cookie', 'cookies', 'sessao', 'sessão'],
    answer:
      'Para criar um perfil isolado, vá em **Perfis > + Novo Perfil**, defina o nome, escolha o navegador detectado ou selecione o `.exe`, configure URL inicial, timezone/locale e salve. Cada perfil mantém diretório próprio e salva cookies ao fechar.'
  },
  {
    id: 'browsers',
    keywords: ['navegador', 'chrome', 'firefox', 'edge', 'brave', 'opera', 'tor', 'exe', 'caminho'],
    answer:
      'O app detecta navegadores instalados no Windows automaticamente e também aceita escolher o executável `.exe` manualmente. Para o Tor Browser, selecione o `firefox.exe` dentro da pasta do Tor Browser.'
  },
  {
    id: 'proxy_vpn',
    keywords: ['proxy', 'vpn', 'socks5', 'http', 'ping', 'latencia', 'latência', 'ip', 'rede'],
    answer:
      'Em **VPN & Proxy**, você pode usar nós gratuitos (clique em **Atualizar Pool Grátis** para testar e listar nós ativos), adicionar seu próprio proxy/VPN no formato `http://ip:porta` ou `socks5://ip:porta` e clicar em **Ping** antes de abrir o perfil.'
  },
  {
    id: 'keys_plans',
    keywords: ['key', 'chave', 'plano', 'planos', 'ativar', 'licenca', 'licença', 'vitalicio', 'vitalício'],
    answer:
      'Para ativar uma licença, abra **Planos & KEY**, cole a chave recebida (`ANTY-...`) e clique em **Ativar KEY**. Se estiver usando o Cloudflare Worker, a ativação sincroniza com o endpoint remoto configurado.'
  },
  {
    id: 'admin',
    keywords: ['admin', 'administracao', 'administração', 'harry', '2305', 'revogar', 'bloquear'],
    answer:
      'As funções administrativas (gerar/revogar KEYs, bloquear usuários, exportar registros e gerenciar mensagens de suporte) são restritas ao administrador autenticado.'
  },
  {
    id: 'ollama_errors',
    keywords: ['ollama', 'abort', 'timeout', 'tempo limite', 'modelo', '11434', 'gpu', '404'],
    answer:
      'Se o Ollama estiver offline ou lento: 1) confira se o serviço do Ollama está rodando em `http://127.0.0.1:11434`; 2) teste um modelo menor (como `gemma2:2b` ou `llama3.2:1b`); 3) se o Wrangler retornar `404 Not Found`, verifique se as rotas `/api/...` estão publicadas no seu Worker.'
  },
  {
    id: 'translate',
    keywords: ['traduzir', 'tradutor', 'ingles', 'inglês', 'portugues', 'português', 'en', 'pt'],
    answer:
      'Use a aba **Tradutor** para converter textos entre Português (PT-BR) e Inglês (EN), ou clique no botão **PT-BR / EN** na barra superior para alternar o idioma da interface.'
  }
];

function generateLocalBotReply(promptText) {
  const clean = String(promptText || '').trim();
  const lower = clean.toLowerCase();

  if (!lower) {
    return 'Digite sua dúvida sobre perfis, navegadores, VPN/Proxy, KEYs, suporte ou erros do sistema.';
  }

  let bestMatch = null;
  let bestScore = 0;

  for (const item of KNOWLEDGE_BASE) {
    let score = 0;
    for (const kw of item.keywords) {
      if (lower.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = item;
    }
  }

  if (bestMatch && bestScore > 0) {
    return `[Bot Local] ${bestMatch.answer}`;
  }

  return (
    `[Bot Local] Recebi sua mensagem sobre "${clean.slice(0, 120)}". ` +
    'Posso ajudar com: criação de perfis isolados, escolha de navegadores (.exe), teste de VPN/Proxy, ativação de KEYs, chat de suporte ou resolução de timeouts/404.'
  );
}

module.exports = {
  generateLocalBotReply
};