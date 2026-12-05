/* ==========================================================================
   ANTY PROXY — EVOLUTION | RENDERER CONTROLLER (renderer/app.js)
   ========================================================================== */

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

const api = window.antyAPI;

// Lista exata de SVGs presentes em ./icons/
const AVAILABLE_SVG_ICONS = new Set([
  'chrome.svg',
  'cookie.svg',
  'discord.svg',
  'facebook.svg',
  'files.svg',
  'github.svg',
  'google.svg',
  'instagram.svg',
  'menu.svg',
  'netflix.svg',
  'pasta.svg',
  'perfil.svg',
  'play.svg',
  'recarregar.svg',
  'sair.svg',
  'shild_check.svg',
  'suporte.svg',
  'tiktok.svg',
  'upload.svg',
  'user.svg',
  'whatsapp.svg'
]);

const BRAND_KEYWORDS = [
  { icon: 'google.svg', terms: ['google', 'youtube', 'gmail', 'drive'] },
  { icon: 'facebook.svg', terms: ['facebook', 'meta', 'fb.com'] },
  { icon: 'instagram.svg', terms: ['instagram', 'ig.com'] },
  { icon: 'tiktok.svg', terms: ['tiktok'] },
  { icon: 'discord.svg', terms: ['discord'] },
  { icon: 'whatsapp.svg', terms: ['whatsapp', 'wa.me'] },
  { icon: 'github.svg', terms: ['github'] },
  { icon: 'netflix.svg', terms: ['netflix'] }
];

const state = {
  lang: 'pt-BR',
  authMode: 'login',
  user: null,
  profiles: [],
  browsers: [],
  networkNodes: { free: [], external: [] },
  plans: [],
  runningIds: new Set(),
  searchQuery: '',
  ollamaMessages: [],
  ollamaSending: false,
  supportOpen: false
};

function resolveAssetSrc(rawPath) {
  const clean = String(rawPath || '').trim();
  if (!clean) return '';
  if (/^(https?:|data:|file:)/i.test(clean)) return clean;
  try {
    return new URL(clean, window.location.href).href;
  } catch {
    return clean;
  }
}

function setIconElementSrc(imgEl, rawPath) {
  if (!imgEl) return;
  const src = resolveAssetSrc(rawPath);
  if (!src) return;

  imgEl.classList.remove('icon-missing');
  imgEl.onerror = () => {
    imgEl.onerror = null;
    imgEl.classList.add('icon-missing');
  };
  imgEl.src = src;
}

function hydrateAssets() {
  document.querySelectorAll('img[data-icon-src]').forEach((img) => {
    setIconElementSrc(img, img.getAttribute('data-icon-src'));
  });

  const wallpaper = document.querySelector('[data-bg-src]');
  if (wallpaper) {
    const bgSrc = resolveAssetSrc(wallpaper.getAttribute('data-bg-src'));
    if (bgSrc) {
      wallpaper.style.backgroundImage = `url("${bgSrc.replace(/"/g, '%22')}")`;
    }
  }
}

