const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const MODRINTH_HEADERS = {
  'User-Agent': 'Hyper-Launcher/1.0.0 (contact@hyperlauncher.local)'
};

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: MODRINTH_HEADERS, timeout: 10000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchJson(res.headers.location).then(resolve).catch(reject);
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (raw += d));
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Request timeout'));
    });
  });
}

function downloadFile(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const req = https.get(url, { headers: MODRINTH_HEADERS, timeout: 25000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadFile(res.headers.location, destPath, onProgress).then(resolve).catch(reject);
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`Download failed: HTTP ${res.statusCode}`));
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let downloaded = 0;
      const file = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        downloaded += chunk.length;
        if (onProgress && total > 0) {
          onProgress(Math.round((downloaded / total) * 100));
        }
      });
      res.pipe(file);
      file.on('finish', () => {
        file.close(() => resolve(destPath));
      });
      file.on('error', (err) => {
        fs.unlink(destPath, () => reject(err));
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Download timeout')));
  });
}

async function searchModrinth({ query = '', projectType = 'mod', loader = '', mcVersion = '', category = '', limit = 24, offset = 0 }) {
  const facets = [];
  if (projectType) facets.push([`project_type:${projectType}`]);
  if (loader && loader !== 'vanilla' && projectType === 'mod') {
    facets.push([`categories:${loader}`]);
  }
  if (mcVersion) facets.push([`versions:${mcVersion}`]);
  if (category && category !== 'all') facets.push([`categories:${category}`]);

  const params = new URLSearchParams({
    query: query.trim(),
    limit: String(limit),
    offset: String(offset),
    index: query.trim() ? 'relevance' : 'downloads'
  });
  if (facets.length > 0) {
    params.set('facets', JSON.stringify(facets));
  }

  const data = await fetchJson(`https://api.modrinth.com/v2/search?${params.toString()}`);
  return (data.hits || []).map((hit) => ({
    id: hit.project_id,
    slug: hit.slug,
    title: hit.title,
    description: hit.description,
    author: hit.author,
    iconUrl: hit.icon_url,
    downloads: hit.downloads,
    categories: hit.categories || [],
    projectType: hit.project_type,
    versions: hit.versions || [],
    latestVersion: hit.latest_version
  }));
}

