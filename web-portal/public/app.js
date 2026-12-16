const state = {
  mcUsername: 'HyperPlayer',
  user: null,
  orders: [],
  catalog: { coins: [], pro: [] },
  selectedCheckout: null,
  paymentMethod: 'Click',
  pollTimer: null
};

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3800);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi');
  return data;
}

async function loadPlayer(username) {
  const clean = (username || el('mcUsernameInput').value || 'HyperPlayer').trim();
  state.mcUsername = clean;
  el('mcUsernameInput').value = clean;
  const data = await apiFetch(`/api/player/${encodeURIComponent(clean)}`);
  state.user = data.user;
  state.orders = data.orders || [];
  renderPlayerState();
  renderOrders();
}

function renderPlayerState() {
  const user = state.user;
  const nav = el('navStatus');
  const connectedCard = el('telegramConnectedCard');
  const forms = el('telegramConnectForms');

  if (user?.telegram) {
    connectedCard.classList.remove('hidden');
    forms.classList.add('hidden');
    el('tgAvatarLetter').textContent = (user.telegram.firstName || user.telegram.username || 'T')
      .slice(0, 2)
      .toUpperCase();
    el('tgDisplayName').textContent = `@${user.telegram.username}`;
    el('linkedMcName').textContent = user.mcUsername;
    el('linkedCoins').textContent = `${(user.coins || 0).toLocaleString()} Coin`;
    el('linkedPro').textContent = user.isPro ? `PRO (${(user.proPlan || '').toUpperCase()})` : 'ODDIY';

    nav.innerHTML = `
      <span class="pill pill-emerald">✈️ @${user.telegram.username} • ${user.coins.toLocaleString()} Coin</span>
    `;
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  } else {
    connectedCard.classList.add('hidden');
    forms.classList.remove('hidden');
    nav.innerHTML = `<span class="pill pill-muted">Telegram ulanmagan</span>`;
  }
}

function renderCatalog() {
  const proGrid = el('proGrid');
  proGrid.innerHTML = state.catalog.pro
    .map(
      (plan) => `
      <div class="product-card ${plan.popular ? 'popular' : ''}">
        <div>
          <span class="step-tag ${plan.popular ? 'gold' : ''}">${plan.duration}</span>
          <h3 style="margin-top:8px;font-size:20px;font-weight:900;">${plan.name}</h3>
          <div class="price-big">${plan.priceLabel} <span class="muted-sm">/ ${plan.usd}</span></div>
          <ul class="perks">
            ${plan.perks.map((p) => `<li>✅ ${p}</li>`).join('')}
          </ul>
        </div>
        <button class="btn ${plan.popular ? 'btn-gold' : 'btn-primary'} full-w" onclick="openCheckout('pro', '${plan.id}')">
          Telegram orqali PRO olish
        </button>
      </div>
    `
    )
    .join('');

  const coinsGrid = el('coinsGrid');
  coinsGrid.innerHTML = state.catalog.coins
    .map(
      (pkg) => `
      <div class="product-card ${pkg.popular ? 'popular' : ''}">
        <div>
          <span class="step-tag">${pkg.bonus > 0 ? `+${pkg.bonus} BONUS` : 'COIN PAKET'}</span>
          <h3 style="margin-top:10px;font-size:22px;font-weight:900;">${pkg.coins.toLocaleString()} Coin</h3>
          <div class="price-big">${pkg.priceLabel}</div>
          <div class="muted-sm">${pkg.usd}</div>
        </div>
        <button class="btn btn-gold full-w" onclick="openCheckout('coins', '${pkg.id}')">
          Sotib olish
        </button>
      </div>
    `
    )
    .join('');
}

function renderOrders() {
  const list = el('ordersList');
  if (!state.orders.length) {
    list.innerHTML = `<div class="empty-state">Ushbu profil (${state.mcUsername}) bo'yicha hali donatlar yo'q.</div>`;
    return;
  }
  list.innerHTML = state.orders
    .map(
      (o) => `
      <div class="order-row">
        <div>
          <strong>${o.title}</strong>
          <div class="muted-sm">Chek: ${o.id} • ✈️ @${o.telegramUsername} • ${o.method}</div>
        </div>
        <span class="pill ${o.status === 'PAID' ? 'pill-emerald' : 'pill-muted'}">
          ${o.status === 'PAID' ? 'TO\'LANGAN' : 'KUTILMOQDA'}
        </span>
      </div>
    `
    )
    .join('');
}