const el = {
  bootSplash: document.getElementById('bootSplash'),
  bootStatus: document.getElementById('bootStatus'),
  bootProgressBar: document.getElementById('bootProgressBar'),
  btnToggleSidebar: document.getElementById('btnToggleSidebar'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  btnLangToggle: document.getElementById('btnLangToggle'),
  btnMin: document.getElementById('btnMin'),
  btnMax: document.getElementById('btnMax'),
  btnClose: document.getElementById('btnClose'),
  sessionBadge: document.getElementById('sessionBadge'),
  runningIndicator: document.getElementById('runningIndicator'),
  runningCountText: document.getElementById('runningCountText'),

  authView: document.getElementById('authView'),
  tabLogin: document.getElementById('tabLogin'),
  tabRegister: document.getElementById('tabRegister'),
  authForm: document.getElementById('authForm'),
  authUsername: document.getElementById('authUsername'),
  authPassword: document.getElementById('authPassword'),
  registerWhatsappField: document.getElementById('registerWhatsappField'),
  authWhatsapp: document.getElementById('authWhatsapp'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  authFeedback: document.getElementById('authFeedback'),

  appShell: document.getElementById('appShell'),
  sidebarUsername: document.getElementById('sidebarUsername'),
  sidebarPlan: document.getElementById('sidebarPlan'),
  sidebarUsage: document.getElementById('sidebarUsage'),
  btnLogout: document.getElementById('btnLogout'),
  navAdminBtn: document.getElementById('navAdminBtn'),
  navItems: Array.from(document.querySelectorAll('.nav-item')),
  pages: Array.from(document.querySelectorAll('.page')),
  globalFeedback: document.getElementById('globalFeedback'),

  profileSearch: document.getElementById('profileSearch'),
  btnCloseAll: document.getElementById('btnCloseAll'),
  btnOpenNewProfile: document.getElementById('btnOpenNewProfile'),
  profileEditorPanel: document.getElementById('profileEditorPanel'),
  profileEditorTitle: document.getElementById('profileEditorTitle'),
  editorBrandImg: document.getElementById('editorBrandImg'),
  editorBrandLabel: document.getElementById('editorBrandLabel'),
  profBrandSelect: document.getElementById('profBrandSelect'),
  profileForm: document.getElementById('profileForm'),
  btnCancelProfile: document.getElementById('btnCancelProfile'),
  profId: document.getElementById('profId'),
  profName: document.getElementById('profName'),
  profBrowserSelect: document.getElementById('profBrowserSelect'),
  profExecutablePath: document.getElementById('profExecutablePath'),
  btnPickBrowserExe: document.getElementById('btnPickBrowserExe'),
  profStartUrl: document.getElementById('profStartUrl'),
  profProxy: document.getElementById('profProxy'),
  profSavedNodeSelect: document.getElementById('profSavedNodeSelect'),
  profTimezone: document.getElementById('profTimezone'),
  profLocale: document.getElementById('profLocale'),
  profWidth: document.getElementById('profWidth'),
  profHeight: document.getElementById('profHeight'),
  profWebrtc: document.getElementById('profWebrtc'),
  profUserAgent: document.getElementById('profUserAgent'),
  profNotes: document.getElementById('profNotes'),
  profCookies: document.getElementById('profCookies'),
  profIgnoreHttps: document.getElementById('profIgnoreHttps'),
  profCanvasNoise: document.getElementById('profCanvasNoise'),
  profilesGrid: document.getElementById('profilesGrid'),

  btnRefreshFreeNodes: document.getElementById('btnRefreshFreeNodes'),
  externalNodeForm: document.getElementById('externalNodeForm'),
  extNodeLabel: document.getElementById('extNodeLabel'),
  extNodeType: document.getElementById('extNodeType'),
  extNodeProto: document.getElementById('extNodeProto'),
  extNodeCountry: document.getElementById('extNodeCountry'),
  extNodeHost: document.getElementById('extNodeHost'),
  extNodePort: document.getElementById('extNodePort'),
  extNodeUser: document.getElementById('extNodeUser'),
  extNodePass: document.getElementById('extNodePass'),
  quickTestInput: document.getElementById('quickTestInput'),
  btnQuickTest: document.getElementById('btnQuickTest'),
  quickTestOutput: document.getElementById('quickTestOutput'),
  freeNodesList: document.getElementById('freeNodesList'),
  externalNodesList: document.getElementById('externalNodesList'),

  btnSyncLicense: document.getElementById('btnSyncLicense'),
  plansGrid: document.getElementById('plansGrid'),
  redeemKeyForm: document.getElementById('redeemKeyForm'),
  licenseKeyInput: document.getElementById('licenseKeyInput'),
  licenseStatusBox: document.getElementById('licenseStatusBox'),

  btnExportJson: document.getElementById('btnExportJson'),
  btnExportCsv: document.getElementById('btnExportCsv'),
  btnRefreshAdmin: document.getElementById('btnRefreshAdmin'),
  adminGenKeyForm: document.getElementById('adminGenKeyForm'),
  adminKeyPlan: document.getElementById('adminKeyPlan'),
  adminKeyPrice: document.getElementById('adminKeyPrice'),
  adminKeyDuration: document.getElementById('adminKeyDuration'),
  adminKeyValidDays: document.getElementById('adminKeyValidDays'),
  adminKeyActivations: document.getElementById('adminKeyActivations'),
  adminKeyDesc: document.getElementById('adminKeyDesc'),
  adminGeneratedOutput: document.getElementById('adminGeneratedOutput'),
  adminRevokeForm: document.getElementById('adminRevokeForm'),
  adminRevokeKeyInput: document.getElementById('adminRevokeKeyInput'),
  adminBlockUserForm: document.getElementById('adminBlockUserForm'),
  adminBlockUsernameInput: document.getElementById('adminBlockUsernameInput'),
  adminBlockAction: document.getElementById('adminBlockAction'),
  adminExportOutput: document.getElementById('adminExportOutput'),
  adminRecordsGrid: document.getElementById('adminRecordsGrid'),

  ollamaModelSelect: document.getElementById('ollamaModelSelect'),
  btnCheckOllama: document.getElementById('btnCheckOllama'),
  ollamaStatusBanner: document.getElementById('ollamaStatusBanner'),
  ollamaMessages: document.getElementById('ollamaMessages'),
  ollamaForm: document.getElementById('ollamaForm'),
  ollamaPromptInput: document.getElementById('ollamaPromptInput'),
  translateTargetLang: document.getElementById('translateTargetLang'),
  btnRunTranslate: document.getElementById('btnRunTranslate'),
  translateSourceText: document.getElementById('translateSourceText'),
  translateResultText: document.getElementById('translateResultText'),

  btnRunAutoSetup: document.getElementById('btnRunAutoSetup'),
  adminRestrictedToolsBox: document.getElementById('adminRestrictedToolsBox'),
  toolsConsole: document.getElementById('toolsConsole'),
  aboutVersion: document.getElementById('aboutVersion'),
  btnOpenInstagram: document.getElementById('btnOpenInstagram'),
  supportBubbleBtn: document.getElementById('supportBubbleBtn'),
  supportDrawer: document.getElementById('supportDrawer'),
  btnCloseSupport: document.getElementById('btnCloseSupport'),
  supportMessages: document.getElementById('supportMessages'),
  supportForm: document.getElementById('supportForm'),
  supportInput: document.getElementById('supportInput')
};

function isCurrentUserAdmin() {
  return Boolean(
    state.user &&
    state.user.role === 'admin' &&
    state.user.adminVerified === true
  );
}

function normalizeUserPlan(rawUser) {
  if (!rawUser || typeof rawUser !== 'object') return null;

  const isAdmin = rawUser.role === 'admin' && rawUser.adminVerified === true;
  if (isAdmin) {
    return {
      ...rawUser,
      plan: rawUser.plan || 'lifetime',
      planName: rawUser.planName || 'Vitalício (Admin)',
      max_profiles: Number(rawUser.max_profiles) > 0 ? Number(rawUser.max_profiles) : 999999,
      max_concurrent: Number(rawUser.max_concurrent) > 0 ? Number(rawUser.max_concurrent) : 999
    };
  }

  const rawPlan = String(rawUser.plan || '').trim().toLowerCase();
  const hasActiveLifetimeLicense =
    rawPlan === 'lifetime' &&
    rawUser.licenseActive === true &&
    !rawUser.licenseExpired;

  if (hasActiveLifetimeLicense) {
    return {
      ...rawUser,
      plan: 'lifetime',
      planName: rawUser.planName || 'Vitalício',
      max_profiles: Number(rawUser.max_profiles) > 0 ? Number(rawUser.max_profiles) : 999999,
      max_concurrent: Number(rawUser.max_concurrent) > 0 ? Number(rawUser.max_concurrent) : 999
    };
  }

  const effectivePlan = (!rawPlan || rawPlan === 'lifetime' || rawPlan === 'free') ? 'trial' : rawPlan;
  const isTrial = effectivePlan === 'trial';

  return {
    ...rawUser,
    plan: effectivePlan,
    planName: isTrial ? 'Teste' : (rawUser.planName || effectivePlan),
    max_profiles: isTrial
      ? 5
      : (Number(rawUser.max_profiles) > 0 ? Number(rawUser.max_profiles) : 5),
    max_concurrent: isTrial
      ? 1
      : (Number(rawUser.max_concurrent) > 0 ? Number(rawUser.max_concurrent) : 1)
  };
}

function formatDateTime(isoString) {
  if (!isoString) return 'Nunca';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return String(isoString);
  return dt.toLocaleString(state.lang === 'en' ? 'en-US' : 'pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  return `${(num / Math.pow(1024, idx)).toFixed(1)} ${units[idx]}`;
}

function showAlert(target, text, type = 'ok') {
  if (!target) return;
  target.textContent = text;
  target.className = `alert-box ${type}`;
  target.classList.remove('hidden');
}

function hideAlert(target) {
  target?.classList.add('hidden');
}

function setBoxText(box, text) {
  if (!box) return;
  box.classList.remove('hidden');
  box.textContent = text;
}

function runBoot() {
  const steps = [
    { delay: 180, width: '45%', status: 'INICIALIZANDO NÚCLEO...' },
    { delay: 420, width: '80%', status: 'CARREGANDO SERVIÇOS E PERFIS...' },
    { delay: 650, width: '100%', status: 'PRONTO.' }
  ];

  steps.forEach((step) => {
    setTimeout(() => {
      if (el.bootProgressBar) el.bootProgressBar.style.width = step.width;
      if (el.bootStatus) el.bootStatus.textContent = step.status;
    }, step.delay);
  });

  setTimeout(() => {
    el.bootSplash?.classList.add('fade-out');
    setTimeout(() => el.bootSplash?.classList.add('hidden'), 450);
  }, 850);
}

function applyLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'pt-BR';
  const dict = window.ANTY_I18N?.[state.lang] || window.ANTY_I18N?.['pt-BR'] || {};
  document.documentElement.lang = state.lang;

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    if (dict[key]) node.textContent = dict[key];
  });

  if (el.profileSearch && dict.search_placeholder) {
    el.profileSearch.placeholder = dict.search_placeholder;
  }
}

