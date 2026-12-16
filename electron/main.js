const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createDefaultState, generateHyperId } = require('./defaultData');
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
  syncBundledMods,
  launchMinecraft,
  killActiveMinecraft
} = require('./mcService');
const { syncCosmeticsToInstance } = require('./cosmeticSync');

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
    const accounts = (saved.accounts || defaults.accounts).map((acc, idx) => ({
      ...acc,
      hyperId: acc.hyperId || (idx === 0 ? 'HY-100001' : generateHyperId())
    }));
    const mergedSettings = { ...defaults.settings, ...(saved.settings || {}) };
    if (!mergedSettings.portalUrl || /^https?:\/\/(localhost|127\.0\.0\.1):4000\/?$/i.test(mergedSettings.portalUrl)) {
      mergedSettings.portalUrl = defaults.settings.portalUrl;
    }
    return {
      ...defaults,
      ...saved,
      accounts,
      settings: mergedSettings,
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
    try {
      const st = loadState();
      if (st?.settings?.gameRoot) {
        syncBundledMods(st.settings.gameRoot, process.resourcesPath);
      }
    } catch (_) {}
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

let cosmeticSyncTimer = null;
function scheduleCosmeticSync(nextState) {
  if (cosmeticSyncTimer) clearTimeout(cosmeticSyncTimer);
  cosmeticSyncTimer = setTimeout(() => {
    const profile = nextState.profiles?.find((p) => p.id === nextState.activeProfileId) || nextState.profiles?.[0];
    const account = nextState.accounts?.find((a) => a.id === nextState.activeAccountId) || nextState.accounts?.[0];
    if (profile && nextState.settings?.gameRoot) {
      syncCosmeticsToInstance({
        gameRoot: nextState.settings.gameRoot,
        profileId: profile.id,
        state: nextState,
        account
      }).catch(() => {});
    }
  }, 450);
}

// State & System
ipcMain.handle('state:get', () => loadState());
ipcMain.handle('state:save', (_, nextState) => {
  const ok = saveState(nextState);
  scheduleCosmeticSync(nextState);
  return ok;
});

ipcMain.handle('cosmetics:syncToGame', async () => {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  const account = state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0];
  return syncCosmeticsToInstance({
    gameRoot: state.settings.gameRoot,
    profileId: profile.id,
    state,
    account
  });
});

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
  const baseUrl = (state.settings?.portalUrl || 'https://hyper-launcher.onrender.com').replace(/\/+$/, '');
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
  const hyperId = typeof payload === 'object' ? payload?.hyperId : null;
  const mcUsername = typeof payload === 'string' ? payload : payload?.mcUsername || 'Player';
  const lookupKey = hyperId || mcUsername;
  const redeemedCodes = typeof payload === 'object' ? payload?.redeemedCodes : undefined;
  return portalRequest('POST', `/api/player/${encodeURIComponent(lookupKey)}/sync`, {
    mcUsername,
    hyperId,
    redeemedCodes
  });
});

ipcMain.handle('portal:spend', async (_, { hyperId, mcUsername, amount, reason }) => {
  const lookupKey = hyperId || mcUsername || 'Player';
  return portalRequest('POST', `/api/player/${encodeURIComponent(lookupKey)}/spend`, {
    mcUsername,
    hyperId,
    amount,
    reason
  });
});

ipcMain.handle('portal:promo', async (_, { hyperId, mcUsername, code }) => {
  return portalRequest('POST', '/api/promo', { hyperId, mcUsername, code });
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
    state,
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

// Skin importer (supports ru.namemc.com/skin/<id>, ru.namemc.com/profile/<nick>, textures.minecraft.net, or MC nickname)
async function fetchPngAsDataUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'HyperLauncher/1.0' },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const isPng =
      buf.length > 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47;
    if (!isPng) {
      throw new Error('Sayt PNG o\'rniga himoya sahifasini qaytardi');
    }
    return `data:image/png;base64,${buf.toString('base64')}`;
  } finally {
    clearTimeout(timer);
  }
}

const skinDataMemCache = new Map();

function getSkinCacheDir() {
  return path.join(app.getPath('userData'), 'skin-cache');
}