async function installModrinthProject({ projectId, projectType = 'mod', loader = 'fabric', mcVersion = '1.20.4', targetDir }) {
  const versions = await fetchJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`);
  if (!Array.isArray(versions) || versions.length === 0) {
    throw new Error('Mos versiya topilmadi');
  }

  let matched = versions.find((v) => {
    const verOk = !mcVersion || (v.game_versions || []).includes(mcVersion);
    const loaderOk =
      projectType !== 'mod' ||
      !loader ||
      loader === 'vanilla' ||
      (v.loaders || []).includes(loader);
    return verOk && loaderOk;
  });

  if (!matched) {
    matched = versions.find((v) => !mcVersion || (v.game_versions || []).includes(mcVersion)) || versions[0];
  }

  const primaryFile = matched.files?.find((f) => f.primary) || matched.files?.[0];
  if (!primaryFile || !primaryFile.url) {
    throw new Error('Yuklab olish fayli topilmadi');
  }

  const subFolder =
    projectType === 'shader'
      ? 'shaderpacks'
      : projectType === 'resourcepack'
        ? 'resourcepacks'
        : 'mods';

  const folderPath = path.join(targetDir, subFolder);
  fs.mkdirSync(folderPath, { recursive: true });
  const destPath = path.join(folderPath, primaryFile.filename);

  await downloadFile(primaryFile.url, destPath);
  return {
    filename: primaryFile.filename,
    path: destPath,
    versionNumber: matched.version_number,
    subFolder
  };
}

function listProfileFiles(profileDir, subFolder = 'mods') {
  const folder = path.join(profileDir, subFolder);
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true });
    return [];
  }
  const entries = fs.readdirSync(folder, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && /\.(jar|zip)(\.disabled)?$/i.test(e.name))
    .map((e) => {
      const fullPath = path.join(folder, e.name);
      const stat = fs.statSync(fullPath);
      const disabled = e.name.toLowerCase().endsWith('.disabled');
      const displayName = e.name.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, '');
      return {
        filename: e.name,
        displayName,
        disabled,
        size: stat.size,
        updatedAt: stat.mtimeMs,
        path: fullPath
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function toggleModFile(profileDir, filename, subFolder = 'mods') {
  const folder = path.join(profileDir, subFolder);
  const currentPath = path.join(folder, filename);
  if (!fs.existsSync(currentPath)) {
    throw new Error('Fayl topilmadi');
  }
  const isDisabled = filename.toLowerCase().endsWith('.disabled');
  const nextName = isDisabled ? filename.replace(/\.disabled$/i, '') : `${filename}.disabled`;
  const nextPath = path.join(folder, nextName);
  fs.renameSync(currentPath, nextPath);
  return { filename: nextName, disabled: !isDisabled };
}

function deleteModFile(profileDir, filename, subFolder = 'mods') {
  const filePath = path.join(profileDir, subFolder, filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  return true;
}

/**
 * Pure-Node ZIP reader (reads End of Central Directory & Central Directory headers)
 * so we can inspect any .jar mod without external dependencies.
 */
function readZipEntries(jarPath) {
  const buf = fs.readFileSync(jarPath);
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Yaroqli ZIP/JAR arxivi emas (EOCD topilmadi)');
  }

  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();

  for (let i = 0; i < cdCount && cdOffset + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cdOffset + 10);
    const compSize = buf.readUInt32LE(cdOffset + 20);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');

    entries.set(name, { name, method, compSize, localOffset });
    cdOffset += 46 + nameLen + extraLen + commentLen;
  }

  const readEntry = (entryName) => {
    const e = entries.get(entryName);
    if (!e) return null;
    if (buf.readUInt32LE(e.localOffset) !== 0x04034b50) return null;
    const lNameLen = buf.readUInt16LE(e.localOffset + 26);
    const lExtraLen = buf.readUInt16LE(e.localOffset + 28);
    const dataStart = e.localOffset + 30 + lNameLen + lExtraLen;
    const slice = buf.subarray(dataStart, dataStart + e.compSize);
    if (e.method === 0) return slice;
    if (e.method === 8) return zlib.inflateRawSync(slice);
    return null;
  };

  return { entries, readEntry };
}

function inspectJarMod(jarPath, modsFolder = null) {
  const filename = path.basename(jarPath);
  const report = {
    filename,
    validZip: false,
    loader: 'unknown',
    modId: null,
    modName: null,
    version: null,
    mcConstraint: null,
    requiresFabricApi: false,
    hasFabricApiInFolder: false,
    javaMajor: null,
    hasMixins: false,
    unremappedDetected: false,
    classCount: 0,
    status: 'error', // 'ok' | 'warning' | 'error'
    issues: []
  };

  try {
    const { entries, readEntry } = readZipEntries(jarPath);
    report.validZip = true;

    const allNames = Array.from(entries.keys());
    const classNames = allNames.filter((n) => n.endsWith('.class'));
    report.classCount = classNames.length;

    const fabricJsonBuf = readEntry('fabric.mod.json');
    const forgeTomlBuf = readEntry('META-INF/mods.toml');
    const neoforgeTomlBuf = readEntry('META-INF/neoforge.mods.toml');

    if (fabricJsonBuf) {
      report.loader = 'fabric';
      try {
        const meta = JSON.parse(fabricJsonBuf.toString('utf8'));
        report.modId = meta.id || null;
        report.modName = meta.name || meta.id || filename;
        report.version = meta.version || null;
        report.mcConstraint = meta.depends?.minecraft || null;
        report.requiresFabricApi = Boolean(meta.depends?.['fabric-api'] || meta.depends?.fabric);
        report.hasMixins = Array.isArray(meta.mixins) && meta.mixins.length > 0;
        if (!meta.entrypoints || Object.keys(meta.entrypoints).length === 0) {
          report.issues.push("fabric.mod.json ichida 'entrypoints' (client/main) ko'rsatilmagan — mod o'yinda ishga tushmaydi.");
        }
      } catch (e) {
        report.issues.push(`fabric.mod.json JSON formati buzilgan: ${e.message}`);
      }
    } else if (neoforgeTomlBuf) {
      report.loader = 'neoforge';
      report.modName = filename;
    } else if (forgeTomlBuf) {
      report.loader = 'forge';
      report.modName = filename;
    } else {
      report.issues.push(
        "JAR ichida fabric.mod.json yoki mods.toml yo'q — Minecraft loader bu faylni mod sifatida tanimaydi."
      );
    }

    // Inspect first few .class files for Java version & unremapped Mojang/Yarn names
    let checked = 0;
    for (const clsName of classNames) {
      if (checked >= 12) break;
      const clsBuf = readEntry(clsName);
      if (!clsBuf || clsBuf.length < 8) continue;
      checked++;
      if (clsBuf.readUInt32BE(0) === 0xcafebabe && !report.javaMajor) {
        const major = clsBuf.readUInt16BE(6);
        report.javaMajor = major >= 45 ? major - 44 : null;
      }
      const ascii = clsBuf.toString('latin1');
      if (
        report.loader === 'fabric' &&
        (ascii.includes('net/minecraft/client/MinecraftClient') ||
          ascii.includes('net/minecraft/client/gui/DrawContext') ||
          ascii.includes('net/minecraft/client/Minecraft;'))
      ) {
        report.unremappedDetected = true;
      }
    }

    if (report.unremappedDetected) {
      report.issues.push(
        "KRITIK XATO: .class fayllar Fabric Intermediary (class_310) formatiga remap qilinmagan (Gradle + Fabric Loom siz oddiy javac bilan yig'ilgan). Shu sababli bu .jar hech qaysi launcherda ishlamaydi!"
      );
    }

    if (report.classCount === 0) {
      report.issues.push("JAR ichida bitta ham .class Java kodi topilmadi.");
    }

    if (modsFolder && fs.existsSync(modsFolder) && report.loader === 'fabric') {
      const siblingJars = fs.readdirSync(modsFolder);
      report.hasFabricApiInFolder = siblingJars.some(
        (f) => /fabric-api/i.test(f) && /\.jar$/i.test(f)
      );
      if (report.requiresFabricApi && !report.hasFabricApiInFolder) {
        report.issues.push(
          "Ushbu mod 'fabric-api' ni talab qiladi, lekin mods/ papkasida fabric-api .jar topilmadi."
        );
      }
    }

    if (report.issues.length === 0) {
      report.status = 'ok';
    } else if (report.unremappedDetected || !fabricJsonBuf && report.loader === 'unknown' || report.classCount === 0) {
      report.status = 'error';
    } else {
      report.status = 'warning';
    }
  } catch (err) {
    report.issues.push(err.message || "JAR faylni o'qib bo'lmadi");
    report.status = 'error';
  }

  return report;
}

function hasFabricApiInstalled(profileDir) {
  const modsDir = path.join(profileDir, 'mods');
  if (!fs.existsSync(modsDir)) return false;
  const files = fs.readdirSync(modsDir);
  return files.some((f) => /fabric-api/i.test(f) && /\.jar$/i.test(f));
}

function importLocalJar(profileDir, sourcePath) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('Manba fayl topilmadi');
  }
  const modsDir = path.join(profileDir, 'mods');
  fs.mkdirSync(modsDir, { recursive: true });
  const filename = path.basename(sourcePath);
  const destPath = path.join(modsDir, filename);
  fs.copyFileSync(sourcePath, destPath);
  return { filename, path: destPath, inspection: inspectJarMod(destPath, modsDir) };
}

function importDotMinecraftMods(profileDir, appDataDir) {
  const srcMods = path.join(appDataDir, '.minecraft', 'mods');
  if (!fs.existsSync(srcMods)) {
    throw new Error('.minecraft/mods papkasi topilmadi');
  }
  const destMods = path.join(profileDir, 'mods');
  fs.mkdirSync(destMods, { recursive: true });
  const jars = fs.readdirSync(srcMods).filter((f) => /\.jar$/i.test(f));
  let copied = 0;
  for (const f of jars) {
    const dest = path.join(destMods, f);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(path.join(srcMods, f), dest);
      copied++;
    }
  }
  return { totalFound: jars.length, copied };
}

function parseSemver(v) {
  const parts = String(v || '').replace(/[^0-9.]/g, '').split('.');
  return [
    parseInt(parts[0] || '1', 10) || 1,
    parseInt(parts[1] || '0', 10) || 0,
    parseInt(parts[2] || '0', 10) || 0
  ];
}

function cmpSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function matchesSingleConstraint(mcVersion, rule) {
  const r = String(rule || '').trim();
  if (!r || r === '*') return true;
  const target = parseSemver(mcVersion);

  if (r.startsWith('~')) {
    const base = parseSemver(r.slice(1));
    // Fabric ~1.20.4 means >=1.20.4 and <1.21.0
    const nextMinor = [base[0], base[1] + 1, 0];
    return cmpSemver(target, base) >= 0 && cmpSemver(target, nextMinor) < 0;
  }
  if (r.startsWith('^')) {
    const base = parseSemver(r.slice(1));
    const nextMajor = [base[0] + 1, 0, 0];
    return cmpSemver(target, base) >= 0 && cmpSemver(target, nextMajor) < 0;
  }
  if (r.endsWith('.x')) {
    const prefix = r.slice(0, -2).split('.').map((n) => parseInt(n, 10));
    return target[0] === (prefix[0] ?? 1) && (prefix.length < 2 || target[1] === prefix[1]);
  }
  if (r.startsWith('>=')) return cmpSemver(target, parseSemver(r.slice(2))) >= 0;
  if (r.startsWith('<=')) return cmpSemver(target, parseSemver(r.slice(2))) <= 0;
  if (r.startsWith('>')) return cmpSemver(target, parseSemver(r.slice(1))) > 0;
  if (r.startsWith('<')) return cmpSemver(target, parseSemver(r.slice(1))) < 0;
  if (r.startsWith('=')) return cmpSemver(target, parseSemver(r.slice(1))) === 0;

  return cmpSemver(target, parseSemver(r)) === 0;
}

function isMcVersionCompatible(mcVersion, constraint) {
  if (!constraint || !mcVersion) return true;
  if (Array.isArray(constraint)) {
    return constraint.some((c) => isMcVersionCompatible(mcVersion, c));
  }
  const tokens = String(constraint).trim().split(/\s+/);
  return tokens.every((t) => matchesSingleConstraint(mcVersion, t));
}

module.exports = {
  searchModrinth,
  installModrinthProject,
  listProfileFiles,
  toggleModFile,
  deleteModFile,
  inspectJarMod,
  isMcVersionCompatible,
  hasFabricApiInstalled,
  importLocalJar,
  importDotMinecraftMods,
  downloadFile,
  fetchJson
};