function navigateTo(pageName) {
  let targetPage = pageName || 'profiles';
  if (targetPage === 'admin' && !isCurrentUserAdmin()) {
    showAlert(el.globalFeedback, 'Acesso restrito ao administrador.', 'err');
    targetPage = 'profiles';
  }

  el.navItems.forEach((item) => item.classList.toggle('active', item.dataset.page === targetPage));
  el.pages.forEach((p) => p.classList.toggle('active', p.id === `page-${targetPage}`));
  hideAlert(el.globalFeedback);

  if (window.innerWidth <= 860) {
    el.sidebar?.classList.remove('mobile-open');
    el.sidebarBackdrop?.classList.add('hidden');
  }

  if (targetPage === 'network') loadNetwork().catch((e) => showAlert(el.globalFeedback, e.message, 'err'));
  if (targetPage === 'plans') loadPlans().catch((e) => showAlert(el.globalFeedback, e.message, 'err'));
  if (targetPage === 'admin') {
    loadPlans().catch(() => {});
    loadAdmin().catch((e) => showAlert(el.globalFeedback, e.message, 'err'));
  }
  if (targetPage === 'ollama') checkOllama().catch(() => {});
}

function resolveBrandIcon(profile) {
  if (profile.brandIcon && profile.brandIcon !== 'auto' && AVAILABLE_SVG_ICONS.has(profile.brandIcon)) {
    return profile.brandIcon;
  }
  const hay = `${profile.startUrl || ''} ${profile.name || ''}`.toLowerCase();
  const matchedBrand = BRAND_KEYWORDS.find((entry) => entry.terms.some((t) => hay.includes(t)));
  if (matchedBrand && AVAILABLE_SVG_ICONS.has(matchedBrand.icon)) {
    return matchedBrand.icon;
  }
  return 'chrome.svg';
}

function updateBrandPreview() {
  const icon = resolveBrandIcon({
    brandIcon: el.profBrandSelect.value,
    startUrl: el.profStartUrl.value,
    name: el.profName.value,
    browserId: el.profBrowserSelect.value
  });
  setIconElementSrc(el.editorBrandImg, `../icons/${icon}`);
  el.editorBrandLabel.textContent = `Ícone ativo: ${icon}`;
}

function populateBrowserSelect() {
  el.profBrowserSelect.innerHTML = '';
  if (!state.browsers.length) {
    const opt = document.createElement('option');
    opt.value = 'chrome';
    opt.textContent = 'Chromium Isolado (Padrão)';
    el.profBrowserSelect.appendChild(opt);
    return;
  }

  state.browsers.forEach((b) => {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = `${b.name} — ${b.executablePath}`;
    opt.dataset.exe = b.executablePath;
    el.profBrowserSelect.appendChild(opt);
  });
}

function populateSavedNodesSelect() {
  const all = [...(state.networkNodes.external || []), ...(state.networkNodes.free || [])];
  el.profSavedNodeSelect.innerHTML = '<option value="">Nós Salvos...</option>';
  all.forEach((n) => {
    const opt = document.createElement('option');
    opt.value = n.proxyString;
    const statusTag = n.verified ? ` [OK${n.latencyMs ? ` ${n.latencyMs}ms` : ''}]` : '';
    opt.textContent = `[${n.country}] ${n.label}${statusTag}`;
    el.profSavedNodeSelect.appendChild(opt);
  });
}

function openProfileEditor(profile = null) {
  populateBrowserSelect();
  populateSavedNodesSelect();

  if (profile) {
    el.profileEditorTitle.textContent = `Editar Perfil — ${profile.name}`;
    el.profId.value = profile.id;
    el.profName.value = profile.name || '';
    el.profBrowserSelect.value = profile.browserId || 'chrome';
    el.profExecutablePath.value = profile.executablePath || '';
    el.profStartUrl.value = profile.startUrl || '';
    el.profProxy.value = profile.proxy || '';
    el.profTimezone.value = profile.timezone || 'America/Sao_Paulo';
    el.profLocale.value = profile.locale || 'pt-BR';
    el.profWidth.value = profile.viewport?.width || 1440;
    el.profHeight.value = profile.viewport?.height || 900;
    el.profWebrtc.value = profile.webrtcMode || 'block_udp';
    el.profUserAgent.value = profile.userAgent || '';
    el.profNotes.value = profile.notes || '';
    el.profCookies.value = Array.isArray(profile.cookies) && profile.cookies.length
      ? JSON.stringify(profile.cookies, null, 2)
      : '';
    el.profBrandSelect.value = AVAILABLE_SVG_ICONS.has(profile.brandIcon) ? profile.brandIcon : 'auto';
    el.profIgnoreHttps.checked = Boolean(profile.ignoreHTTPSErrors);
    el.profCanvasNoise.checked = profile.canvasNoise !== false;
  } else {
    const firstBrowser = state.browsers[0];
    el.profileEditorTitle.textContent = 'Novo Perfil Isolado';
    el.profId.value = '';
    el.profName.value = '';
    el.profBrowserSelect.value = firstBrowser?.id || 'chrome';
    el.profExecutablePath.value = firstBrowser?.executablePath || '';
    el.profStartUrl.value = '';
    el.profProxy.value = '';
    el.profTimezone.value = 'America/Sao_Paulo';
    el.profLocale.value = 'pt-BR';
    el.profWidth.value = '1440';
    el.profHeight.value = '900';
    el.profWebrtc.value = 'block_udp';
    el.profUserAgent.value = '';
    el.profNotes.value = '';
    el.profCookies.value = '';
    el.profBrandSelect.value = 'auto';
    el.profIgnoreHttps.checked = false;
    el.profCanvasNoise.checked = true;
  }

  updateBrandPreview();
  el.profileEditorPanel.classList.remove('hidden');
  el.profName.focus();
}

