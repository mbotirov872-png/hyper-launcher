const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'portal-db.json');

const DEFAULT_DB = {
  users: {
    'hy-100001': {
      hyperId: 'HY-100001',
      mcUsername: 'HyperPlayer',
      telegram: null,
      coins: 0,
      isPro: false,
      proPlan: null,
      proUpdatedAt: null,
      ownedCosmetics: ['cape-emerald'],
      redeemedCodes: [],
      transactions: []
    },
    'hy-100002': {
      hyperId: 'HY-100002',
      mcUsername: 'BuilderUZ',
      telegram: null,
      coins: 0,
      isPro: false,
      proPlan: null,
      proUpdatedAt: null,
      ownedCosmetics: ['cape-emerald'],
      redeemedCodes: [],
      transactions: []
    }
  },
  linkCodes: {},
  orders: []
};

function ensureDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
  }
}

function readDb() {
  ensureDb();
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    return {
      users: parsed.users || {},
      linkCodes: parsed.linkCodes || {},
      orders: parsed.orders || []
    };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function writeDb(db) {
  ensureDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function normalizeHyperId(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (/^HY-\d{4,10}$/.test(s)) return s;
  return null;
}

function getOrCreateUser(db, idOrName, fallbackMcUsername = null) {
  const cleanRaw = String(idOrName || fallbackMcUsername || 'HY-100001').trim() || 'HY-100001';
  const normalizedId = normalizeHyperId(cleanRaw);
  const key = normalizedId ? normalizedId.toLowerCase() : cleanRaw.toLowerCase();

  // Check if an existing user matches by hyperId or mcUsername
  if (db.users[key]) {
    if (fallbackMcUsername && !normalizeHyperId(fallbackMcUsername)) {
      db.users[key].mcUsername = String(fallbackMcUsername).trim();
    }
    if (!Array.isArray(db.users[key].transactions)) db.users[key].transactions = [];
    if (!Array.isArray(db.users[key].ownedCosmetics)) db.users[key].ownedCosmetics = ['cape-emerald'];
    return db.users[key];
  }

  if (!normalizedId) {
    const byNick = Object.values(db.users).find(
      (u) => (u.mcUsername || '').toLowerCase() === key
    );
    if (byNick) return byNick;
  }

  const generatedId = normalizedId || `HY-${Math.floor(100000 + Math.random() * 899999)}`;
  const storeKey = generatedId.toLowerCase();
  db.users[storeKey] = {
    hyperId: generatedId,
    mcUsername: normalizeHyperId(cleanRaw) ? (fallbackMcUsername || 'HyperPlayer') : cleanRaw,
    telegram: null,
    coins: 0,
    isPro: false,
    proPlan: null,
    proUpdatedAt: null,
    ownedCosmetics: ['cape-emerald'],
    redeemedCodes: [],
    transactions: []
  };
  return db.users[storeKey];
}

module.exports = { readDb, writeDb, getOrCreateUser, normalizeHyperId };
