const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const { Client, Authenticator } = require('minecraft-launcher-core');
const {
  fetchJson,
  hasFabricApiInstalled,
  installModrinthProject,
  inspectJarMod,
  isMcVersionCompatible
} = require('./modService');
const { syncCosmeticsToInstance } = require('./cosmeticSync');

let activeProcess = null;
let cachedVersions = null;

function getJavaInfo(javaExe) {
  try {
    const res = spawnSync(javaExe, ['-version'], {
      encoding: 'utf8',
      timeout: 3000
    });
    const text = `${res.stderr || ''}\n${res.stdout || ''}`;
    const match = text.match(/version\s+"([^"]+)"/i);
    if (!match) return null;
    const rawVersion = match[1];
    let major = 8;
    if (rawVersion.startsWith('1.')) {
      major = parseInt(rawVersion.split('.')[1], 10) || 8;
    } else {
      major = parseInt(rawVersion.split('.')[0], 10) || 17;
    }
    return { path: javaExe, version: rawVersion, major };
  } catch {
    return null;
  }
}

function detectJavaInstallations() {
  const candidates = new Set();

  if (process.env.JAVA_HOME) {
    candidates.add(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'));
  }

  try {
    const whereOut = execFileSync('where.exe', ['java'], { encoding: 'utf8', timeout: 2500 });
    whereOut
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((p) => candidates.add(p));
  } catch (_) {}

  const searchRoots = [
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\AdoptOpenJDK',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\BellSoft',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files (x86)\\Java',
    path.join(os.homedir(), '.jdks')
  ];

  for (const root of searchRoots) {
    if (!fs.existsSync(root)) continue;
    try {
      const dirs = fs.readdirSync(root, { withFileTypes: true });
      for (const d of dirs) {
        if (d.isDirectory()) {
          const exe = path.join(root, d.name, 'bin', 'java.exe');
          if (fs.existsSync(exe)) candidates.add(exe);
        }
      }
    } catch (_) {}
  }

  const results = [];
  for (const exe of candidates) {
    if (!fs.existsSync(exe)) continue;
    const info = getJavaInfo(exe);
    if (info) results.push(info);
  }
  return results;
}

async function getMinecraftVersions(gameRoot) {
  const localVersions = [];
  const versionsDir = path.join(gameRoot, 'versions');
  if (fs.existsSync(versionsDir)) {
    try {
      for (const entry of fs.readdirSync(versionsDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const jsonFile = path.join(versionsDir, entry.name, `${entry.name}.json`);
          if (fs.existsSync(jsonFile)) {
            localVersions.push({
              id: entry.name,
              type: 'local',
              installed: true
            });
          }
        }
      }
    } catch (_) {}
  }

  if (!cachedVersions) {
    try {
      const manifest = await fetchJson('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
      cachedVersions = (manifest.versions || [])
        .filter((v) => v.type === 'release')
        .slice(0, 45)
        .map((v) => ({
          id: v.id,
          type: v.type,
          releaseTime: v.releaseTime,
          installed: localVersions.some((lv) => lv.id === v.id)
        }));
    } catch (_) {
      cachedVersions = [
        '1.21.4', '1.21.1', '1.20.4', '1.20.1', '1.19.4', '1.19.2',
        '1.18.2', '1.16.5', '1.12.2', '1.8.9'
      ].map((id) => ({ id, type: 'release', installed: false }));
    }
  }

  return {
    releases: cachedVersions,
    local: localVersions
  };
}

async function ensureFabricVersion(gameRoot, mcVersion, sendLog) {
  const loaders = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`);
  if (!Array.isArray(loaders) || loaders.length === 0) {
    throw new Error(`Fabric ${mcVersion} uchun loader topilmadi`);
  }
  const preferred = loaders.find((l) => l.loader?.stable) || loaders[0];
  const loaderVersion = preferred.loader.version;
  const customId = `fabric-loader-${loaderVersion}-${mcVersion}`;
  const versionFolder = path.join(gameRoot, 'versions', customId);
  const jsonPath = path.join(versionFolder, `${customId}.json`);

  if (!fs.existsSync(jsonPath)) {
    sendLog(`Fabric ${loaderVersion} (${mcVersion}) o'rnatilmoqda...`);
    const profileJson = await fetchJson(
      `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`
    );
    fs.mkdirSync(versionFolder, { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(profileJson, null, 2), 'utf8');
    sendLog(`Fabric ${customId} tayyor!`);
  }
  return customId;
}

function pickBestJava(javaList, mcVersion, preferredJavaPath) {
  if (preferredJavaPath && fs.existsSync(preferredJavaPath)) {
    return preferredJavaPath;
  }
  if (!javaList || javaList.length === 0) return null;

  const parts = String(mcVersion).split('.').map((n) => parseInt(n, 10));
  const minor = parts[1] || 20;
  const patch = parts[2] || 0;

  let requiredMajor = 8;
  if (minor >= 21 || (minor === 20 && patch >= 5)) {
    requiredMajor = 21;
  } else if (minor >= 17) {
    requiredMajor = 17;
  }

  const exactOrNewer = javaList
    .filter((j) => j.major >= requiredMajor)
    .sort((a, b) => a.major - b.major);

  if (exactOrNewer.length > 0) return exactOrNewer[0].path;
  return javaList[0].path;
}

function syncBundledMods(gameRoot, resourcesPath, onLog) {
  if (!gameRoot) return 0;
  const sharedHyperModsDir = path.join(gameRoot, 'hyper-mods');
  fs.mkdirSync(sharedHyperModsDir, { recursive: true });

  const candidates = [
    resourcesPath ? path.join(resourcesPath, 'hyper-mods') : null,
    path.join(__dirname, '..', 'build', 'mods'),
    path.join(__dirname, '..', 'hyper-client-mod', 'build', 'libs')
  ].filter(Boolean);

  let synced = 0;
  for (const srcDir of candidates) {
    if (!fs.existsSync(srcDir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(srcDir).filter(
        (f) => /\.jar$/i.test(f) && !/-(sources|dev|javadoc)\.jar$/i.test(f)
      );
    } catch (_) {
      continue;
    }

    for (const file of files) {
      const srcPath = path.join(srcDir, file);
      const info = inspectJarMod(srcPath, sharedHyperModsDir);
      if (!info.validZip || info.loader !== 'fabric' || info.status === 'error') continue;

      const destPath = path.join(sharedHyperModsDir, file);
      const srcStat = fs.statSync(srcPath);
      const destStat = fs.existsSync(destPath) ? fs.statSync(destPath) : null;
      if (!destStat || srcStat.mtimeMs > destStat.mtimeMs + 1000 || srcStat.size !== destStat.size) {
        fs.copyFileSync(srcPath, destPath);
        synced++;
        if (typeof onLog === 'function') {
          onLog(`[Hyper Mod] O'rnatilgan ${file} hyper-mods/ ga joylandi!`);
        }
      }
    }
  }
  return synced;
}

async function launchMinecraft({
  gameRoot,
  profile,
  account,
  settings,
  state,
  serverTarget,
  onProgress,
  onLog,
  onStatus,
  onClose
}) {
  if (activeProcess) {
    throw new Error('Minecraft allaqachon ishlamoqda');
  }

  const launcher = new Client();
  const instanceDir = path.join(gameRoot, 'instances', profile.id);
  fs.mkdirSync(path.join(instanceDir, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(gameRoot, 'versions'), { recursive: true });

  onStatus('preparing', 'Versiya va fayllar tekshirilmoqda...');
  onLog(`[Hyper Launcher] Profil: ${profile.name} | Versiya: ${profile.mcVersion} (${profile.loader})`);
  onLog(`[Hyper Launcher] Akkount: ${account.username} (${account.type})`);
  onLog(`[Hyper Launcher] Mod papkasi: ${path.join(instanceDir, 'mods')}`);

  let customVersion = profile.customVersion || null;
  if (profile.loader === 'fabric' && !customVersion) {
    try {
      customVersion = await ensureFabricVersion(gameRoot, profile.mcVersion, onLog);
      if (!hasFabricApiInstalled(instanceDir)) {
        onLog(`[Modlar] Fabric API (${profile.mcVersion}) topilmadi — avtomatik yuklanmoqda...`);
        try {
          const apiRes = await installModrinthProject({
            projectId: 'P7dR8mSH',
            projectType: 'mod',
            loader: 'fabric',
            mcVersion: profile.mcVersion,
            targetDir: instanceDir
          });
          onLog(`[Modlar] Fabric API o'rnatildi: ${apiRes.filename}`);
        } catch (apiErr) {
          onLog(`[Ogohlantirish] Fabric API avtomatik yuklanmadi (${apiErr.message})`);
        }
      }
    } catch (err) {
      onLog(`[Ogohlantirish] Fabric yuklanmadi (${err.message}), Vanilla ishga tushiriladi.`);
      customVersion = null;
    }
  } else if (!customVersion && profile.loader && profile.loader !== 'vanilla') {
    // Detect locally installed Forge / NeoForge / OptiFine in versions/
    const versionsDir = path.join(gameRoot, 'versions');
    if (fs.existsSync(versionsDir)) {
      const candidates = fs
        .readdirSync(versionsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .filter(
          (name) =>
            name.includes(profile.mcVersion) &&
            name.toLowerCase().includes(profile.loader.toLowerCase())
        );
      if (candidates.length > 0) {
        customVersion = candidates[0];
        onLog(`[Loader] Lokal ${profile.loader} topildi: ${customVersion}`);
      } else {
        onLog(
          `[Eslatma] ${profile.loader} (${profile.mcVersion}) versions/ papkasida topilmadi — Vanilla ishga tushiriladi.`
        );
      }
    }
  }

  // Sync bundled .jar into gameRoot/hyper-mods/ & guard against version mismatches
  syncBundledMods(gameRoot, process.resourcesPath, onLog);
  const modsDir = path.join(instanceDir, 'mods');
  const sharedHyperModsDir = path.join(gameRoot, 'hyper-mods');
  fs.mkdirSync(modsDir, { recursive: true });
  fs.mkdirSync(sharedHyperModsDir, { recursive: true });

  const targetLoader = (profile.loader || 'vanilla').toLowerCase();
  if (targetLoader === 'fabric' && fs.existsSync(sharedHyperModsDir)) {
    for (const sharedFile of fs.readdirSync(sharedHyperModsDir).filter((f) => /\.jar$/i.test(f))) {
      const sharedInfo = inspectJarMod(path.join(sharedHyperModsDir, sharedFile), modsDir);
      if (
        sharedInfo.validZip &&
        sharedInfo.loader === 'fabric' &&
        isMcVersionCompatible(profile.mcVersion, sharedInfo.mcConstraint)
      ) {
        const srcPath = path.join(sharedHyperModsDir, sharedFile);
        const dest = path.join(modsDir, sharedFile);
        const srcStat = fs.statSync(srcPath);
        const destStat = fs.existsSync(dest) ? fs.statSync(dest) : null;
        if (!destStat || srcStat.mtimeMs > destStat.mtimeMs + 1000 || srcStat.size !== destStat.size) {
          fs.copyFileSync(srcPath, dest);
          const staleDisabled = `${dest}.disabled`;
          if (fs.existsSync(staleDisabled)) fs.unlinkSync(staleDisabled);
          onLog(`[Hyper Mod] ${sharedFile} (${profile.mcVersion}) avtomatik yangilandi / qo'shildi!`);
        }
      }
    }
  }

  // Re-enable .jar.disabled if it matches current profile version & loader
  for (const disabledFile of fs.readdirSync(modsDir).filter((f) => /\.jar\.disabled$/i.test(f))) {
    const fullDis = path.join(modsDir, disabledFile);
    const info = inspectJarMod(fullDis, modsDir);
    const loaderOk = targetLoader === 'vanilla' ? false : (info.loader === 'unknown' || info.loader === targetLoader);
    const verOk = isMcVersionCompatible(profile.mcVersion, info.mcConstraint);
    if (loaderOk && verOk && info.modId === 'hyperclient') {
      const enabledName = disabledFile.replace(/\.disabled$/i, '');
      fs.renameSync(fullDis, path.join(modsDir, enabledName));
      onLog(`[Mod Moslashuv] ${enabledName} (${profile.mcVersion}) qayta yoqildi!`);
    }
  }

  // Inspect active .jar files inside mods/ and auto-disable incompatible ones so game never crashes
  const activeJars = fs.readdirSync(modsDir).filter((f) => /\.jar$/i.test(f));
  onLog(`[Modlar] Faol .jar fayllar soni: ${activeJars.length}`);
  for (const jarName of activeJars) {
    const fullJar = path.join(modsDir, jarName);
    const info = inspectJarMod(fullJar, modsDir);
    const verOk = isMcVersionCompatible(profile.mcVersion, info.mcConstraint);
    const loaderOk =
      targetLoader === 'vanilla'
        ? false
        : info.loader === 'unknown' || info.loader === targetLoader;

    if (info.validZip && (!verOk || !loaderOk)) {
      fs.renameSync(fullJar, `${fullJar}.disabled`);
      onLog(
        `[Mod Moslashuv] ${jarName} (${info.loader} ${info.mcConstraint || '?'}) ushbu ${profile.mcVersion} (${targetLoader}) profilga mos kelmagani uchun vaqtincha .disabled qilindi!`
      );
      continue;
    }

    if (info.status === 'error') {
      onLog(`[Mod Xato] ${jarName}: ${info.issues.join(' | ')}`);
    } else if (info.status === 'warning') {
      onLog(`[Mod Ogohlantirish] ${jarName}: ${info.issues.join(' | ')}`);
    }
  }

  const javas = detectJavaInstallations();
  const javaPath = pickBestJava(javas, profile.mcVersion, settings.javaPath);
  if (javaPath) {
    onLog(`[Java] Tanlangan Java: ${javaPath}`);
  } else {
    onLog(`[Java] Avto-aniqlash topilmadi, tizim PATH dan foydalaniladi (java).`);
  }

  const minRam = Math.max(512, Number(settings.minRamMb || 1024));
  const maxRam = Math.max(minRam, Number(settings.maxRamMb || 4096));

  const authorization = Authenticator.getAuth(account.username || 'Player');

  const launchOptions = {
    authorization,
    root: gameRoot,
    version: {
      number: profile.mcVersion,
      type: 'release',
      ...(customVersion ? { custom: customVersion } : {})
    },
    memory: {
      min: `${minRam}M`,
      max: `${maxRam}M`
    },
    overrides: {
      gameDirectory: instanceDir,
      detached: false
    },
    window: {
      width: Number(settings.width || 1280),
      height: Number(settings.height || 720),
      fullscreen: Boolean(settings.fullscreen)
    }
  };

  if (javaPath) {
    launchOptions.javaPath = javaPath;
  }

  if (settings.jvmArgs && settings.jvmArgs.trim()) {
    launchOptions.customArgs = settings.jvmArgs.trim().split(/\s+/);
  }

  if (serverTarget && serverTarget.host) {
    const port = Number(serverTarget.port || 25565);
    const minorVer = parseInt(String(profile.mcVersion).split('.')[1] || '20', 10);
    if (minorVer >= 20) {
      launchOptions.quickPlay = {
        type: 'multiplayer',
        identifier: `${serverTarget.host}:${port}`
      };
    } else {
      launchOptions.customLaunchArgs = [
        ...(launchOptions.customLaunchArgs || []),
        '--server',
        serverTarget.host,
        '--port',
        String(port)
      ];
    }
    onLog(`[Server] Avto-ulanish: ${serverTarget.host}:${port}`);
  }

  launcher.on('debug', (e) => {
    onLog(`[Debug] ${e}`);
  });

  launcher.on('data', (e) => {
    const line = String(e).trim();
    if (line) onLog(line);
  });

  launcher.on('progress', (e) => {
    const pct = e.total > 0 ? Math.min(100, Math.round((e.task / e.total) * 100)) : 0;
    onProgress({
      type: e.type || 'files',
      task: e.task || 0,
      total: e.total || 0,
      percent: pct
    });
    onStatus('downloading', `${e.type || 'Fayllar'} yuklanmoqda: ${pct}%`);
  });

  launcher.on('download-status', (e) => {
    if (e.current && e.total) {
      const pct = Math.min(100, Math.round((e.current / e.total) * 100));
      onStatus('downloading', `${e.name || 'Resurs'} (${pct}%)`);
    }
  });

  launcher.on('close', (code) => {
    activeProcess = null;
    onLog(`[Hyper Launcher] O'yin yopildi (kod: ${code})`);
    onClose(code);
  });

  onStatus('launching', 'Minecraft ishga tushirilmoqda...');
  if (state) {
    await syncCosmeticsToInstance({
      gameRoot,
      profileId: profile.id,
      state,
      account,
      onLog
    }).catch(() => {});
  }
  activeProcess = await launcher.launch(launchOptions);
  if (activeProcess) {
    onStatus('running', 'Minecraft ishlamoqda!');
  }
  return { launched: true };
}

function killActiveMinecraft() {
  if (activeProcess && !activeProcess.killed) {
    try {
      activeProcess.kill('SIGTERM');
    } catch (_) {}
    activeProcess = null;
    return true;
  }
  return false;
}

module.exports = {
  detectJavaInstallations,
  getMinecraftVersions,
  syncBundledMods,
  launchMinecraft,
  killActiveMinecraft
};