function renderShellState() {
  if (!state.user) {
    el.authView.classList.remove('hidden');
    el.appShell.classList.add('hidden');
    el.sessionBadge.textContent = 'OFFLINE';
    el.sessionBadge.classList.remove('online');
    el.navAdminBtn?.classList.add('hidden');
    el.adminRestrictedToolsBox?.classList.add('hidden');
    return;
  }

  state.user = normalizeUserPlan(state.user);

  el.authView.classList.add('hidden');
  el.appShell.classList.remove('hidden');
  el.sessionBadge.textContent = isCurrentUserAdmin() ? 'ADMIN ONLINE' : 'ONLINE';
  el.sessionBadge.classList.add('online');

  const adminActive = isCurrentUserAdmin();
  el.navAdminBtn?.classList.toggle('hidden', !adminActive);
  el.adminRestrictedToolsBox?.classList.toggle('hidden', !adminActive);

  const isUnlimited = adminActive || (state.user.plan === 'lifetime' && state.user.licenseActive === true);
  const maxProf = isUnlimited ? '∞' : (state.user.max_profiles || 5);
  const maxConc = isUnlimited ? '∞' : (state.user.max_concurrent || 1);

  el.sidebarUsername.textContent = state.user.username;
  el.sidebarPlan.textContent = state.user.planName || 'Teste';
  el.sidebarUsage.textContent = `${state.profiles.length}/${maxProf} perfis • ${state.runningIds.size}/${maxConc} abertos`;

  const runCount = state.runningIds.size;
  el.runningIndicator.classList.toggle('hidden', runCount === 0);
  el.btnCloseAll.classList.toggle('hidden', runCount === 0);
  el.runningCountText.textContent = `${runCount} ativo(s)`;
}

