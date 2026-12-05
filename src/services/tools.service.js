const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const PUBLIC_SCRIPTS = {
  'fix-proxy': 'fix-proxy.bat',
  'fix-ssl': 'fix-ssl.bat',
  'flush-dns': 'flush-dns.bat',
  'repair': 'repair.bat',
  'install-deps': 'install-deps.bat'
};

const ADMIN_ONLY_TOOLS = new Set(['clean-sessions', 'reset-license-cache']);

function runBatFile(scriptPath) {
  return new Promise((resolve, reject) => {
    const child = spawn('cmd.exe', ['/c', scriptPath], { windowsHide: false });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
  });
}

function registerToolsService({ ipcMain, storage, security, appState, resolveAssetPath }) {
  async function runMandatoryAutoSetup({ reason = 'startup' } = {}) {
    storage.ensureCoreStorage(resolveAssetPath);
    const scriptsDir = storage.getScriptsDir(resolveAssetPath);
    const postInstallScript = path.join(scriptsDir, 'post-install-setup.bat');

    let scriptResult = null;
    if (fs.existsSync(postInstallScript)) {
      try {
        scriptResult = await runBatFile(postInstallScript);
      } catch (err) {
        scriptResult = { code: 1, error: err.message };
      }
    }

    const report = {
      executedAt: new Date().toISOString(),
      reason,
      userDataDir: storage.USER_DATA_DIR,
      scriptResult
    };

    storage.writeAtomic(
      storage.TOOLS_STATE_PATH,
      JSON.stringify(
        {
          lastAutoSetupAt: report.executedAt,
          lastAutoSetupReason: reason,
          lastReport: report
        },
        null,
        2
      )
    );

    return { ok: true, report };
  }

  const handleAutoSetup = async (_event, options = {}) => {
    return await runMandatoryAutoSetup({ reason: options?.reason || 'manual_auto_setup' });
  };

  const handleRunScript = async (_event, toolName) => {
    const cleanName = security.sanitizeText(toolName, 60);

    if (ADMIN_ONLY_TOOLS.has(cleanName)) {
      security.assertAdminAccess(storage, appState);

      if (cleanName === 'clean-sessions') {
        await appState.closeAllActiveSessions(storage);
        const profiles = storage.readJsonSafe(storage.DB_PATH, []).map((p) => ({ ...p, status: 'idle' }));
        storage.writeAtomic(storage.DB_PATH, JSON.stringify(profiles, null, 2));
        return { code: 0, tool: 'clean-sessions', stdout: 'Todas as sessões travadas foram encerradas e resetadas.' };
      }

      if (cleanName === 'reset-license-cache') {
        const current = storage.readJsonSafe(storage.LICENSE_CACHE_PATH, {});
        storage.writeAtomic(
          storage.LICENSE_CACHE_PATH,
          JSON.stringify(
            {
              ...current,
              activeLicense: null,
              lastRemoteSyncAt: null
            },
            null,
            2
          )
        );
        return { code: 0, tool: 'reset-license-cache', stdout: 'Cache local de licença limpa com sucesso.' };
      }
    }

    const fileName = PUBLIC_SCRIPTS[cleanName];
    if (!fileName) {
      throw new Error('Ferramenta não encontrada ou não permitida.');
    }

    storage.ensureCoreStorage(resolveAssetPath);
    const scriptPath = path.join(storage.getScriptsDir(resolveAssetPath), fileName);
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`Script não encontrado: ${fileName}`);
    }

    return await runBatFile(scriptPath);
  };

  ipcMain.handle('tools-get-status', () => {
    const state = storage.readJsonSafe(storage.TOOLS_STATE_PATH, {});
    const scriptsDir = storage.getScriptsDir(resolveAssetPath);
    const availableScripts = Object.keys(PUBLIC_SCRIPTS).map((key) => {
      const file = PUBLIC_SCRIPTS[key];
      return {
        id: key,
        file,
        exists: fs.existsSync(path.join(scriptsDir, file)),
        restricted: false
      };
    });

    return {
      ok: true,
      autoSetup: state,
      scripts: availableScripts,
      adminOnlyTools: ['clean-sessions', 'reset-license-cache']
    };
  });

  ipcMain.handle('tools-auto-setup', handleAutoSetup);
  ipcMain.handle('tools-run-auto-setup', handleAutoSetup);
  ipcMain.handle('run-script', handleRunScript);
  ipcMain.handle('tools-run-script', handleRunScript);

  return {
    runMandatoryAutoSetup
  };
}

module.exports = registerToolsService;