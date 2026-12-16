const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readDb, writeDb, getOrCreateUser } = require('./db');
const { applyAdminGive } = require('./adminGive');
const { verifyTelegramWidgetHash, sendTelegramMessage } = require('./telegramAuth');
const { startTelegramBotPolling } = require('./telegramBot');
const { pingMinecraftServer } = require('../electron/serverPinger');

const FEATURED_SERVERS = [
  { id: 'srv-hyper-main', name: 'Hyper Main Hub', host: 'mc.hypixel.net', port: 25565, mode: 'Survival / SkyBlock' },
  { id: 'srv-anarchy', name: 'SilkRoad SMP & Anarchy', host: 'play.cubecraft.net', port: 25565, mode: 'SMP / Klanlar' }
];

const PORT = Number(process.env.PORT || process.env.PORTAL_PORT || 4000);
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || 'HyperDonateBot';
const ADMIN_TELEGRAM = process.env.ADMIN_TELEGRAM || 'Muzaffar20112011';
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'HYPER-ADMIN-2026';
const ALLOW_DEMO_CONFIRM = process.env.DEMO_PAYMENTS === 'true';

const CATALOG = {
  coins: [
    { id: 'coins-500', coins: 500, bonus: 0, priceUzs: 15000, priceLabel: "15,000 so'm", usd: '$1.50' },
    { id: 'coins-1500', coins: 1500, bonus: 250, priceUzs: 39000, priceLabel: "39,000 so'm", usd: '$3.90', popular: true },
    { id: 'coins-5000', coins: 5000, bonus: 1000, priceUzs: 99000, priceLabel: "99,000 so'm", usd: '$9.90' },
    { id: 'coins-12000', coins: 12000, bonus: 3000, priceUzs: 199000, priceLabel: "199,000 so'm", usd: '$19.90' }
  ],
  pro: [
    {
      id: 'monthly',
      name: 'PRO Oylik',
      duration: '30 kun',
      priceUzs: 35000,
      priceLabel: "35,000 so'm",
      usd: '$3.50',
      bonusCoins: 150,
      perks: ['Barcha PRO plash va qanotlar', 'Animatsiyali fonlar', 'Navbatsiz server kirish']
    },
    {
      id: 'yearly',
      name: 'PRO Yillik',
      duration: '365 kun',
      priceUzs: 150000,
      priceLabel: "150,000 so'm",
      usd: '$15.00',
      bonusCoins: 500,
      popular: true,
      perks: ['Oylik rejaning barcha imkoniyati', '+500 Bonus Coin', 'HD Skin & Plash yuklash']
    },
    {
      id: 'lifetime',
      name: 'PRO Umrbod',
      duration: 'Cheksiz',
      priceUzs: 200000,
      priceLabel: "200,000 so'm",
      usd: '$20.00',
      bonusCoins: 2500,
      perks: ['Abadiy PRO status', '+2,500 Bonus Coin', 'VIP qo\'llab-quvvatlash']
    }
  ],
  cosmetics: [
    {
      id: 'cape-nebula',
      name: 'Koinot Nebula Plashi',
      slot: 'Plash',
      rarity: 'NADIR',
      priceUzs: 19000,
      priceLabel: "19,000 so'm",
      usd: '$1.90',
      description: 'End yulduzlari bilan bezatilgan 3D plash'
    },
    {
      id: 'cape-inferno',
      name: 'Olovli Ajdar Plashi',
      slot: 'Plash',
      rarity: 'EPIK',
      priceUzs: 29000,
      priceLabel: "29,000 so'm",
      usd: '$2.90',
      description: 'Nether alangasi uslubidagi epik plash'
    },
    {
      id: 'wings-dragon',
      name: 'Ender Ajdar Qanotlari',
      slot: 'Qanot',
      rarity: 'EPIK',
      priceUzs: 39000,
      priceLabel: "39,000 so'm",
      usd: '$3.90',
      description: 'Orqa qismda ko\'rinadigan qora-binafsha qanotlar'
    },
    {
      id: 'hat-crown',
      name: 'Qirollik Toji',
      slot: 'Toj',
      rarity: 'NADIR',
      priceUzs: 25000,
      priceLabel: "25,000 so'm",
      usd: '$2.50',
      description: 'Oltin va zumrad toshli bosh toj'
    }
  ]
};

const DISCOUNT_COOLDOWN_MS = 10 * 24 * 60 * 60 * 1000;
const DISCOUNT_PROMOS = {
  HYPER2011: { code: 'HYPER2011', percent: 20, label: '20% Chegirma (har 10 kunda 1 marta)' }
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(payload));
}

function isValidPngBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 16 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

const COSMETIC_STORE_DIR = path.join(__dirname, 'data', 'cosmetics');
const cosmeticsLiveMap = new Map();

function sanitizeMcKey(name) {
  return String(name || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
}

function loadCosmeticRecord(mcKey) {
  if (!mcKey) return null;
  if (cosmeticsLiveMap.has(mcKey)) return cosmeticsLiveMap.get(mcKey);
  const metaPath = path.join(COSMETIC_STORE_DIR, `${mcKey}.json`);
  if (!fs.existsSync(metaPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    cosmeticsLiveMap.set(mcKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function readBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function createServer() {
  const publicDir = path.join(__dirname, 'public');

  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      });
      return res.end();
    }

    const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = parsedUrl.pathname;

    try {
      // API Routes
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          service: 'Hyper Launcher Web & Donate Portal',
          telegramBotConfigured: Boolean(BOT_TOKEN),
          botUsername: BOT_USERNAME,
          adminTelegram: ADMIN_TELEGRAM
        });
      }

      if (pathname === '/api/catalog' && req.method === 'GET') {
        return sendJson(res, 200, { ...CATALOG, adminTelegram: ADMIN_TELEGRAM });
      }

      if (pathname === '/download/zip' && req.method === 'GET') {
        const zipPath = path.resolve(__dirname, '..', '..', 'Hyper-Launcher.zip');
        if (fs.existsSync(zipPath)) {
          const stat = fs.statSync(zipPath);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Length': stat.size,
            'Content-Disposition': 'attachment; filename="Hyper-Launcher.zip"'
          });
          return fs.createReadStream(zipPath).pipe(res);
        }
        return sendJson(res, 404, { error: 'Hyper-Launcher.zip topilmadi' });
      }

      if (pathname === '/download/launcher' && req.method === 'GET') {
        const distDir = path.join(__dirname, '..', 'dist-electron');
        if (fs.existsSync(distDir)) {
          const exeFiles = fs
            .readdirSync(distDir)
            .filter((f) => f.toLowerCase().endsWith('.exe'))
            .sort((a, b) => (a.toLowerCase().includes('setup') ? -1 : 1));
          if (exeFiles.length > 0) {
            const fileName = exeFiles[0];
            const exePath = path.join(distDir, fileName);
            const stat = fs.statSync(exePath);
            res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
              'Content-Length': stat.size,
              'Content-Disposition': `attachment; filename="${fileName}"`
            });
            return fs.createReadStream(exePath).pipe(res);
          }
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(
          `<!doctype html><html lang="uz"><body style="background:#070a12;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px"><div style="max-width:520px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:20px;padding:28px"><h2>Hali .exe fayl yig'ilmagan</h2><p style="color:#94a3b8;line-height:1.6">Loyiha papkasida <b>BUILD_EXE.bat</b> ga 2 marta bosing (yoki <code>npm run build:exe</code>) — keyin bu havola avtomatik <b>Hyper Launcher .exe</b> ni yuklab beradi.</p><div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:18px"><a href="/download/zip" style="background:#10b981;color:#052e16;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:700">📦 ZIP Arxivni Yuklab Olish</a><a href="/" style="background:rgba(255,255,255,0.1);color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:700">← Bosh sahifaga</a></div></div></body></html>`
        );
      }

      if (pathname === '/api/cosmetics/profile' && req.method === 'POST') {
        const body = await readBody(req, 2 * 1024 * 1024);
        const mcUsername = String(body.mcUsername || '').trim();
        const mcKey = sanitizeMcKey(mcUsername);
        if (!mcKey) return sendJson(res, 400, { error: 'mcUsername talab qilinadi' });

        fs.mkdirSync(COSMETIC_STORE_DIR, { recursive: true });
        let hasCustomSkin = false;
        let hasCape = false;

        if (typeof body.skinBase64 === 'string' && body.skinBase64.length > 0) {
          const skinBuf = Buffer.from(body.skinBase64, 'base64');
          if (isValidPngBuffer(skinBuf)) {
            fs.writeFileSync(path.join(COSMETIC_STORE_DIR, `${mcKey}_skin.png`), skinBuf);
            hasCustomSkin = true;
          }
        }

        const capeFile = path.join(COSMETIC_STORE_DIR, `${mcKey}_cape.png`);
        if (typeof body.capeBase64 === 'string' && body.capeBase64.length > 0) {
          const capeBuf = Buffer.from(body.capeBase64, 'base64');
          if (isValidPngBuffer(capeBuf)) {
            fs.writeFileSync(capeFile, capeBuf);
            hasCape = true;
          }
        } else if (fs.existsSync(capeFile)) {
          try { fs.unlinkSync(capeFile); } catch (_) {}
        }

        const meta = {
          username: mcUsername,
          hyperId: String(body.hyperId || ''),
          model: body.model === 'slim' ? 'slim' : 'classic',
          skinSourceNick: String(body.skinSourceNick || ''),
          hat: String(body.hat || ''),
          hatColor: String(body.hatColor || '#fbbf24'),
          wings: String(body.wings || ''),
          wingsColor: String(body.wingsColor || '#a855f7'),
          pet: String(body.pet || ''),
          petColor: String(body.petColor || '#fbbf24'),
          capeId: String(body.capeId || ''),
          aura: String(body.aura || ''),
          auraColor: String(body.auraColor || '#10b981'),
          hasCustomSkin: hasCustomSkin || fs.existsSync(path.join(COSMETIC_STORE_DIR, `${mcKey}_skin.png`)),
          hasCape,
          skinHash: String(body.skinHash || ''),
          capeHash: String(body.capeHash || ''),
          updatedAt: Date.now()
        };
        fs.writeFileSync(path.join(COSMETIC_STORE_DIR, `${mcKey}.json`), JSON.stringify(meta, null, 2), 'utf8');
        cosmeticsLiveMap.set(mcKey, meta);
        return sendJson(res, 200, { ok: true, profile: meta });
      }

      if (pathname === '/api/cosmetics/batch' && req.method === 'POST') {
        const body = await readBody(req);
        const list = Array.isArray(body.usernames) ? body.usernames.slice(0, 120) : [];
        const players = {};
        for (const rawName of list) {
          const key = sanitizeMcKey(rawName);
          if (!key) continue;
          const rec = loadCosmeticRecord(key);
          if (rec) players[key] = rec;
        }
        return sendJson(res, 200, { ok: true, players });
      }

      if (pathname.startsWith('/api/cosmetics/texture/') && req.method === 'GET') {
        const rest = pathname.slice('/api/cosmetics/texture/'.length);
        const parts = rest.split('/');
        const key = sanitizeMcKey(decodeURIComponent(parts[0] || ''));
        const fileKind = parts[1] === 'cape.png' ? 'cape' : parts[1] === 'skin.png' ? 'skin' : null;
        if (!key || !fileKind) return sendJson(res, 404, { error: 'Not found' });
        const texPath = path.join(COSMETIC_STORE_DIR, `${key}_${fileKind}.png`);
        if (!fs.existsSync(texPath)) return sendJson(res, 404, { error: 'Texture not found' });
        const imgBuf = fs.readFileSync(texPath);
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': imgBuf.length,
          'Cache-Control': 'no-cache'
        });
        return res.end(imgBuf);
      }

      if (pathname === '/api/servers' && req.method === 'GET') {
        const list = await Promise.all(
          FEATURED_SERVERS.map(async (srv) => {
            const ping = await pingMinecraftServer(srv.host, srv.port, 2000).catch(() => ({ online: false }));
            return { ...srv, status: ping };
          })
        );
        return sendJson(res, 200, { servers: list });
      }

      if (pathname.startsWith('/api/player/') && pathname.endsWith('/spend') && req.method === 'POST') {
        const key = decodeURIComponent(pathname.slice('/api/player/'.length, -'/spend'.length));
        const body = await readBody(req);
        const amount = Math.max(0, Math.floor(Number(body.amount || 0)));
        const reason = String(body.reason || 'Kosmetika xaridi');
        const db = readDb();
        const user = getOrCreateUser(db, body.hyperId || key, body.mcUsername);
        if (user.coins < amount) {
          return sendJson(res, 400, { error: 'Balans yetarli emas', coins: user.coins });
        }
        user.coins -= amount;
        user.transactions.push({
          id: 'TX-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
          type: 'spend',
          amount: -amount,
          reason,
          createdAt: Date.now()
        });
        writeDb(db);
        return sendJson(res, 200, { ok: true, user });
      }

      if (pathname.startsWith('/api/player/') && pathname.endsWith('/sync') && req.method === 'POST') {
        const key = decodeURIComponent(pathname.slice('/api/player/'.length, -'/sync'.length));
        const body = await readBody(req);
        const db = readDb();
        const user = getOrCreateUser(db, body.hyperId || key, body.mcUsername);
        writeDb(db);
        const orders = db.orders
          .filter((o) => (o.hyperId || o.mcUsername).toLowerCase() === user.hyperId.toLowerCase() || o.mcUsername.toLowerCase() === user.mcUsername.toLowerCase())
          .slice(-15)
          .reverse();
        return sendJson(res, 200, { ok: true, user, orders });
      }

      if (pathname.startsWith('/api/player/') && req.method === 'GET') {
        const key = decodeURIComponent(pathname.replace('/api/player/', ''));
        const mc = parsedUrl.searchParams.get('mc');
        const db = readDb();
        const user = getOrCreateUser(db, key, mc);
        writeDb(db);
        const orders = db.orders
          .filter((o) => (o.hyperId || '').toLowerCase() === user.hyperId.toLowerCase() || o.mcUsername.toLowerCase() === user.mcUsername.toLowerCase())
          .slice(-15)
          .reverse();
        return sendJson(res, 200, { user, orders });
      }

      if (pathname === '/api/telegram/request-code' && req.method === 'POST') {
        const body = await readBody(req);
        const mcUsername = String(body.mcUsername || '').trim();
        if (!mcUsername) return sendJson(res, 400, { error: 'Minecraft nik kiritilmadi' });

        const code = 'AX-' + crypto.randomBytes(2).toString('hex').toUpperCase();
        const db = readDb();
        getOrCreateUser(db, mcUsername);
        db.linkCodes[code] = {
          mcUsername,
          expiresAt: Date.now() + 10 * 60 * 1000,
          verified: false,
          telegram: null
        };
        writeDb(db);

        return sendJson(res, 200, {
          code,
          botUsername: BOT_USERNAME,
          deepLink: `https://t.me/${BOT_USERNAME}?start=${code}`,
          botConfigured: Boolean(BOT_TOKEN)
        });
      }

      if (pathname === '/api/telegram/link-manual' && req.method === 'POST') {
        const body = await readBody(req);
        const lookup = String(body.hyperId || body.mcUsername || '').trim();
        const tgUsername = String(body.tgUsername || '').replace(/^@/, '').trim();
        const firstName = String(body.firstName || tgUsername || 'Telegram User').trim();
        if (!lookup || !tgUsername) {
          return sendJson(res, 400, { error: 'Hyper ID / Nik va Telegram @username majburiy' });
        }

        const db = readDb();
        const user = getOrCreateUser(db, lookup, body.mcUsername);
        user.telegram = {
          id: body.tgId || Math.floor(100000000 + Math.random() * 899999999),
          username: tgUsername,
          firstName,
          linkedAt: Date.now(),
          mode: BOT_TOKEN ? 'bot-verified' : 'portal-connect'
        };
        writeDb(db);
        return sendJson(res, 200, { ok: true, user });
      }

      if (pathname === '/api/telegram/widget' && req.method === 'POST') {
        const body = await readBody(req);
        const mcUsername = String(body.mcUsername || '').trim();
        const authData = body.authData;
        if (!mcUsername || !authData) {
          return sendJson(res, 400, { error: 'Noto\'g\'ri so\'rov' });
        }

        if (BOT_TOKEN && !verifyTelegramWidgetHash(authData, BOT_TOKEN)) {
          return sendJson(res, 401, { error: 'Telegram imzosi tasdiqlanmadi' });
        }

        const db = readDb();
        const user = getOrCreateUser(db, mcUsername);
        user.telegram = {
          id: authData.id,
          username: authData.username || `tg_${authData.id}`,
          firstName: authData.first_name || 'Player',
          photoUrl: authData.photo_url || null,
          linkedAt: Date.now(),
          mode: 'widget'
        };
        writeDb(db);
        return sendJson(res, 200, { ok: true, user });
      }

      if (pathname === '/api/telegram/unlink' && req.method === 'POST') {
        const body = await readBody(req);
        const db = readDb();
        const user = getOrCreateUser(db, body.mcUsername);
        user.telegram = null;
        writeDb(db);
        return sendJson(res, 200, { ok: true, user });
      }

      if (pathname === '/api/donate/create' && req.method === 'POST') {
        const body = await readBody(req);
        const { hyperId, mcUsername, kind, itemId, method } = body;
        const db = readDb();
        const user = getOrCreateUser(db, hyperId || mcUsername, mcUsername);

        let orderDetails = null;
        if (kind === 'coins') {
          const pkg = CATALOG.coins.find((c) => c.id === itemId);
          if (!pkg) return sendJson(res, 404, { error: 'Coin paketi topilmadi' });
          orderDetails = {
            title: `${pkg.coins + pkg.bonus} Coin (${pkg.priceLabel})`,
            amountUzs: pkg.priceUzs,
            coinsAdded: pkg.coins + pkg.bonus,
            proPlan: null
          };
        } else if (kind === 'pro') {
          const plan = CATALOG.pro.find((p) => p.id === itemId);
          if (!plan) return sendJson(res, 404, { error: 'PRO reja topilmadi' });
          orderDetails = {
            title: `Hyper Launcher ${plan.name} (+${plan.bonusCoins} Coin)`,
            amountUzs: plan.priceUzs,
            coinsAdded: plan.bonusCoins,
            proPlan: plan.id
          };
        } else if (kind === 'custom_coins') {
          const amount = Math.max(100, Math.min(50000, Math.floor(Number(body.coins || 500))));
          const bonus = amount >= 5000 ? Math.round(amount * 0.2) : amount >= 1500 ? Math.round(amount * 0.15) : 0;
          const priceUzs = Math.round(amount * 25);
          orderDetails = {
            title: `${(amount + bonus).toLocaleString()} Coin (${amount.toLocaleString()} + ${bonus.toLocaleString()} bonus)`,
            amountUzs,
            coinsAdded: amount + bonus,
            proPlan: null
          };
        } else if (kind === 'cosmetic') {
          const cos = CATALOG.cosmetics.find((c) => c.id === itemId);
          if (!cos) return sendJson(res, 404, { error: 'Kosmetika topilmadi' });
          orderDetails = {
            title: `${cos.name} (${cos.slot})`,
            amountUzs: cos.priceUzs,
            coinsAdded: 0,
            proPlan: null,
            cosmeticId: cos.id
          };
        } else {
          return sendJson(res, 400, { error: 'Noto\'g\'ri mahsulot turi' });
        }

        const requestedCode = String(body.promoCode || user.discountPromo?.code || '').trim().toUpperCase();
        let appliedPromo = null;
        let discountPercent = 0;
        const originalAmountUzs = orderDetails.amountUzs;
        if (requestedCode && DISCOUNT_PROMOS[requestedCode]) {
          const lastUsed = Number(user.lastPromo2011UsedAt || 0);
          const inCooldown = lastUsed > 0 && (Date.now() - lastUsed) < DISCOUNT_COOLDOWN_MS;
          if (!inCooldown) {
            discountPercent = DISCOUNT_PROMOS[requestedCode].percent;
            orderDetails.amountUzs = Math.round(originalAmountUzs * (1 - discountPercent / 100));
            appliedPromo = requestedCode;
            user.lastPromo2011UsedAt = Date.now();
            user.discountPromo = null;
          }
        }

        const order = {
          id: 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
          hyperId: user.hyperId,
          mcUsername: user.mcUsername,
          telegramId: user.telegram?.id || null,
          telegramUsername: user.telegram?.username || 'Muzaffar20112011_DM',
          kind,
          itemId,
          ...orderDetails,
          originalAmountUzs,
          discountPercent,
          promoCode: appliedPromo,
          method: method || 'Click',
          status: 'PENDING',
          createdAt: Date.now(),
          paidAt: null
        };
        db.orders.push(order);
        writeDb(db);

        return sendJson(res, 200, { ok: true, order, user });
      }

      if (pathname === '/api/donate/confirm' && req.method === 'POST') {
        const body = await readBody(req);
        if (!ALLOW_DEMO_CONFIRM && body.adminSecret !== ADMIN_SECRET) {
          return sendJson(res, 403, {
            error: "To'lov kutilmoqda! Buyurtma raqamini admin yoki Click/Payme to'lov tizimi tasdiqlashi kerak."
          });
        }
        const db = readDb();
        const order = db.orders.find((o) => o.id === body.orderId);
        if (!order) return sendJson(res, 404, { error: 'Buyurtma topilmadi' });
        if (order.status === 'PAID') return sendJson(res, 200, { ok: true, order, user: getOrCreateUser(db, order.hyperId || order.mcUsername, order.mcUsername) });

        const user = getOrCreateUser(db, order.hyperId || order.mcUsername, order.mcUsername);
        user.coins += order.coinsAdded || 0;
        if (order.proPlan) {
          user.isPro = true;
          user.proPlan = order.proPlan;
          user.proUpdatedAt = Date.now();
        }
        if (order.cosmeticId && !user.ownedCosmetics.includes(order.cosmeticId)) {
          user.ownedCosmetics.push(order.cosmeticId);
        }
        order.status = 'PAID';
        order.paidAt = Date.now();
        writeDb(db);

        if (BOT_TOKEN && order.telegramId) {
          await sendTelegramMessage(
            BOT_TOKEN,
            order.telegramId,
            `💎 <b>Donat muvaffaqiyatli qabul qilindi!</b>\n\n` +
              `🧾 Chek: <code>${order.id}</code>\n` +
              `🎮 Profil: <b>${user.mcUsername}</b>\n` +
              `📦 Mahsulot: ${order.title}\n` +
              `🪙 Yangi balans: <b>${user.coins} Coin</b>\n` +
              `${user.isPro ? `👑 PRO Status: <b>AKTIV (${user.proPlan})</b>` : ''}`
          );
        }

        return sendJson(res, 200, { ok: true, order, user });
      }

      if (pathname === '/api/admin/give' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.adminSecret !== ADMIN_SECRET) {
          return sendJson(res, 403, { error: 'Admin kaliti noto\'g\'ri' });
        }
        const result = applyAdminGive({
          targetId: body.targetId || body.hyperId,
          rewardText: body.rewardText || body.reward || '',
          mcUsername: body.mcUsername || null,
          note: body.note || 'PowerShell give'
        });
        if (!result.ok) return sendJson(res, 400, result);

        if (BOT_TOKEN && result.action === 'give' && result.user?.telegram?.id) {
          await sendTelegramMessage(
            BOT_TOKEN,
            result.user.telegram.id,
            `💎 <b>Admin tomonidan donat tasdiqlandi!</b>\n\n` +
              `🆔 ID: <code>${result.user.hyperId}</code>\n` +
              `🎁 Berildi: <b>${result.reward.label}</b>\n` +
              `🪙 Balans: <b>${result.user.coins} Coin</b>\n` +
              `${result.user.isPro ? `👑 PRO Status: <b>AKTIV (${result.user.proPlan})</b>` : ''}`
          );
        }
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/promo' && req.method === 'POST') {
        const body = await readBody(req);
        const code = String(body.code || '').trim().toUpperCase();
        const db = readDb();
        const user = getOrCreateUser(db, body.hyperId || body.mcUsername, body.mcUsername);
        const promo = DISCOUNT_PROMOS[code];
        if (!promo) {
          return sendJson(res, 404, { error: "Promokod topilmadi. Faol kod: HYPER2011 (-20%)" });
        }
        const lastUsed = Number(user.lastPromo2011UsedAt || 0);
        const elapsed = Date.now() - lastUsed;
        if (lastUsed > 0 && elapsed < DISCOUNT_COOLDOWN_MS) {
          const remMs = DISCOUNT_COOLDOWN_MS - elapsed;
          const days = Math.floor(remMs / (24 * 60 * 60 * 1000));
          const hours = Math.floor((remMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
          return sendJson(res, 400, {
            error: `HYPER2011 promokodi har 10 kunda 1 marta ishlaydi! Qolgan vaqt: ${days} kun ${hours} soat.`
          });
        }
        user.discountPromo = { code: promo.code, percent: promo.percent, activatedAt: Date.now() };
        writeDb(db);
        return sendJson(res, 200, {
          ok: true,
          reward: { code: promo.code, percent: promo.percent, label: '20% Chegirma faollashdi!' },
          user
        });
      }

      // Serve static website files
      const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.join(publicDir, safeRel);
      if (fullPath.startsWith(publicDir) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        return fs.createReadStream(fullPath).pipe(res);
      }

      // Fallback to index.html
      const indexHtml = path.join(publicDir, 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexHtml).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'Server error' });
    }
  });
}

if (require.main === module) {
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} band! Sayt allaqachon ishlayotgan bo'lishi mumkin: http://localhost:${PORT}`);
    } else {
      console.error('Server xatoligi:', err.message);
    }
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Hyper Launcher Web & Donate Portal running at http://localhost:${PORT}`);
    if (BOT_TOKEN) {
      console.log(`Telegram Bot polling active (@${BOT_USERNAME})`);
      startTelegramBotPolling(BOT_TOKEN);
    } else {
      console.log('Telegram Bot token not set (using local portal connect & deep-link code mode)');
    }
  });
}

module.exports = { createServer };