function renderProfiles() {
  el.profilesGrid.innerHTML = '';
  const q = state.searchQuery.trim().toLowerCase();
  const list = q
    ? state.profiles.filter((p) =>
        `${p.name || ''} ${p.browserName || ''} ${p.proxy || ''} ${p.startUrl || ''} ${p.notes || ''}`
          .toLowerCase()
          .includes(q)
      )
    : state.profiles;

  if (!list.length) {
    el.profilesGrid.innerHTML =
      '<div class="surface-card"><p class="subtext">Nenhum perfil encontrado para o filtro atual.</p></div>';
    renderShellState();
    return;
  }

  list.forEach((prof) => {
    const isRunning = state.runningIds.has(prof.id);
    const iconFile = resolveBrandIcon(prof);
    const cookieCount = Array.isArray(prof.cookies) ? prof.cookies.length : 0;

    const card = document.createElement('div');
    card.className = `profile-card ${isRunning ? 'running' : ''}`;

    const top = document.createElement('div');
    top.className = 'profile-top';
    top.innerHTML = `
      <img src="${escapeHTML(resolveAssetSrc(`../icons/${iconFile}`))}" alt="" class="profile-ico" />
      <div>
        <h4>${escapeHTML(prof.name)} ${isRunning ? '• ATIVO' : ''}</h4>
        <div class="subtext">${escapeHTML(prof.browserName || prof.browserId || 'Chromium')} • ${escapeHTML(prof.startUrl || 'https://whoer.net')}</div>
        <div class="subtext">Último uso: ${escapeHTML(formatDateTime(prof.lastUsedAt))} • ${cookieCount} cookie(s)</div>
      </div>
    `;

    const meta = document.createElement('div');
    meta.className = 'profile-meta';
    meta.innerHTML = `
      <span class="tag">${escapeHTML(prof.proxy ? prof.proxy : 'Conexão Direta')}</span>
      <span class="tag">${escapeHTML(prof.locale || 'pt-BR')} (${escapeHTML(prof.timezone || 'America/Sao_Paulo')})</span>
      <span class="tag">${escapeHTML(prof.viewport?.width || 1440)}x${escapeHTML(prof.viewport?.height || 900)}</span>
      <span class="tag">${prof.webrtcMode === 'allow' ? 'WebRTC Padrão' : 'WebRTC UDP Bloqueado'}</span>
      ${prof.notes ? `<span class="tag">${escapeHTML(prof.notes)}</span>` : ''}
    `;

    const actions = document.createElement('div');
    actions.className = 'profile-actions';

    if (isRunning) {
      const btnStop = document.createElement('button');
      btnStop.type = 'button';
      btnStop.className = 'btn-outline-red';
      btnStop.textContent = 'Fechar';
      btnStop.addEventListener('click', async () => {
        btnStop.disabled = true;
        try {
          await api.closeProfile(prof.id);
          state.runningIds.delete(prof.id);
          await loadProfiles();
        } finally {
          btnStop.disabled = false;
        }
      });
      actions.appendChild(btnStop);
    } else {
      const btnOpen = document.createElement('button');
      btnOpen.type = 'button';
      btnOpen.className = 'btn-red';
      btnOpen.textContent = 'Abrir';
      btnOpen.addEventListener('click', async () => {
        btnOpen.disabled = true;
        btnOpen.textContent = 'Abrindo...';
        try {
          await api.launchProfile(prof.id);
          state.runningIds.add(prof.id);
          renderProfiles();
        } catch (err) {
          showAlert(el.globalFeedback, err.message || 'Erro ao abrir perfil.', 'err');
        } finally {
          btnOpen.disabled = false;
          btnOpen.textContent = 'Abrir';
        }
      });
      actions.appendChild(btnOpen);
    }

    const btnEdit = document.createElement('button');
    btnEdit.type = 'button';
    btnEdit.className = 'btn-dark';
    btnEdit.textContent = 'Editar';
    btnEdit.addEventListener('click', () => openProfileEditor(prof));

    const btnClone = document.createElement('button');
    btnClone.type = 'button';
    btnClone.className = 'btn-dark';
    btnClone.textContent = 'Clonar';
    btnClone.addEventListener('click', async () => {
      try {
        await api.cloneProfile(prof.id);
        await loadProfiles();
        showAlert(el.globalFeedback, `Perfil "${escapeHTML(prof.name)}" clonado.`, 'ok');
      } catch (err) {
        showAlert(el.globalFeedback, err.message || 'Erro ao duplicar perfil.', 'err');
      }
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'btn-dark';
    btnDel.textContent = 'Excluir';
    btnDel.addEventListener('click', async () => {
      try {
        await api.deleteProfile(prof.id);
        state.runningIds.delete(prof.id);
        await loadProfiles();
        showAlert(el.globalFeedback, `Perfil "${escapeHTML(prof.name)}" excluído.`, 'ok');
      } catch (err) {
        showAlert(el.globalFeedback, err.message || 'Erro ao excluir perfil.', 'err');
      }
    });

    actions.append(btnEdit, btnClone, btnDel);
    card.append(top, meta, actions);
    el.profilesGrid.appendChild(card);
  });

  renderShellState();
}

async function loadProfiles() {
  state.profiles = await api.getProfiles();
  state.runningIds = new Set(state.profiles.filter((p) => p.status === 'running').map((p) => p.id));
  renderProfiles();
}

function renderNodeGroup(container, nodes, removable) {
  container.innerHTML = '';
  if (!nodes.length) {
    container.innerHTML = '<p class="subtext">Nenhum nó disponível nesta lista.</p>';
    return;
  }

  nodes.forEach((n) => {
    const row = document.createElement('div');
    row.className = 'list-item';

    const statusInfo = n.verified
      ? `Verificado${n.latencyMs ? ` • ${n.latencyMs} ms` : ''}`
      : 'Não verificado (clique em Ping para testar)';

    row.innerHTML = `
      <div>
        <strong>[${escapeHTML(n.country)}] ${escapeHTML(n.label)}</strong>
        <div class="subtext">${escapeHTML(n.proxyString)} • ${escapeHTML(String(n.protocol || 'http').toUpperCase())}</div>
        <div class="subtext">${statusInfo}</div>
      </div>
    `;

    const btns = document.createElement('div');
    btns.className = 'profile-actions';

    const btnPing = document.createElement('button');
    btnPing.type = 'button';
    btnPing.className = 'btn-dark';
    btnPing.textContent = 'Ping';
    btnPing.addEventListener('click', async () => {
      btnPing.disabled = true;
      btnPing.textContent = '...';
      try {
        const res = await api.testNodeLatency(n.proxyString);
        n.verified = Boolean(res.ok);
        n.latencyMs = res.latencyMs;
        btnPing.textContent = res.ok ? `${res.latencyMs}ms` : 'Offline';
      } catch {
        btnPing.textContent = 'Erro';
      } finally {
        btnPing.disabled = false;
      }
    });

    const btnUse = document.createElement('button');
    btnUse.type = 'button';
    btnUse.className = 'btn-red';
    btnUse.textContent = 'Usar';
    btnUse.addEventListener('click', () => {
      navigateTo('profiles');
      openProfileEditor(null);
      el.profProxy.value = n.proxyString;
    });

    btns.append(btnPing, btnUse);

    if (removable) {
      const btnRm = document.createElement('button');
      btnRm.type = 'button';
      btnRm.className = 'btn-outline-red';
      btnRm.textContent = '✕';
      btnRm.addEventListener('click', async () => {
        await api.deleteExternalNode(n.id);
        await loadNetwork();
      });
      btns.appendChild(btnRm);
    }

    row.appendChild(btns);
    container.appendChild(row);
  });
}

async function loadNetwork() {
  state.networkNodes = await api.getNetworkNodes();
  populateSavedNodesSelect();
  renderNodeGroup(el.freeNodesList, state.networkNodes.free || [], false);
  renderNodeGroup(el.externalNodesList, state.networkNodes.external || [], true);
}

async function loadPlans() {
  state.plans = await api.getPlans();
  el.plansGrid.innerHTML = '';
  el.adminKeyPlan.innerHTML = '';

  state.plans.forEach((plan) => {
    const pCard = document.createElement('div');
    pCard.className = 'plan-card';
    const durText = plan.durationDays ? `${plan.durationDays} dias` : 'Vitalício';
    const profText = plan.maxProfiles >= 999999 ? 'Ilimitados' : `${plan.maxProfiles} perfis`;
    const concText = plan.maxConcurrent >= 999 ? 'Ilimitadas' : `${plan.maxConcurrent} simultânea(s)`;

    pCard.innerHTML = `
      <h3>${escapeHTML(plan.name)}</h3>
      <p class="subtext">Valor: R$ ${Number(plan.priceBrl || 0).toFixed(2)} • Duração: ${durText}</p>
      <p class="subtext">Limite de Perfis: ${profText} • Sessões: ${concText}</p>
    `;
    el.plansGrid.appendChild(pCard);

    const opt = document.createElement('option');
    opt.value = plan.id;
    opt.textContent = `${plan.name} (R$ ${Number(plan.priceBrl || 0).toFixed(2)})`;
    el.adminKeyPlan.appendChild(opt);
  });
}

async function loadAdmin() {
  if (!isCurrentUserAdmin()) {
    navigateTo('profiles');
    return;
  }
  const data = await api.adminGetDashboard();
  if (!data?.ok) return;

  const keys = data.keys || [];
  const users = data.users || [];
  const history = data.activationHistory || [];

  const keysHtml = keys.map((k) => {
    const statusLabel = k.status || (k.revoked ? 'revoked' : 'active');
    return `<div class="list-item">
      <div>
        <strong>${escapeHTML(k.key)}</strong>
        <div class="subtext">Plano: ${escapeHTML(k.planName || k.planId)} • Status: ${escapeHTML(statusLabel)}</div>
        <div class="subtext">Usos: ${Number(k.activationsUsed || 0)}/${Number(k.maxActivations || 1)} • Criada: ${escapeHTML(formatDateTime(k.createdAt))}</div>
      </div>
    </div>`;
  }).join('') || '<p class="subtext">Nenhuma key registrada.</p>';

  const usersHtml = users.map((u) =>
    `<div class="list-item">
      <div>
        <strong>${escapeHTML(u.username)}</strong>
        <div class="subtext">Plano: ${escapeHTML(u.planName || u.plan)} • Status: ${u.blocked ? 'Bloqueado' : 'Ativo'}</div>
        <div class="subtext">Expira em: ${escapeHTML(u.expiresAt ? formatDateTime(u.expiresAt) : 'Sem expiração / Vitalício')}</div>
      </div>
    </div>`
  ).join('') || '<p class="subtext">Sem usuários registrados.</p>';

  const histHtml = history.map((h) =>
    `<div class="list-item">
      <div>
        <strong>${escapeHTML(h.username)}</strong>
        <div class="subtext">Key: ${escapeHTML(h.key)} • Plano: ${escapeHTML(h.planId)}</div>
        <div class="subtext">Data: ${escapeHTML(formatDateTime(h.activatedAt || h.timestamp))}</div>
      </div>
    </div>`
  ).join('') || '<p class="subtext">Sem ativações registradas.</p>';

  el.adminRecordsGrid.innerHTML = `
    <div class="surface-card">
      <h3>Keys Emitidas (${keys.length})</h3>
      <div class="list-stack">${keysHtml}</div>
    </div>
    <div class="surface-card">
      <h3>Usuários (${users.length})</h3>
      <div class="list-stack">${usersHtml}</div>
    </div>
    <div class="surface-card">
      <h3>Histórico de Ativações (${history.length})</h3>
      <div class="list-stack">${histHtml}</div>
    </div>
  `;
}

async function checkOllama() {
  const res = await api.ollamaHealth();
  el.ollamaModelSelect.innerHTML = '';

  if (!res.online) {
    el.ollamaStatusBanner.textContent =
      `Ollama offline em ${res.baseUrl}. Inicie o serviço local do Ollama para conversar (${res.error || 'sem conexão'}).`;
    el.ollamaStatusBanner.className = 'alert-box err';
    return;
  }

  el.ollamaStatusBanner.textContent =
    `Ollama online em ${res.baseUrl} — ${res.models.length} modelo(s) disponível(is).`;
  el.ollamaStatusBanner.className = 'alert-box ok';

  if (res.models.length) {
    res.models.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.name;
      opt.textContent = m.size ? `${m.name} (${formatBytes(m.size)})` : m.name;
      el.ollamaModelSelect.appendChild(opt);
    });
  } else {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Nenhum modelo instalado no Ollama';
    el.ollamaModelSelect.appendChild(opt);
  }
}

