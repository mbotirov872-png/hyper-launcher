const crypto = require('crypto');
const https = require('https');

/**
 * Verifies official Telegram Login Widget payload using HMAC-SHA256.
 * https://core.telegram.org/widgets/login#checking-authorization
 */
function verifyTelegramWidgetHash(authData, botToken) {
  if (!botToken || !authData || !authData.hash) return false;
  const { hash, ...fields } = authData;
  const checkString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');

  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const computed = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

  const authDate = Number(fields.auth_date || 0);
  const notExpired = Date.now() / 1000 - authDate < 86400;
  return computed === hash && notExpired;
}

function sendTelegramMessage(botToken, chatId, text) {
  if (!botToken || !chatId) return Promise.resolve(false);
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML'
    });
    const req = https.request(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: 6000
      },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      }
    );
    req.on('error', () => resolve(false));
    req.write(payload);
    req.end();
  });
}

module.exports = { verifyTelegramWidgetHash, sendTelegramMessage };