window.openCheckout = (kind, itemId) => {
  if (!state.user?.telegram) {
    showToast('Avval Telegram akkountingizni ulang!');
    document.getElementById('telegram-section').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  const item =
    kind === 'pro'
      ? state.catalog.pro.find((p) => p.id === itemId)
      : state.catalog.coins.find((c) => c.id === itemId);
  if (!item) return;

  state.selectedCheckout = { kind, itemId, item };
  el('modalItemTitle').textContent =
    kind === 'pro' ? `Hyper Launcher ${item.name}` : `${item.coins + item.bonus} Coin`;
  el('modalItemMeta').textContent = `${item.priceLabel} (${item.usd}) • ✈️ @${state.user.telegram.username}`;
  el('checkoutModal').classList.remove('hidden');
};

async function init() {
  const params = new URLSearchParams(window.location.search);
  const initialMc = params.get('mc') || 'HyperPlayer';

  state.catalog = await apiFetch('/api/catalog');
  renderCatalog();
  await loadPlayer(initialMc);

  el('loadPlayerBtn').addEventListener('click', () => loadPlayer());

  el('linkManualBtn').addEventListener('click', async () => {
    try {
      const tgUsername = el('tgUsernameInput').value.trim();
      const firstName = el('tgFirstNameInput').value.trim();
      const res = await apiFetch('/api/telegram/link-manual', {
        method: 'POST',
        body: JSON.stringify({
          mcUsername: el('mcUsernameInput').value.trim() || state.mcUsername,
          tgUsername,
          firstName
        })
      });
      state.user = res.user;
      renderPlayerState();
      showToast(`Telegram @${res.user.telegram.username} ulandi!`);
    } catch (err) {
      showToast(err.message);
    }
  });

  el('requestCodeBtn').addEventListener('click', async () => {
    try {
      const mc = el('mcUsernameInput').value.trim() || state.mcUsername;
      const res = await apiFetch('/api/telegram/request-code', {
        method: 'POST',
        body: JSON.stringify({ mcUsername: mc })
      });
      el('botLinkCode').textContent = res.code;
      el('botDeepLink').href = res.deepLink;
      el('botCodeBox').classList.remove('hidden');
      showToast(`Kod yaratildi: ${res.code}`);
      if (state.pollTimer) clearInterval(state.pollTimer);
      state.pollTimer = setInterval(() => loadPlayer(mc), 3000);
    } catch (err) {
      showToast(err.message);
    }
  });

  el('unlinkTgBtn').addEventListener('click', async () => {
    const res = await apiFetch('/api/telegram/unlink', {
      method: 'POST',
      body: JSON.stringify({ mcUsername: state.mcUsername })
    });
    state.user = res.user;
    renderPlayerState();
    showToast('Telegram akkount uzildi');
  });

  el('promoBtn').addEventListener('click', async () => {
    try {
      const code = el('promoInput').value.trim();
      const res = await apiFetch('/api/promo', {
        method: 'POST',
        body: JSON.stringify({ mcUsername: state.mcUsername, code })
      });
      state.user = res.user;
      renderPlayerState();
      el('promoInput').value = '';
      showToast(`Promokod qo'llandi: ${res.reward.label}`);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.querySelectorAll('.promo-hints code').forEach((c) => {
    c.addEventListener('click', () => {
      el('promoInput').value = c.textContent;
    });
  });

  el('closeModalBtn').addEventListener('click', () => el('checkoutModal').classList.add('hidden'));

  document.querySelectorAll('.pm-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pm-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.paymentMethod = btn.dataset.method;
    });
  });

  el('confirmPayBtn').addEventListener('click', async () => {
    if (!state.selectedCheckout) return;
    try {
      const created = await apiFetch('/api/donate/create', {
        method: 'POST',
        body: JSON.stringify({
          mcUsername: state.mcUsername,
          kind: state.selectedCheckout.kind,
          itemId: state.selectedCheckout.itemId,
          method: state.paymentMethod
        })
      });

      const confirmed = await apiFetch('/api/donate/confirm', {
        method: 'POST',
        body: JSON.stringify({ orderId: created.order.id })
      });

      state.user = confirmed.user;
      el('checkoutModal').classList.add('hidden');
      await loadPlayer(state.mcUsername);
      showToast(`To'lov muvaffaqiyatli! ${confirmed.order.title} qo'shildi.`);
    } catch (err) {
      showToast(err.message);
    }
  });
}

init();
