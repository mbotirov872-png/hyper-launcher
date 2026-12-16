const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readDb, writeDb, getOrCreateUser } = require('./db');
const { verifyTelegramWidgetHash, sendTelegramMessage } = require('./telegramAuth');
const { startTelegramBotPolling } = require('./telegramBot');
const { pingMinecraftServer } = require('../electron/serverPinger');

const FEATURED_SERVERS = [
  { id: 'srv-hyper-main', name: 'Hyper Main Hub', host: 'mc.hypixel.net', port: 25565, mode: 'Survival / SkyBlock' },
  { id: 'srv-anarchy', name: 'SilkRoad SMP & Anarchy', host: 'play.cubecraft.net', port: 25565, mode: 'SMP / Klanlar' }
];

const PORT = Number(process.env.PORTAL_PORT || 4000);
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || 'HyperDonateBot';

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
      priceUzs: 29000,
      priceLabel: "29,000 so'm",
      usd: '$2.90',
      bonusCoins: 150,
      perks: ['Barcha PRO plash va qanotlar', 'Animatsiyali fonlar', 'Navbatsiz server kirish']
    },
    {
      id: 'yearly',
      name: 'PRO Yillik',
      duration: '365 kun',
      priceUzs: 199000,
      priceLabel: "199,000 so'm",
      usd: '$19.90',
      bonusCoins: 500,
      popular: true,
      perks: ['Oylik rejaning barcha imkoniyati', '+500 Bonus Coin', 'HD Skin & Plash yuklash']
    },
    {
      id: 'lifetime',
      name: 'PRO Umrbod',
      duration: 'Cheksiz',
      priceUzs: 390000,
      priceLabel: "390,000 so'm",
      usd: '$39.00',
      bonusCoins: 2500,
      perks: ['Abadiy PRO status', '+2,500 Bonus Coin', 'VIP qo\'llab-quvvatlash']
    }
  ]
};

const PROMOS = {
  HYPER2026: { coins: 500, label: '+500 Coin' },
  UZCRAFT: { coins: 1000, label: '+1,000 Coin' },
  PRO777: { proPlan: 'monthly', coins: 300, label: 'PRO (1 oy) + 300 Coin' }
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) req.destroy();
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
          botUsername: BOT_USERNAME
        });
      }

      if (pathname === '/api/catalog' && req.method === 'GET') {
        return sendJson(res, 200, CATALOG);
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
        const username = decodeURIComponent(pathname.slice('/api/player/'.length, -'/spend'.length));
        const body = await readBody(req);
        const amount = Math.max(0, Math.floor(Number(body.amount || 0)));
        const reason = String(body.reason || 'Kosmetika xaridi');
        const db = readDb();
        const user = getOrCreateUser(db, username);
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
        const username = decodeURIComponent(pathname.slice('/api/player/'.length, -'/sync'.length));
        const body = await readBody(req);
        const db = readDb();
        const user = getOrCreateUser(db, username);

        // Merge any redeemed promo codes from launcher cleanly without double-granting
        if (Array.isArray(body.redeemedCodes)) {
          for (const rawCode of body.redeemedCodes) {
            const code = String(rawCode || '').trim().toUpperCase();
            if (PROMOS[code] && !user.redeemedCodes.includes(code)) {
              const reward = PROMOS[code];
              user.coins += reward.coins || 0;
              if (reward.proPlan) {
                user.isPro = true;
                user.proPlan = reward.proPlan;
              }
              user.redeemedCodes.push(code);
            }
          }
        }
        writeDb(db);
        const orders = db.orders
          .filter((o) => o.mcUsername.toLowerCase() === user.mcUsername.toLowerCase())
          .slice(-15)
          .reverse();
        return sendJson(res, 200, { ok: true, user, orders });
      }

      if (pathname.startsWith('/api/player/') && req.method === 'GET') {
        const username = decodeURIComponent(pathname.replace('/api/player/', ''));
        const db = readDb();
        const user = getOrCreateUser(db, username);
        writeDb(db);
        const orders = db.orders
          .filter((o) => o.mcUsername.toLowerCase() === user.mcUsername.toLowerCase())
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
        const mcUsername = String(body.mcUsername || '').trim();
        const tgUsername = String(body.tgUsername || '').replace(/^@/, '').trim();
        const firstName = String(body.firstName || tgUsername || 'Telegram User').trim();
        if (!mcUsername || !tgUsername) {
          return sendJson(res, 400, { error: 'Minecraft nik va Telegram @username majburiy' });
        }

        const db = readDb();
        const user = getOrCreateUser(db, mcUsername);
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
        const { mcUsername, kind, itemId, method } = body;
        const db = readDb();
        const user = getOrCreateUser(db, mcUsername);

        if (!user.telegram) {
          return sendJson(res, 400, {
            error: 'Donat qilishdan oldin Telegram akkountingizni ulang!'
          });
        }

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
        } else {
          return sendJson(res, 400, { error: 'Noto\'g\'ri mahsulot turi' });
        }

        const order = {
          id: 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
          mcUsername: user.mcUsername,
          telegramId: user.telegram.id,
          telegramUsername: user.telegram.username,
          kind,
          itemId,
          ...orderDetails,
          method: method || 'Click',
          status: 'PENDING',
          createdAt: Date.now(),
          paidAt: null
        };
        db.orders.push(order);
        writeDb(db);

        return sendJson(res, 200, { ok: true, order });
      }

      if (pathname === '/api/donate/confirm' && req.method === 'POST') {
        const body = await readBody(req);
        const db = readDb();
        const order = db.orders.find((o) => o.id === body.orderId);
        if (!order) return sendJson(res, 404, { error: 'Buyurtma topilmadi' });
        if (order.status === 'PAID') return sendJson(res, 200, { ok: true, order, user: getOrCreateUser(db, order.mcUsername) });

        const user = getOrCreateUser(db, order.mcUsername);
        user.coins += order.coinsAdded || 0;
        if (order.proPlan) {
          user.isPro = true;
          user.proPlan = order.proPlan;
          user.proUpdatedAt = Date.now();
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

      if (pathname === '/api/promo' && req.method === 'POST') {
        const body = await readBody(req);
        const code = String(body.code || '').trim().toUpperCase();
        const db = readDb();
        const user = getOrCreateUser(db, body.mcUsername);
        if (!PROMOS[code]) return sendJson(res, 404, { error: 'Promokod topilmadi' });
        if (user.redeemedCodes.includes(code)) {
          return sendJson(res, 400, { error: 'Bu promokod allaqachon ishlatilgan' });
        }
        const reward = PROMOS[code];
        user.coins += reward.coins || 0;
        if (reward.proPlan) {
          user.isPro = true;
          user.proPlan = reward.proPlan;
        }
        user.redeemedCodes.push(code);
        writeDb(db);
        return sendJson(res, 200, { ok: true, reward, user });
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
  server.listen(PORT, () => {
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