function renderOllamaChat() {
  el.ollamaMessages.innerHTML = '';
  state.ollamaMessages.forEach((m) => {
    const div = document.createElement('div');
    div.className = `msg-bubble ${m.role === 'user' ? 'msg-user' : 'msg-bot'}`;
    div.textContent = m.content;
    el.ollamaMessages.appendChild(div);
  });
  el.ollamaMessages.scrollTop = el.ollamaMessages.scrollHeight;
}

async function loadSupportMessages() {
  if (!state.user) return;
  try {
    const res = await api.chatGetMessages(state.user.username);
    el.supportMessages.innerHTML = '';
    (res.messages || []).forEach((m) => {
      const div = document.createElement('div');
      div.className = `msg-bubble ${m.sender === 'user' ? 'msg-user' : 'msg-bot'}`;
      div.textContent = `${m.senderName ? `${m.senderName}: ` : ''}${m.text}`;
      el.supportMessages.appendChild(div);
    });
    el.supportMessages.scrollTop = el.supportMessages.scrollHeight;
  } catch {}
}

el.btnLangToggle?.addEventListener('click', () => {
  applyLanguage(state.lang === 'pt-BR' ? 'en' : 'pt-BR');
});

el.btnToggleSidebar?.addEventListener('click', () => {
  if (window.innerWidth <= 860) {
    const open = !el.sidebar.classList.contains('mobile-open');
    el.sidebar.classList.toggle('mobile-open', open);
    el.sidebarBackdrop.classList.toggle('hidden', !open);
  } else {
    el.sidebar.classList.toggle('collapsed');
  }
});

el.sidebarBackdrop?.addEventListener('click', () => {
  el.sidebar.classList.remove('mobile-open');
  el.sidebarBackdrop.classList.add('hidden');
});

el.btnMin?.addEventListener('click', () => api.windowControl('minimize'));
el.btnMax?.addEventListener('click', () => api.windowControl('maximize'));
el.btnClose?.addEventListener('click', () => api.windowControl('close'));

el.tabLogin.addEventListener('click', () => {
  state.authMode = 'login';
  el.tabLogin.classList.add('active');
  el.tabRegister.classList.remove('active');
  el.registerWhatsappField?.classList.add('hidden');
  el.authSubmitBtn.textContent = 'Conectar ao Painel';
  hideAlert(el.authFeedback);
});

el.tabRegister.addEventListener('click', () => {
  state.authMode = 'register';
  el.tabRegister.classList.add('active');
  el.tabLogin.classList.remove('active');
  el.registerWhatsappField?.classList.remove('hidden');
  el.authSubmitBtn.textContent = 'Criar Conta';
  hideAlert(el.authFeedback);
});

el.authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert(el.authFeedback);
  const username = el.authUsername.value.trim();
  const password = el.authPassword.value;
  const whatsapp = el.authWhatsapp?.value.trim() || '';

  if (state.authMode === 'register') {
    const res = await api.register({ username, password, whatsapp });
    if (res.ok) {
      if (el.authWhatsapp) el.authWhatsapp.value = '';
      showAlert(el.authFeedback, res.message || 'Conta criada com sucesso no plano Teste.', 'ok');
      el.tabLogin.click();
    } else {
      showAlert(el.authFeedback, res.error || 'Erro ao criar conta.', 'err');
    }
    return;
  }

  const res = await api.login({ username, password });
  if (res.ok && res.user) {
    state.user = normalizeUserPlan(res.user);
    el.authPassword.value = '';
    renderShellState();
    state.browsers = await api.detectBrowsers().catch(() => []);
    await Promise.all([loadNetwork(), loadPlans(), loadProfiles(), loadSupportMessages()]);
    navigateTo(isCurrentUserAdmin() ? 'admin' : 'profiles');
  } else {
    showAlert(el.authFeedback, res.error || 'Falha na autenticação.', 'err');
  }
});

