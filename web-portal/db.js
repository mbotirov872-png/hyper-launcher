const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'portal-db.json');

const DEFAULT_DB = {
  users: {
    // keyed by lowercase minecraft username
    hyperplayer: {
      mcUsername: 'HyperPlayer',
      telegram: null, // { id, username, firstName, linkedAt }
      coins: 1250,
      isPro: false,
      proPlan: null,
      proUpdatedAt: null,
      redeemedCodes: []
    }
  },
  linkCodes: {
    // code: { mcUsername, expiresAt, verified, telegram }
  },
  orders: [
    // { id, mcUsername, telegramId, telegramUsername, kind, itemId, title, amountUzs, coinsAdded, proPlan, method, status, createdAt, paidAt }
  ]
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

function getOrCreateUser(db, mcUsername) {
  const clean = String(mcUsername || 'Player').trim() || 'Player';
  const key = clean.toLowerCase();
  if (!db.users[key]) {
    db.users[key] = {
      mcUsername: clean,
      telegram: null,
      coins: 1250,
      isPro: false,
      proPlan: null,
      proUpdatedAt: null,
      redeemedCodes: [],
      transactions: []
    };
  }
  if (!Array.isArray(db.users[key].transactions)) {
    db.users[key].transactions = [];
  }
  return db.users[key];
}

module.exports = { readDb, writeDb, getOrCreateUser };
