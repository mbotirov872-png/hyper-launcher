const https = require('https');
const { readDb, writeDb, getOrCreateUser } = require('./db');
const { sendTelegramMessage } = require('./telegramAuth');

function getUpdates(botToken, offset) {
  return new Promise((resolve) => {
    const url = `https://api.telegram.org/bot${botToken}/getUpdates?timeout=20&offset=${offset}`;
    const req = https.get(url, { timeout: 25000 }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch {
          resolve({ ok: false, result: [] });
        }
      });
    });
    req.on('error', () => resolve({ ok: false, result: [] }));
  });
}

function startTelegramBotPolling(botToken) {
  if (!botToken) return;
  let offset = 0;
  let stopped = false;

  const loop = async () => {
    while (!stopped) {
      const data = await getUpdates(botToken, offset);
      if (data?.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = upd.update_id + 1;
          const msg = upd.message;
          if (!msg || !msg.text) continue;
          const text = msg.text.trim();
          const from = msg.from || {};

          if (text.startsWith('/start')) {
            const parts = text.split(/\s+/);
            const code = (parts[1] || '').toUpperCase();
            if (!code) {
              await sendTelegramMessage(
                botToken,
                msg.chat.id,
                'Assalomu alaykum! <b>Hyper Launcher</b> saytidan olingan bog\'lash kodini yuboring:\nMisol: <code>/start AX-1234</code>'
              );
              continue;
            }

            const db = readDb();
            const entry = db.linkCodes[code];
            if (!entry || entry.expiresAt < Date.now()) {
              await sendTelegramMessage(
                botToken,
                msg.chat.id,
                'Kod topilmadi yoki muddati tugagan. Saytdan yangi kod oling.'
              );
              continue;
            }

            const user = getOrCreateUser(db, entry.mcUsername);
            user.telegram = {
              id: from.id,
              username: from.username || `user_${from.id}`,
              firstName: from.first_name || 'Player',
              linkedAt: Date.now()
            };
            entry.verified = true;
            entry.telegram = user.telegram;
            writeDb(db);

            await sendTelegramMessage(
              botToken,
              msg.chat.id,
              `✅ Telegram akkountingiz <b>${user.mcUsername}</b> Minecraft profiliga muvaffaqiyatli ulandi!\nEndi saytga qaytib donat qilishingiz mumkin.`
            );
          }
        }
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  };

  loop();
  return () => {
    stopped = true;
  };
}

module.exports = { startTelegramBotPolling };
