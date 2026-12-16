const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createDefaultState } = require('./defaultData');
const { pingMinecraftServer } = require('./serverPinger');
const {
  searchModrinth,
  installModrinthProject,
  listProfileFiles,
  toggleModFile,
  deleteModFile,
  inspectJarMod,
  importLocalJar,
  importDotMinecraftMods
} = require('./modService');
const {
  detectJavaInstallations,
  getMinecraftVersions,
  launchMinecraft,
  killActiveMinecraft
} = require('./mcService');

let mainWindow = null;

function getStateFilePath() {
  return path.join(app.getPath('userData'), 'hyper-launcher-state.json');
}

function loadState() {
  const filePath = getStateFilePath();
  const defaults = createDefaultState(app.getPath('appData'));
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(defaults, null, 2), 'utf8');
    return defaults;
  }
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      ...defaults,
      ...saved,
      settings: { ...defaults.settings, ...(saved.settings || {}) },
      wallpaper: { ...defaults.wallpaper, ...(saved.wallpaper || {}) },
      equippedCosmetics: { ...defaults.equippedCosmetics, ...(saved.equippedCosmetics || {}) }
    };
  } catch (_) {
    return defaults;
  }
}

function saveState(nextState) {
  const filePath = getStateFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(nextState, null, 2), 'utf8');
  return true;
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 840,
    minWidth: 1100,
    minHeight: 700,
    frame: false,
    backgroundColor: '#07090f',
    show: false,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const distHtml = path.join(__dirname, '..', 'dist', 'index.html');

  const showLoadFallback = (reason) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const html = `<!doctype html><html><body style="margin:0;background:#07090f;color:#f8fafc;font-family:Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px"><div style="max-width:520px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:28px"><h2 style="color:#34d399;margin-top:0">Hyper Launcher yuklanishda xatolik</h2><p style="color:#cbd5e1;font-size:14px">${String(reason || 'UI fayllari topilmadi')}</p><p style="color:#94a3b8;font-size:12px">Loyiha papkasida <b>npm run build</b> yoki <b>START_LAUNCHER.bat</b> ni ishga tushiring.</p><button onclick="location.reload()" style="margin-top:12px;padding:10px 18px;border-radius:10px;border:none;background:#10b981;color:#052e16;font-weight:700;cursor:pointer">Qayta yuklash</button></div></body></html>`;
    mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    if (!mainWindow.isVisible()) mainWindow.show();
  };

  if (!app.isPackaged && process.env.ELECTRON_DEV === '1') {
    mainWindow.loadURL(devUrl).catch((err) => showLoadFallback(err.message));
  } else if (fs.existsSync(distHtml)) {
    mainWindow.loadFile(distHtml).catch((err) => showLoadFallback(err.message));
  } else {
    mainWindow.loadURL(devUrl).catch(() =>
      showLoadFallback('dist/index.html topilmadi va Vite dev server (localhost:5173) yoqilmagan.')
    );
  }

  mainWindow.webContents.on('did-fail-load', (_, errorCode, errorDesc) => {
    if (errorCode !== -3) {
      showLoadFallback(`Sahifa yuklanmadi (${errorCode}: ${errorDesc})`);
    }
  });

  mainWindow.webContents.on('render-process-gone', (_, details) => {
    showLoadFallback(`Renderer to'xtadi: ${details?.reason || 'unknown'}`);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const showTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  }, 2500);

  mainWindow.once('ready-to-show', () => {
    clearTimeout(showTimer);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Window Controls
ipcMain.on('win:minimize', () => mainWindow?.minimize());
ipcMain.on('win:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('win:close', () => mainWindow?.close());

// State & System
ipcMain.handle('state:get', () => loadState());
ipcMain.handle('state:save', (_, nextState) => saveState(nextState));

ipcMain.handle('system:info', () => ({
  totalRamMb: Math.round(os.totalmem() / (1024 * 1024)),
  freeRamMb: Math.round(os.freemem() / (1024 * 1024)),
  cpus: os.cpus()?.length || 4,
  platform: process.platform,
  arch: process.arch
}));

ipcMain.handle('dialog:pickFile', async (_, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: options.filters || []
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  if (options.readAsBase64) {
    const ext = path.extname(filePath).slice(1).toLowerCase() || 'png';
    const b64 = fs.readFileSync(filePath).toString('base64');
    return {
      path: filePath,
      name: path.basename(filePath),
      dataUrl: `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`
    };
  }
  return { path: filePath, name: path.basename(filePath) };
});

ipcMain.handle('shell:openPath', async (_, targetPath) => {
  fs.mkdirSync(targetPath, { recursive: true });
  return shell.openPath(targetPath);
});

ipcMain.handle('shell:openExternal', async (_, targetUrl) => {
  if (/^https?:\/\//i.test(String(targetUrl || ''))) {
    return shell.openExternal(targetUrl);
  }
  return false;
});

function portalRequest(method, endpointPath, body = null) {
  const state = loadState();
  const baseUrl = (state.settings?.portalUrl || 'http://localhost:4000').replace(/\/+$/, '');
  const target = `${baseUrl}${endpointPath}`;
  const client = target.startsWith('https') ? require('https') : require('http');

  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = client.request(
      target,
      {
        method,
        timeout: 6000,
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {}
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            if (res.statusCode >= 400) {
              return reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
            }
            resolve(parsed);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', (err) => reject(err));
    req.on('timeout', () => req.destroy(new Error('Portal timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

ipcMain.handle('portal:sync', async (_, payload) => {
  const mcUsername = typeof payload === 'string' ? payload : payload?.mcUsername || 'Player';
  const redeemedCodes = typeof payload === 'object' ? payload?.redeemedCodes : undefined;
  return portalRequest('POST', `/api/player/${encodeURIComponent(mcUsername)}/sync`, {
    redeemedCodes
  });
});

ipcMain.handle('portal:spend', async (_, { mcUsername, amount, reason }) => {
  return portalRequest('POST', `/api/player/${encodeURIComponent(mcUsername || 'Player')}/spend`, {
    amount,
    reason
  });
});

ipcMain.handle('portal:promo', async (_, { mcUsername, code }) => {
  return portalRequest('POST', '/api/promo', { mcUsername, code });
});

// Minecraft
ipcMain.handle('mc:versions', async () => {
  const state = loadState();
  return getMinecraftVersions(state.settings.gameRoot);
});

ipcMain.handle('mc:detectJava', () => detectJavaInstallations());

ipcMain.handle('mc:launch', async (_, { profileId, serverTarget }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const account = state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0];

  const send = (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  };

  if (state.settings.closeOnLaunch && mainWindow) {
    mainWindow.minimize();
  }

  return launchMinecraft({
    gameRoot: state.settings.gameRoot,
    profile,
    account,
    settings: state.settings,
    serverTarget,
    onProgress: (p) => send('mc:progress', p),
    onLog: (line) => send('mc:log', line),
    onStatus: (stage, message) => send('mc:status', { stage, message }),
    onClose: (code) => {
      if (state.settings.closeOnLaunch && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.restore();
      }
      send('mc:close', code);
    }
  });
});

ipcMain.handle('mc:kill', () => killActiveMinecraft());

// Mods
ipcMain.handle('mods:search', async (_, params) => searchModrinth(params));

ipcMain.handle('mods:install', async (_, { projectId, projectType, loader, mcVersion, profileId }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  return installModrinthProject({
    projectId,
    projectType,
    loader: loader || profile.loader,
    mcVersion: mcVersion || profile.mcVersion,
    targetDir: instanceDir
  });
});

ipcMain.handle('mods:list', async (_, { profileId, subFolder }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  return listProfileFiles(instanceDir, subFolder || 'mods');
});

ipcMain.handle('mods:toggle', async (_, { profileId, filename, subFolder }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  return toggleModFile(instanceDir, filename, subFolder || 'mods');
});

ipcMain.handle('mods:delete', async (_, { profileId, filename, subFolder }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  return deleteModFile(instanceDir, filename, subFolder || 'mods');
});

ipcMain.handle('mods:openFolder', async (_, { profileId, subFolder }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const folder = path.join(state.settings.gameRoot, 'instances', profile.id, subFolder || 'mods');
  fs.mkdirSync(folder, { recursive: true });
  return shell.openPath(folder);
});

ipcMain.handle('mods:inspect', async (_, { profileId, filename, subFolder }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  const folder = path.join(instanceDir, subFolder || 'mods');
  const jarPath = path.join(folder, filename);
  return inspectJarMod(jarPath, folder);
});

ipcMain.handle('mods:importJar', async (_, { profileId }) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Minecraft Mod (.jar)', extensions: ['jar'] }]
  });
  if (result.canceled || result.filePaths.length === 0) return { imported: [] };
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  const imported = result.filePaths.map((fp) => importLocalJar(instanceDir, fp));
  return { imported };
});

ipcMain.handle('mods:importDotMinecraft', async (_, { profileId }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const instanceDir = path.join(state.settings.gameRoot, 'instances', profile.id);
  return importDotMinecraftMods(instanceDir, app.getPath('appData'));
});

ipcMain.handle('pvp:saveConfig', async (_, { profileId, config }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const configDir = path.join(state.settings.gameRoot, 'instances', profile.id, 'config');
  fs.mkdirSync(configDir, { recursive: true });
  const target = path.join(configDir, 'hyperclient.json');
  fs.writeFileSync(target, JSON.stringify(config, null, 2), 'utf8');
  return { ok: true, path: target };
});

ipcMain.handle('pvp:getConfig', async (_, { profileId }) => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId) || state.profiles[0];
  const target = path.join(state.settings.gameRoot, 'instances', profile.id, 'config', 'hyperclient.json');
  if (!fs.existsSync(target)) return null;
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    return null;
  }
});

// Servers
ipcMain.handle('server:ping', async (_, { host, port }) => {
  return pingMinecraftServer(host, Number(port || 25565));
});