async function resolveMojangSkinByNick(nick) {
  const cleanNick = String(nick || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(cleanNick)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const pRes = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanNick)}`, {
      headers: { 'User-Agent': 'HyperLauncher/1.0' },
      signal: controller.signal
    });
    if (!pRes.ok) return null;
    const pJson = await pRes.json();
    if (!pJson?.id) return null;

    return await resolveMojangSkinByUuid(pJson.id, pJson.name || cleanNick);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveMojangSkinByUuid(uuidRaw, displayNick = null) {
  const cleanUuid = String(uuidRaw || '').replace(/-/g, '').trim();
  if (!/^[a-f0-9]{32}$/i.test(cleanUuid)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const sRes = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${cleanUuid}`, {
      headers: { 'User-Agent': 'HyperLauncher/1.0' },
      signal: controller.signal
    });
    if (!sRes.ok) return null;
    const sJson = await sRes.json();
    const texProp = (sJson.properties || []).find((p) => p.name === 'textures');
    if (!texProp?.value) return null;
    const decoded = JSON.parse(Buffer.from(texProp.value, 'base64').toString('utf8'));
    const skinInfo = decoded?.textures?.SKIN;
    if (!skinInfo?.url) return null;
    const secureUrl = skinInfo.url.replace(/^http:\/\//i, 'https://');
    const dataUrl = await fetchPngAsDataUrl(secureUrl);
    const isSlim = skinInfo?.metadata?.model === 'slim';
    const resolvedName = displayNick || sJson.name || cleanUuid.slice(0, 8);
    return {
      ok: true,
      name: `${resolvedName} (NameMC)`,
      namemcNick: resolvedName,
      namemcUrl: `https://ru.namemc.com/profile/${encodeURIComponent(resolvedName)}`,
      model: isSlim ? 'slim' : 'classic',
      dataUrl
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('skins:fetchCached', async (_, { nick, url }) => {
  const safeKey = String(nick || url || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .slice(0, 64);
  if (!safeKey) return null;

  if (skinDataMemCache.has(safeKey)) {
    return skinDataMemCache.get(safeKey);
  }

  const cacheDir = getSkinCacheDir();
  const pngFile = path.join(cacheDir, `${safeKey}.png`);
  const metaFile = path.join(cacheDir, `${safeKey}.json`);
  if (fs.existsSync(pngFile)) {
    try {
      const buf = fs.readFileSync(pngFile);
      if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
        let model = null;
        if (fs.existsSync(metaFile)) {
          try { model = JSON.parse(fs.readFileSync(metaFile, 'utf8')).model || null; } catch (_) {}
        }
        const cached = { ok: true, dataUrl: `data:image/png;base64,${buf.toString('base64')}`, model };
        skinDataMemCache.set(safeKey, cached);
        return cached;
      }
    } catch (_) {}
  }

  const cleanNick = String(nick || '').trim();
  if (cleanNick) {
    const mojang = await resolveMojangSkinByNick(cleanNick);
    if (mojang?.dataUrl) {
      const resObj = { ok: true, dataUrl: mojang.dataUrl, model: mojang.model };
      try {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(pngFile, Buffer.from(mojang.dataUrl.split(',')[1], 'base64'));
        fs.writeFileSync(metaFile, JSON.stringify({ model: mojang.model }), 'utf8');
      } catch (_) {}
      skinDataMemCache.set(safeKey, resObj);
      return resObj;
    }
  }

  const urls = [];
  if (url) urls.push(url);
  if (cleanNick) {
    urls.push(`https://mc-heads.net/skin/${encodeURIComponent(cleanNick)}`);
    urls.push(`https://minotar.net/skin/${encodeURIComponent(cleanNick)}`);
  }

  for (const cand of urls) {
    try {
      const dataUrl = await fetchPngAsDataUrl(cand);
      const resObj = { ok: true, dataUrl, model: null };
      try {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(pngFile, Buffer.from(dataUrl.split(',')[1], 'base64'));
      } catch (_) {}
      skinDataMemCache.set(safeKey, resObj);
      return resObj;
    } catch (_) {}
  }
  return null;
});

ipcMain.handle('skins:import', async (_, { input }) => {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Nick yoki NameMC havola kiriting');

  let name = raw;
  let namemcNick = '';
  const candidateUrls = [];

  const skinMatch = raw.match(/namemc\.com\/skin\/([a-f0-9]+)/i);
  const profileMatch = raw.match(/namemc\.com\/profile\/([^/?#]+)/i);
  const uuidMatch = raw.replace(/-/g, '').match(/^[a-f0-9]{32}$/i);

  if (uuidMatch) {
    const mojangUuidRes = await resolveMojangSkinByUuid(raw);
    if (mojangUuidRes) return mojangUuidRes;
    candidateUrls.push(`https://mc-heads.net/skin/${encodeURIComponent(raw)}`);
    candidateUrls.push(`https://minotar.net/skin/${encodeURIComponent(raw)}`);
  } else if (skinMatch) {
    const hash = skinMatch[1];
    name = `NameMC-${hash.slice(0, 8)}`;
    if (hash.length >= 32) {
      candidateUrls.push(`https://textures.minecraft.net/texture/${hash}`);
    }
    candidateUrls.push(`https://s.namemc.com/i/${hash}.png`);
  } else if (profileMatch) {
    namemcNick = decodeURIComponent(profileMatch[1].replace(/\.\d+$/, ''));
    const mojangRes = await resolveMojangSkinByNick(namemcNick);
    if (mojangRes) return mojangRes;
    name = `${namemcNick} (NameMC)`;
    candidateUrls.push(`https://mc-heads.net/skin/${encodeURIComponent(namemcNick)}`);
    candidateUrls.push(`https://minotar.net/skin/${encodeURIComponent(namemcNick)}`);
  } else if (/^https?:\/\//i.test(raw)) {
    name = 'NameMC Skin';
    candidateUrls.push(raw);
  } else {
    namemcNick = raw;
    const mojangRes = await resolveMojangSkinByNick(namemcNick);
    if (mojangRes) return mojangRes;
    name = `${raw} (NameMC)`;
    candidateUrls.push(`https://mc-heads.net/skin/${encodeURIComponent(raw)}`);
    candidateUrls.push(`https://minotar.net/skin/${encodeURIComponent(raw)}`);
  }

  let lastErr = null;
  for (const url of candidateUrls) {
    try {
      const dataUrl = await fetchPngAsDataUrl(url);
      return {
        ok: true,
        name,
        namemcNick,
        namemcUrl: namemcNick ? `https://ru.namemc.com/profile/${encodeURIComponent(namemcNick)}` : undefined,
        dataUrl
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Skinni bevosita yuklab bo'lmadi (${lastErr?.message || 'bloklangan'}). Minecraft nikini yozing yoki ru.namemc.com saytida skinni "Download" qilib, .PNG Skin Yuklash tugmasidan tanlang.`
  );
});