el.btnLogout.addEventListener('click', async () => {
  await api.logout();
  state.user = null;
  state.profiles = [];
  state.runningIds.clear();
  renderShellState();
});

el.navItems.forEach((btn) => {
  btn.addEventListener('click', () => navigateTo(btn.dataset.page));
});

el.profileSearch?.addEventListener('input', (e) => {
  state.searchQuery = e.target.value || '';
  renderProfiles();
});

el.btnOpenNewProfile.addEventListener('click', () => openProfileEditor(null));
el.btnCancelProfile.addEventListener('click', () => el.profileEditorPanel.classList.add('hidden'));

el.profBrandSelect.addEventListener('change', updateBrandPreview);
el.profStartUrl.addEventListener('input', updateBrandPreview);
el.profName.addEventListener('input', updateBrandPreview);

el.profBrowserSelect.addEventListener('change', () => {
  const selectedOpt = el.profBrowserSelect.options[el.profBrowserSelect.selectedIndex];
  if (selectedOpt?.dataset?.exe) {
    el.profExecutablePath.value = selectedOpt.dataset.exe;
  }
  updateBrandPreview();
});

el.btnPickBrowserExe.addEventListener('click', async () => {
  const picked = await api.pickBrowserExecutable();
  if (!picked.canceled && picked.executablePath) {
    el.profExecutablePath.value = picked.executablePath;
  }
});

el.profSavedNodeSelect.addEventListener('change', () => {
  if (el.profSavedNodeSelect.value) {
    el.profProxy.value = el.profSavedNodeSelect.value;
  }
});

el.profileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    let cookies = [];
    const rawCookies = el.profCookies.value.trim();
    if (rawCookies) cookies = JSON.parse(rawCookies);

    const selectedBrowserOpt = el.profBrowserSelect.options[el.profBrowserSelect.selectedIndex];
    const payload = {
      id: el.profId.value || undefined,
      name: el.profName.value.trim(),
      browserId: el.profBrowserSelect.value,
      browserName: selectedBrowserOpt?.textContent?.split(' — ')[0] || el.profBrowserSelect.value,
      executablePath: el.profExecutablePath.value.trim(),
      startUrl: el.profStartUrl.value.trim(),
      proxy: el.profProxy.value.trim(),
      timezone: el.profTimezone.value.trim(),
      locale: el.profLocale.value.trim(),
      viewport: {
        width: Number(el.profWidth.value) || 1440,
        height: Number(el.profHeight.value) || 900
      },
      webrtcMode: el.profWebrtc.value,
      userAgent: el.profUserAgent.value.trim(),
      notes: el.profNotes.value.trim(),
      cookies,
      brandIcon: el.profBrandSelect.value,
      ignoreHTTPSErrors: el.profIgnoreHttps.checked,
      canvasNoise: el.profCanvasNoise.checked
    };

    if (payload.id) await api.updateProfile(payload);
    else await api.createProfile(payload);

    el.profileEditorPanel.classList.add('hidden');
    await loadProfiles();
    showAlert(el.globalFeedback, 'Perfil salvo com sucesso.', 'ok');
  } catch (err) {
    showAlert(el.globalFeedback, err.message || 'Erro ao salvar perfil.', 'err');
  }
});

el.btnCloseAll.addEventListener('click', async () => {
  await api.closeAllProfiles();
  state.runningIds.clear();
  await loadProfiles();
});

el.externalNodeForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api.saveExternalNode({
      label: el.extNodeLabel.value.trim(),
      type: el.extNodeType.value,
      protocol: el.extNodeProto.value,
      country: el.extNodeCountry.value.trim(),
      host: el.extNodeHost.value.trim(),
      port: Number(el.extNodePort.value),
      username: el.extNodeUser.value.trim(),
      password: el.extNodePass.value.trim()
    });
    el.externalNodeForm.reset();
    await loadNetwork();
    showAlert(el.globalFeedback, 'Nó externo salvo.', 'ok');
  } catch (err) {
    showAlert(el.globalFeedback, err.message || 'Erro ao salvar nó externo.', 'err');
  }
});

el.btnRefreshFreeNodes?.addEventListener('click', async () => {
  el.btnRefreshFreeNodes.disabled = true;
  el.btnRefreshFreeNodes.textContent = 'Testando e atualizando...';
  try {
    await api.refreshFreePool();
    await loadNetwork();
    showAlert(el.globalFeedback, 'Lista de nós gratuitos atualizada.', 'ok');
  } catch (err) {
    showAlert(el.globalFeedback, err.message || 'Erro ao atualizar pool gratuito.', 'err');
  } finally {
    el.btnRefreshFreeNodes.disabled = false;
    el.btnRefreshFreeNodes.textContent = 'Atualizar Pool Grátis';
  }
});

el.btnQuickTest?.addEventListener('click', async () => {
  const addr = el.quickTestInput.value.trim();
  if (!addr) return;
  setBoxText(el.quickTestOutput, 'Testando conexão...');
  try {
    const res = await api.testNodeLatency(addr);
    setBoxText(
      el.quickTestOutput,
      res.ok
        ? `ONLINE (${res.server}) — ${res.latencyMs} ms${res.mode ? ` [${res.mode}]` : ''}`
        : `OFFLINE (${res.server}) — ${res.error || 'Sem resposta'}`
    );
  } catch (err) {
    setBoxText(el.quickTestOutput, `Erro: ${err.message}`);
  }
});

el.redeemKeyForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await api.redeemKey({ key: el.licenseKeyInput.value.trim() });
  if (res.ok && res.user) {
    state.user = normalizeUserPlan(res.user);
    el.licenseKeyInput.value = '';
    renderShellState();
    setBoxText(
      el.licenseStatusBox,
      `${res.message || 'KEY ativada.'}\nPlano: ${state.user.planName}\nValidade: ${state.user.licenseExpiresAt ? formatDateTime(state.user.licenseExpiresAt) : 'Vitalício'}`
    );
  } else {
    setBoxText(el.licenseStatusBox, res.error || 'Falha ao ativar KEY.');
  }
});

el.btnSyncLicense?.addEventListener('click', async () => {
  const res = await api.syncLicenseStatus();
  if (res.ok && res.user) {
    state.user = normalizeUserPlan(res.user);
    renderShellState();
    setBoxText(
      el.licenseStatusBox,
      `Sincronizado em ${formatDateTime(new Date().toISOString())}.\nPlano atual: ${state.user.planName}`
    );
  } else {
    setBoxText(el.licenseStatusBox, res.error || 'Não foi possível sincronizar a licença.');
  }
});

