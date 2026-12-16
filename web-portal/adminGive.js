const crypto = require('crypto');
const { readDb, writeDb, getOrCreateUser, normalizeHyperId } = require('./db');

const PRO_REWARDS = {
  lifetime: { proPlan: 'lifetime', bonusCoins: 2500, label: 'PRO Umrbod (+2,500 Bonus Coin)' },
  yearly: { proPlan: 'yearly', bonusCoins: 500, label: 'PRO Yillik (+500 Bonus Coin)' },
  monthly: { proPlan: 'monthly', bonusCoins: 150, label: 'PRO Oylik (+150 Bonus Coin)' }
};

function parseGiveReward(rawInput) {
  const s = String(rawInput || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'check' || s === 'status' || s === 'info') {
    return { type: 'check', label: 'Profil holati' };
  }

  // PRO plans (handles Uzbek spelling variants like umirbot/umrbod, yilik/yillik, oylik/oylinki)
  if (
    s.includes('umir') ||
    s.includes('umrbod') ||
    s.includes('lifetime') ||
    s.includes('abadiy') ||
    s.includes('cheksiz')
  ) {
    return { type: 'pro', ...PRO_REWARDS.lifetime };
  }
  if (s.includes('yill') || s.includes('yilik') || s.includes('year') || s === '1 yil') {
    return { type: 'pro', ...PRO_REWARDS.yearly };
  }
  if (
    s.includes('oyl') ||
    s.includes('month') ||
    s === '1 oy' ||
    s === 'pro'
  ) {
    return { type: 'pro', ...PRO_REWARDS.monthly };
  }

  // Coins (e.g. "1000 coin", "5000", "2500 coins", "1500c", "10k coin")
  const kMatch = s.match(/^(\d+(?:[.,]\d+)?)\s*k(?:\s*(?:coin|coins|c|ta)?)?$/);
  if (kMatch) {
    const num = Math.round(parseFloat(kMatch[1].replace(',', '.')) * 1000);
    if (num > 0 && num <= 1000000) {
      return { type: 'coins', coins: num, label: `+${num.toLocaleString()} Coin` };
    }
  }
  const coinMatch = s.match(/^(\d[\d\s.,_]*)\s*(?:coin|coins|ta|c)?$/);
  if (coinMatch) {
    const num = parseInt(coinMatch[1].replace(/[\s.,_]/g, ''), 10);
    if (num > 0 && num <= 1000000) {
      return { type: 'coins', coins: num, label: `+${num.toLocaleString()} Coin` };
    }
  }

  // Cosmetic ID (e.g. "cape-nebula", "wings-dragon", "hat-crown", "pet-dragon", "aura-royal")
  if (/^(cape|wings|hat|pet|aura)-[a-z0-9-]+$/.test(s)) {
    return { type: 'cosmetic', cosmeticId: s, label: `Kosmetika: ${s}` };
  }

  return null;
}

function normalizeTargetLookup(rawId) {
  const s = String(rawId || '').trim();
  if (/^\d{4,10}$/.test(s)) return `HY-${s}`;
  return normalizeHyperId(s) || s;
}

function applyAdminGive({ targetId, rewardText, mcUsername = null, note = 'Admin PowerShell give' }) {
  const reward = parseGiveReward(rewardText);
  if (!reward) {
    return {
      ok: false,
      error: `Noto'g'ri qiymat: "${rewardText}". Namuna: "Pro umirbot", "Pro yillik", "Pro oylik", "1500 coin", "cape-nebula", "check"`
    };
  }

  const lookup = normalizeTargetLookup(targetId);
  if (!lookup) {
    return { ok: false, error: 'O\'yinchi ID (masalan HY-635887) kiritilmadi' };
  }

  const db = readDb();
  const user = getOrCreateUser(db, lookup, mcUsername);

  if (reward.type === 'check') {
    const pending = db.orders.filter(
      (o) =>
        o.status === 'PENDING' &&
        ((o.hyperId || '').toLowerCase() === user.hyperId.toLowerCase() ||
          (o.mcUsername || '').toLowerCase() === user.mcUsername.toLowerCase())
    );
    return { ok: true, action: 'check', reward, user, pendingOrders: pending };
  }

  let coinsDelta = 0;
  if (reward.type === 'pro') {
    user.isPro = true;
    user.proPlan = reward.proPlan;
    user.proUpdatedAt = Date.now();
    coinsDelta = reward.bonusCoins || 0;
    user.coins += coinsDelta;
  } else if (reward.type === 'coins') {
    coinsDelta = reward.coins || 0;
    user.coins += coinsDelta;
  } else if (reward.type === 'cosmetic') {
    if (!user.ownedCosmetics.includes(reward.cosmeticId)) {
      user.ownedCosmetics.push(reward.cosmeticId);
    }
  }

  user.transactions.push({
    id: 'ADM-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    type: 'admin_give',
    amount: coinsDelta,
    reason: `${reward.label} (${note})`,
    createdAt: Date.now()
  });

  // Auto-mark matching pending orders as PAID if the player created a receipt order
  let paidOrderId = null;
  for (let i = db.orders.length - 1; i >= 0; i--) {
    const o = db.orders[i];
    if (o.status !== 'PENDING') continue;
    const idMatch = (o.hyperId || '').toLowerCase() === user.hyperId.toLowerCase();
    if (!idMatch) continue;
    if (
      (reward.type === 'pro' && o.kind === 'pro' && o.proPlan === reward.proPlan) ||
      (reward.type === 'coins' && (o.kind === 'coins' || o.kind === 'custom_coins')) ||
      (reward.type === 'cosmetic' && o.cosmeticId === reward.cosmeticId)
    ) {
      o.status = 'PAID';
      o.paidAt = Date.now();
      paidOrderId = o.id;
      break;
    }
  }

  writeDb(db);
  return { ok: true, action: 'give', reward, user, paidOrderId };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const targetId = args[0] || '';
  const rewardText = args.slice(1).join(' ');
  const res = applyAdminGive({ targetId, rewardText });
  console.log(JSON.stringify(res));
  if (!res.ok) process.exit(1);
}

module.exports = { parseGiveReward, normalizeTargetLookup, applyAdminGive };
