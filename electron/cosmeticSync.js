const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const zlib = require('zlib');

const catalog = require('./cosmeticsCatalog.json');

// Minimal pure-Node PNG encoder for offline skin/cape fallbacks
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // None filter
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function parseHexRgba(hex, alpha = 255) {
  const s = String(hex || '#ffffff').replace('#', '');
  const full = s.length === 3 ? `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}` : s;
  const n = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255, alpha];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

function fillRectRgba(buf, imgW, imgH, x, y, w, h, rgba) {
  for (let py = y; py < y + h; py++) {
    if (py < 0 || py >= imgH) continue;
    for (let px = x; px < x + w; px++) {
      if (px < 0 || px >= imgW) continue;
      const idx = (py * imgW + px) * 4;
      buf[idx] = rgba[0];
      buf[idx + 1] = rgba[1];
      buf[idx + 2] = rgba[2];
      buf[idx + 3] = rgba[3];
    }
  }
}

function generateFallbackSkinPng(palette = {}) {
  const W = 64;
  const H = 64;
  const buf = Buffer.alloc(W * H * 4, 0);
  const skin = parseHexRgba(palette.skin || '#f1c27d');
  const hair = parseHexRgba(palette.hair || '#1e1b2e');
  const eyes = parseHexRgba(palette.eyes || '#10b981');
  const shirt = parseHexRgba(palette.shirt || '#1e293b');
  const accent = parseHexRgba(palette.accent || '#e11d48');
  const pants = parseHexRgba(palette.pants || '#0f172a');
  const shoes = parseHexRgba(palette.shoes || '#090d16');

  // Head + face + eyes + hair top
  fillRectRgba(buf, W, H, 0, 0, 32, 16, skin);
  fillRectRgba(buf, W, H, 8, 8, 8, 3, hair);
  fillRectRgba(buf, W, H, 0, 8, 8, 4, hair);
  fillRectRgba(buf, W, H, 16, 8, 16, 4, hair);
  fillRectRgba(buf, W, H, 8, 0, 8, 8, hair);
  fillRectRgba(buf, W, H, 9, 12, 2, 1, [255, 255, 255, 255]);
  fillRectRgba(buf, W, H, 13, 12, 2, 1, [255, 255, 255, 255]);
  fillRectRgba(buf, W, H, 10, 12, 1, 1, eyes);
  fillRectRgba(buf, W, H, 13, 12, 1, 1, eyes);

  // Body
  fillRectRgba(buf, W, H, 16, 16, 24, 16, shirt);
  fillRectRgba(buf, W, H, 22, 22, 4, 4, accent);
  fillRectRgba(buf, W, H, 20, 29, 8, 1, accent);

  // Arms
  fillRectRgba(buf, W, H, 40, 16, 16, 16, shirt);
  fillRectRgba(buf, W, H, 44, 28, 4, 4, skin);
  fillRectRgba(buf, W, H, 32, 48, 16, 16, shirt);
  fillRectRgba(buf, W, H, 36, 60, 4, 4, skin);

  // Legs
  fillRectRgba(buf, W, H, 0, 16, 16, 16, pants);
  fillRectRgba(buf, W, H, 4, 28, 8, 4, shoes);
  fillRectRgba(buf, W, H, 16, 48, 16, 16, pants);
  fillRectRgba(buf, W, H, 20, 60, 8, 4, shoes);

  return encodeRgbaPng(W, H, buf);
}

function generateCapePng(capeConfig) {
  if (!capeConfig) return null;
  const W = 64;
  const H = 32;
  const buf = Buffer.alloc(W * H * 4);
  const top = parseHexRgba(capeConfig.topColor || '#059669');
  const bot = parseHexRgba(capeConfig.bottomColor || '#022c22');
  const border = parseHexRgba(capeConfig.borderColor || '#34d399');
  const emblem = parseHexRgba(capeConfig.emblemColor || '#ffffff');

  for (let y = 0; y < H; y++) {
    const t = Math.min(1, y / 17);
    const r = Math.round(top[0] + (bot[0] - top[0]) * t);
    const g = Math.round(top[1] + (bot[1] - top[1]) * t);
    const b = Math.round(top[2] + (bot[2] - top[2]) * t);
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = 255;
    }
  }

  fillRectRgba(buf, W, H, 1, 1, 10, 1, border);
  fillRectRgba(buf, W, H, 1, 15, 10, 1, border);
  fillRectRgba(buf, W, H, 1, 1, 1, 15, border);
  fillRectRgba(buf, W, H, 10, 1, 1, 15, border);

  // Diamond crest
  fillRectRgba(buf, W, H, 5, 4, 2, 1, emblem);
  fillRectRgba(buf, W, H, 4, 5, 1, 3, emblem);
  fillRectRgba(buf, W, H, 7, 5, 1, 3, emblem);
  fillRectRgba(buf, W, H, 3, 7, 1, 3, emblem);
  fillRectRgba(buf, W, H, 8, 7, 1, 3, emblem);
  fillRectRgba(buf, W, H, 4, 9, 1, 3, emblem);
  fillRectRgba(buf, W, H, 7, 9, 1, 3, emblem);
  fillRectRgba(buf, W, H, 5, 12, 2, 1, emblem);
  fillRectRgba(buf, W, H, 5, 7, 2, 2, emblem);

  return encodeRgbaPng(W, H, buf);
}

function isPngBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 16 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

async function downloadPngBuffer(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'HyperLauncher/1.0' },
      signal: controller.signal
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return isPngBuffer(buf) ? buf : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function decodeDataUrlPng(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/png;base64,(.+)$/i);
  if (!match) return null;
  const buf = Buffer.from(match[1], 'base64');
  return isPngBuffer(buf) ? buf : null;
}

function extractNameMcNick(skin) {
  if (!skin) return '';
  if (skin.namemcNick && /^[A-Za-z0-9_]{3,16}$/.test(skin.namemcNick)) {
    return skin.namemcNick;
  }
  const fromProfile = String(skin.namemcUrl || '').match(/namemc\.com\/profile\/([A-Za-z0-9_]{3,16})/i);
  if (fromProfile) return fromProfile[1];
  const fromRemote = String(skin.remoteUrl || '').match(/\/skin\/([A-Za-z0-9_]{3,16})(?:\.png)?$/i);
  if (fromRemote) return fromRemote[1];
  const fromName = String(skin.name || '').match(/^([A-Za-z0-9_]{3,16})(?:\s*\(NameMC\))?$/i);
  if (fromName) return fromName[1];
  return '';
}

function postPortalJson(portalUrl, endpointPath, body) {
  const base = String(portalUrl || 'https://hyper-launcher.onrender.com').replace(/\/+$/, '');
  const target = `${base}${endpointPath}`;
  const client = target.startsWith('https') ? https : http;
  const payload = JSON.stringify(body);
  return new Promise((resolve) => {
    try {
      const req = client.request(
        target,
        {
          method: 'POST',
          timeout: 3500,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload)
          }
        },
        (res) => {
          res.resume();
          resolve(res.statusCode < 400);
        }
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.write(payload);
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function sha1Short(buf) {
  if (!buf || buf.length === 0) return '';
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
}

async function syncCosmeticsToInstance({ gameRoot, profileId, state, account, onLog }) {
  if (!gameRoot || !profileId || !state) return { ok: false };
  const activeAccount =
    account ||
    state.accounts?.find((a) => a.id === state.activeAccountId) ||
    state.accounts?.[0] ||
    { username: 'HyperPlayer', hyperId: 'HY-100001' };

  const skinId = state.activeSkinId || activeAccount.skinId;
  const allSkins = [...(state.customSkins || []), ...(catalog.skins || [])];
  const skin = allSkins.find((s) => s.id === skinId) || catalog.skins[0];
  const skinSourceNick = extractNameMcNick(skin);
  const equipped = state.equippedCosmetics || {};

  const findCosmetic = (slot) =>
    (catalog.cosmetics || []).find((c) => c.slot === slot && c.id === equipped[slot]) || null;

  const capeItem = findCosmetic('cape');
  const hatItem = findCosmetic('hat');
  const wingsItem = findCosmetic('wings');
  const petItem = findCosmetic('pet');
  const auraItem = findCosmetic('aura');

  const outDir = path.join(gameRoot, 'instances', profileId, 'config', 'hyper-cosmetics');
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Resolve skin PNG buffer (dataUrl -> Mojang API -> remoteUrl -> minotar -> procedural offline PNG)
  let skinBuf = decodeDataUrlPng(skin?.dataUrl);
  if (!skinBuf && skinSourceNick) {
    try {
      const pRes = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(skinSourceNick)}`, {
        headers: { 'User-Agent': 'HyperLauncher/1.0' }
      });
      if (pRes.ok) {
        const pJson = await pRes.json();
        if (pJson?.id) {
          const sRes = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${pJson.id}`);
          if (sRes.ok) {
            const sJson = await sRes.json();
            const texProp = (sJson.properties || []).find((p) => p.name === 'textures');
            if (texProp?.value) {
              const decoded = JSON.parse(Buffer.from(texProp.value, 'base64').toString('utf8'));
              const texUrl = decoded?.textures?.SKIN?.url?.replace(/^http:\/\//i, 'https://');
              if (texUrl) skinBuf = await downloadPngBuffer(texUrl);
            }
          }
        }
      }
    } catch (_) {}
  }
  if (!skinBuf && skin?.remoteUrl) {
    skinBuf = await downloadPngBuffer(skin.remoteUrl);
  }
  if (!skinBuf && skin?.dataUrl && /^https?:\/\//i.test(skin.dataUrl)) {
    skinBuf = await downloadPngBuffer(skin.dataUrl);
  }
  if (!skinBuf && skinSourceNick) {
    skinBuf = await downloadPngBuffer(`https://minotar.net/skin/${encodeURIComponent(skinSourceNick)}`);
  }
  if (!skinBuf && skin?.palette) {
    skinBuf = generateFallbackSkinPng(skin.palette);
  }
  if (!skinBuf) {
    skinBuf = generateFallbackSkinPng(catalog.skins[0]?.palette || {});
  }

  const skinPath = path.join(outDir, 'skin.png');
  fs.writeFileSync(skinPath, skinBuf);

  // 2. Resolve cape PNG buffer (or remove stale cape if unequipped)
  let capeBuf = null;
  const capePath = path.join(outDir, 'cape.png');
  if (capeItem?.capeConfig) {
    capeBuf = generateCapePng(capeItem.capeConfig);
    if (capeBuf) fs.writeFileSync(capePath, capeBuf);
  } else if (fs.existsSync(capePath)) {
    try { fs.unlinkSync(capePath); } catch (_) {}
  }

  const portalUrl = (state.settings?.portalUrl || 'https://hyper-launcher.onrender.com').replace(/\/+$/, '');

  const payloadProfile = {
    username: activeAccount.username || 'HyperPlayer',
    hyperId: activeAccount.hyperId || 'HY-100001',
    model: skin?.model === 'slim' ? 'slim' : 'classic',
    skinSourceNick,
    hasCustomSkin: true,
    hasCape: Boolean(capeBuf),
    skinHash: sha1Short(skinBuf),
    capeHash: sha1Short(capeBuf),
    hatId: hatItem?.id || '',
    hat: hatItem?.hatType || '',
    hatColor: hatItem?.color || '#fbbf24',
    wingsId: wingsItem?.id || '',
    wings: wingsItem?.wingType || '',
    wingsColor: wingsItem?.color || '#a855f7',
    petId: petItem?.id || '',
    pet: petItem?.mobType || '',
    petColor: petItem?.color || '#fbbf24',
    capeId: capeItem?.id || '',
    auraId: auraItem?.id || '',
    aura: auraItem?.id ? auraItem.id.replace('aura-', '') : '',
    auraColor: auraItem?.color || '#10b981',
    portalUrl,
    autoServerSkin: state.settings?.autoServerSkin !== false,
    updatedAt: Date.now()
  };

  const profileJsonStr = JSON.stringify(payloadProfile, null, 2);
  fs.writeFileSync(path.join(outDir, 'profile.json'), profileJsonStr, 'utf8');

  // Mirror synced skin & cosmetics to any other existing instances so switching profiles works too
  try {
    const instancesRoot = path.join(gameRoot, 'instances');
    if (fs.existsSync(instancesRoot)) {
      for (const d of fs.readdirSync(instancesRoot, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name === profileId) continue;
        const otherDir = path.join(instancesRoot, d.name, 'config', 'hyper-cosmetics');
        fs.mkdirSync(otherDir, { recursive: true });
        fs.writeFileSync(path.join(otherDir, 'skin.png'), skinBuf);
        if (capeBuf) {
          fs.writeFileSync(path.join(otherDir, 'cape.png'), capeBuf);
        } else if (fs.existsSync(path.join(otherDir, 'cape.png'))) {
          try { fs.unlinkSync(path.join(otherDir, 'cape.png')); } catch (_) {}
        }
        fs.writeFileSync(path.join(otherDir, 'profile.json'), profileJsonStr, 'utf8');
      }
    }
  } catch (_) {}

  if (typeof onLog === 'function') {
    const activeParts = [
      skin?.name || 'Skin',
      hatItem?.name,
      wingsItem?.name,
      petItem?.name,
      capeItem?.name,
      auraItem?.name
    ].filter(Boolean);
    onLog(`[Kosmetika] O'yin ichiga tayyorlandi: ${activeParts.join(' + ')}`);
  }

  // 3. Push live profile + PNGs to Hyper Portal so other Hyper Client players on servers see it too
  const portalOk = await postPortalJson(portalUrl, '/api/cosmetics/profile', {
    mcUsername: payloadProfile.username,
    hyperId: payloadProfile.hyperId,
    model: payloadProfile.model,
    skinSourceNick: payloadProfile.skinSourceNick,
    hat: payloadProfile.hat,
    hatColor: payloadProfile.hatColor,
    wings: payloadProfile.wings,
    wingsColor: payloadProfile.wingsColor,
    pet: payloadProfile.pet,
    petColor: payloadProfile.petColor,
    capeId: payloadProfile.capeId,
    aura: payloadProfile.aura,
    auraColor: payloadProfile.auraColor,
    skinHash: payloadProfile.skinHash,
    capeHash: payloadProfile.capeHash,
    skinBase64: skinBuf.toString('base64'),
    capeBase64: capeBuf ? capeBuf.toString('base64') : null
  });

  if (portalOk && typeof onLog === 'function') {
    onLog(`[Kosmetika Sync] Server tarmog'iga (${portalUrl}) yuklandi!`);
  }

  return { ok: true, profile: payloadProfile, portalSynced: portalOk };
}

module.exports = {
  syncCosmeticsToInstance,
  extractNameMcNick,
  generateFallbackSkinPng,
  generateCapePng
};