el.adminGenKeyForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api.adminGenerateKey({
      planId: el.adminKeyPlan.value,
      priceBrl: el.adminKeyPrice.value,
      durationDays: el.adminKeyDuration.value,
      keyValidDays: el.adminKeyValidDays.value,
      maxActivations: el.adminKeyActivations.value,
      description: el.adminKeyDesc.value
    });
    setBoxText(
      el.adminGeneratedOutput,
      res.ok
        ? `KEY gerada com sucesso:\n${res.key}\nPlano: ${res.record?.planName || el.adminKeyPlan.value}`
        : (res.error || 'Erro ao gerar KEY.')
    );
    await loadAdmin();
  } catch (err) {
    setBoxText(el.adminGeneratedOutput, `Erro: ${err.message || 'Falha ao gerar KEY.'}`);
  }
});

el.adminRevokeForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api.adminRevokeKey({ key: el.adminRevokeKeyInput.value.trim() });
    setBoxText(el.adminExportOutput, res.ok ? `KEY revogada: ${res.key}` : (res.error || 'Falha ao revogar KEY.'));
    el.adminRevokeKeyInput.value = '';
    await loadAdmin();
  } catch (err) {
    setBoxText(el.adminExportOutput, `Erro: ${err.message || 'Falha ao revogar KEY.'}`);
  }
});

el.adminBlockUserForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api.adminToggleBlockUser({
      username: el.adminBlockUsernameInput.value.trim(),
      blocked: el.adminBlockAction.value === 'true'
    });
    setBoxText(
      el.adminExportOutput,
      `Usuário "${res.username}" agora está ${res.blocked ? 'BLOQUEADO' : 'DESBLOQUEADO'}.`
    );
    el.adminBlockUsernameInput.value = '';
    await loadAdmin();
  } catch (err) {
    setBoxText(el.adminExportOutput, `Erro: ${err.message || 'Falha ao atualizar usuário.'}`);
  }
});

el.btnExportJson?.addEventListener('click', async () => {
  const res = await api.adminExportRecords('json');
  setBoxText(el.adminExportOutput, res.content || 'Sem registros.');
});

el.btnExportCsv?.addEventListener('click', async () => {
  const res = await api.adminExportRecords('csv');
  setBoxText(el.adminExportOutput, res.content || 'Sem registros.');
});

el.btnRefreshAdmin?.addEventListener('click', loadAdmin);

el.btnCheckOllama?.addEventListener('click', checkOllama);

el.ollamaForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.ollamaSending) return;
  const text = el.ollamaPromptInput.value.trim();
  const model = el.ollamaModelSelect.value;
  if (!text) return;

  state.ollamaSending = true;
  state.ollamaMessages.push({ role: 'user', content: text });
  el.ollamaPromptInput.value = '';
  renderOllamaChat();

  try {
    const res = await api.ollamaChat({ model, messages: state.ollamaMessages });
    state.ollamaMessages.push({ role: 'assistant', content: res.content });
  } catch (err) {
    state.ollamaMessages.push({ role: 'assistant', content: `Erro: ${err.message}` });
  } finally {
    state.ollamaSending = false;
    renderOllamaChat();
  }
});

el.btnRunTranslate?.addEventListener('click', async () => {
  const text = el.translateSourceText.value.trim();
  if (!text) return;
  el.translateResultText.value = 'Traduzindo...';
  try {
    const res = await api.translateText({
      text,
      targetLang: el.translateTargetLang.value,
      model: el.ollamaModelSelect?.value || ''
    });
    const extra = res.notice ? `\n\n[${res.notice}]` : '';
    el.translateResultText.value = `${res.translatedText || ''}${extra}`;
  } catch (err) {
    el.translateResultText.value = `Erro: ${err.message}`;
  }
});

el.btnRunAutoSetup?.addEventListener('click', async () => {
  el.toolsConsole.textContent = 'Executando auto-instalação e verificação local...';
  try {
    const res = await api.runAutoSetup({ reason: 'manual_button' });
    el.toolsConsole.textContent = JSON.stringify(res, null, 2);
  } catch (err) {
    el.toolsConsole.textContent = `Erro na auto-instalação: ${err.message}`;
  }
});

document.querySelectorAll('button[data-script]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const name = btn.dataset.script;
    el.toolsConsole.textContent = `Executando ${name}...`;
    try {
      const out = await api.runScript(name);
      el.toolsConsole.textContent = JSON.stringify(out, null, 2);
    } catch (err) {
      el.toolsConsole.textContent = `Erro: ${err.message}`;
    }
  });
});

el.btnOpenInstagram?.addEventListener('click', async () => {
  await api.openExternalUrl('https://www.instagram.com/harryilveroo/');
});

el.supportBubbleBtn?.addEventListener('click', () => {
  state.supportOpen = !state.supportOpen;
  el.supportDrawer.classList.toggle('hidden', !state.supportOpen);
  if (state.supportOpen) loadSupportMessages();
});

el.btnCloseSupport?.addEventListener('click', () => {
  state.supportOpen = false;
  el.supportDrawer.classList.add('hidden');
});

el.supportForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const txt = el.supportInput.value.trim();
  if (!txt) return;
  el.supportInput.value = '';
  try {
    await api.chatSendMessage({ targetUsername: state.user?.username, text: txt });
    await loadSupportMessages();
  } catch (err) {
    showAlert(el.globalFeedback, err.message || 'Erro ao enviar mensagem de suporte.', 'err');
  }
});

api.onProfileClosed(async (profileId) => {
  state.runningIds.delete(profileId);
  await loadProfiles();
});

(async function initApp() {
  hydrateAssets();
  runBoot();
  try {
    const meta = await api.getSystemMeta();
    if (meta?.version && el.aboutVersion) el.aboutVersion.textContent = meta.version;

    const session = await api.getSession();
    if (session?.authenticated && session.user) {
      state.user = normalizeUserPlan(session.user);
      renderShellState();
      state.browsers = await api.detectBrowsers().catch(() => []);
      await Promise.all([loadNetwork(), loadPlans(), loadProfiles(), loadSupportMessages()]);
      navigateTo(isCurrentUserAdmin() ? 'admin' : 'profiles');
    } else {
      renderShellState();
    }
  } catch {
    renderShellState();
  }
})();