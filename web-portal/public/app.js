const state = {
  hyperId: 'HY-100001',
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

// 1. Preloader Splash Screen Animation
function runPreloader() {
  const fill = el('loaderBarFill');
  const pre = el('preloader');
  if (!pre) return;
  if (fill) fill.style.width = '45%';
  setTimeout(() => {
    if (fill) fill.style.width = '88%';
  }, 260);
  setTimeout(() => {
    if (fill) fill.style.width = '100%';
    pre.classList.add('fade-out');
  }, 750);
}

// 2. 60FPS Animated Particle Canvas Background
function initBackgroundCanvas() {
  const canvas = el('bgCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const nodes = Array.from({ length: 46 }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    vx: (Math.random() - 0.5) * 0.4,
    vy: (Math.random() - 0.5) * 0.4,
    r: Math.random() * 2 + 1
  }));

  function frame() {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      a.x += a.vx;
      a.y += a.vy;
      if (a.x < 0 || a.x > w) a.vx *= -1;
      if (a.y < 0 || a.y > h) a.vy *= -1;

      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.55)';
      ctx.fill();

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < 130) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - dist / 130) * 0.16})`;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// 3. Scroll Reveal Observer
function initScrollReveal() {
  const els = document.querySelectorAll('.reveal');
  const obs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add('visible');
      });
    },
    { threshold: 0.08 }
  );
  els.forEach((e) => obs.observe(e));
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

async function loadPlayer(idOrName, mcNameOverride = null) {
  const uidInput = el('hyperIdInput')?.value?.trim();
  const mcInput = el('mcUsernameInput')?.value?.trim();
  const lookup = (idOrName || uidInput || mcInput || state.hyperId || 'HY-100001').trim();
  const mc = (mcNameOverride || mcInput || state.mcUsername || 'HyperPlayer').trim();

  const data = await apiFetch(`/api/player/${encodeURIComponent(lookup)}?mc=${encodeURIComponent(mc)}`);
  state.user = data.user;
  state.hyperId = data.user?.hyperId || state.hyperId;
  state.mcUsername = data.user?.mcUsername || mc;
  try {
    localStorage.setItem('hyper_portal_account', JSON.stringify({
      hyperId: state.hyperId,
      mcUsername: state.mcUsername
    }));
  } catch (_) {}
  if (el('hyperIdInput')) el('hyperIdInput').value = state.hyperId;
  if (el('mcUsernameInput')) el('mcUsernameInput').value = state.mcUsername;
  state.orders = data.orders || [];
  renderPlayerState();
  renderOrders();
}

function getDiscountPercent() {
  return state.user?.discountPromo?.code === 'HYPER2011' ? Number(state.user.discountPromo.percent || 20) : 0;
}

function getPromoCooldownInfo() {
  const lastUsed = Number(state.user?.lastPromo2011UsedAt || 0);
  const cooldownMs = 10 * 24 * 60 * 60 * 1000;
  if (!lastUsed) return { onCooldown: false, days: 0, hours: 0 };
  const rem = cooldownMs - (Date.now() - lastUsed);
  if (rem <= 0) return { onCooldown: false, days: 0, hours: 0 };
  return {
    onCooldown: true,
    days: Math.floor(rem / (24 * 60 * 60 * 1000)),
    hours: Math.floor((rem % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
  };
}

function formatPriceHtml(priceUzs, fallbackLabel) {
  const pct = getDiscountPercent();
  if (!pct || !priceUzs) return fallbackLabel || `${Number(priceUzs || 0).toLocaleString()} so'm`;
  const disc = Math.round(priceUzs * (1 - pct / 100));
  return `<s style="opacity:0.55;font-size:13px;font-weight:500">${priceUzs.toLocaleString()} so'm</s> <span class="text-emerald">${disc.toLocaleString()} so'm</span>`;
}

function renderPlayerState() {
  const user = state.user;
  const nav = el('navStatus');

  const initials = (user?.mcUsername || 'HY').slice(0, 2).toUpperCase();
  const roleLabel = user?.isPro ? `PRO • ${user.hyperId}` : `O'yinchi • ${user?.hyperId || state.hyperId}`;
  if (el('navAvatar')) el('navAvatar').textContent = initials;
  if (el('pdAvatar')) el('pdAvatar').textContent = initials;
  if (el('navUsername')) el('navUsername').textContent = user?.mcUsername || state.mcUsername;
  if (el('pdUsername')) el('pdUsername').textContent = user?.mcUsername || state.mcUsername;
  if (el('navRole')) el('navRole').textContent = roleLabel;
  if (el('pdSub')) el('pdSub').textContent = roleLabel;

  // Update Cabinet modal & Donate banner Hyper ID
  if (el('bannerHyperId')) el('bannerHyperId').textContent = user?.hyperId || state.hyperId;
  if (el('bannerAdminTgBtn')) {
    const dmMsg = encodeURIComponent(`Assalomu alaykum! Mening Hyper ID: ${user?.hyperId || state.hyperId} (${user?.mcUsername || state.mcUsername}). Donat chekini yuboryapman:`);
    el('bannerAdminTgBtn').href = `https://t.me/Muzaffar20112011?text=${dmMsg}`;
  }
  if (el('cabHyperId')) el('cabHyperId').textContent = user?.hyperId || state.hyperId;
  if (el('cabMcName')) el('cabMcName').textContent = user?.mcUsername || state.mcUsername;
  if (el('cabTgStatus')) {
    el('cabTgStatus').textContent = user?.telegram ? `✈️ @${user.telegram.username}` : '@Muzaffar20112011 (Chek orqali)';
  }
  if (el('cabCoins')) el('cabCoins').textContent = `${(user?.coins || 0).toLocaleString()} Coin`;
  if (el('cabPro')) el('cabPro').textContent = user?.isPro ? `PRO (${(user.proPlan || '').toUpperCase()})` : 'ODDIY';
  if (el('cabCosmetics')) {
    const owned = user?.ownedCosmetics || ['cape-emerald'];
    el('cabCosmetics').innerHTML = owned
      .map((cid) => `<span class="chip chip-emerald">${cid}</span>`)
      .join('');
  }

  if (el('tgAvatarLetter')) el('tgAvatarLetter').textContent = initials;
  if (el('linkedMcName')) el('linkedMcName').textContent = `${user?.hyperId || state.hyperId} (${user?.mcUsername || state.mcUsername})`;
  if (el('linkedCoins')) el('linkedCoins').textContent = `${(user?.coins || 0).toLocaleString()} Coin`;
  if (el('linkedPro')) el('linkedPro').textContent = user?.isPro ? `PRO (${(user.proPlan || '').toUpperCase()})` : 'ODDIY';

  const discPct = getDiscountPercent();
  const cd = getPromoCooldownInfo();
  const badge = el('discountStatusBadge');
  const promoStatusEl = el('promoActiveStatus');
  if (discPct > 0) {
    if (badge) {
      badge.className = 'pill pill-emerald';
      badge.textContent = `✓ -${discPct}% HYPER2011 AKTIV`;
    }
    if (promoStatusEl) {
      promoStatusEl.innerHTML = `<span class="text-emerald">✓ <b>HYPER2011</b> faol! Barcha donatlar narxi 20% kamaytirildi.</span>`;
    }
  } else if (cd.onCooldown) {
    if (badge) {
      badge.className = 'pill pill-muted';
      badge.textContent = `Kutilmoqda (${cd.days}k ${cd.hours}s)`;
    }
    if (promoStatusEl) {
      promoStatusEl.textContent = `HYPER2011 ishlatilgan. Keyingi faollashtirish: ${cd.days} kun ${cd.hours} soatdan keyin.`;
    }
  } else {
    if (badge) {
      badge.className = 'pill pill-muted';
      badge.textContent = 'HYPER2011 (-20% tayyor)';
    }
    if (promoStatusEl) {
      promoStatusEl.textContent = 'Maslahat: HYPER2011 kodini bosib 20% chegirma oling!';
    }
  }

  if (nav) {
    const discPill = discPct > 0 ? `<span class="pill pill-emerald" style="margin-right:6px">-20% HYPER2011</span>` : '';
    nav.innerHTML = `${discPill}<span class="pill ${user?.coins ? 'pill-emerald' : 'pill-muted'}">🪙 ${(user?.coins || 0).toLocaleString()} Coin</span>`;
  }
}

function renderCatalog() {
  const proGrid = el('proGrid');
  const pct = getDiscountPercent();
  proGrid.innerHTML = state.catalog.pro
    .map(
      (plan) => `
      <div class="product-card ${plan.popular ? 'popular' : ''}">
        <div>
          <span class="step-tag ${plan.popular ? 'gold' : ''}">${plan.duration}${pct ? ` • -${pct}%` : ''}</span>
          <h3 style="margin-top:8px;font-size:20px;font-weight:900;">${plan.name}</h3>
          <div class="price-big">${formatPriceHtml(plan.priceUzs, plan.priceLabel)} <span class="muted-sm">/ ${plan.usd}</span></div>
          <ul class="perks">
            ${plan.perks.map((p) => `<li>✅ ${p}</li>`).join('')}
          </ul>
        </div>
        <button class="btn ${plan.popular ? 'btn-gold' : 'btn-primary'} full-w" onclick="openCheckout('pro', '${plan.id}')">
          💎 PRO Obuna Olish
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
          <span class="step-tag">${pkg.bonus > 0 ? `+${pkg.bonus} BONUS` : 'COIN PAKET'}${pct ? ` • -${pct}%` : ''}</span>
          <h3 style="margin-top:10px;font-size:22px;font-weight:900;">${pkg.coins.toLocaleString()} Coin</h3>
          <div class="price-big">${formatPriceHtml(pkg.priceUzs, pkg.priceLabel)}</div>
          <div class="muted-sm">${pkg.usd}</div>
        </div>
        <button class="btn btn-gold full-w" onclick="openCheckout('coins', '${pkg.id}')">
          Sotib olish
        </button>
      </div>
    `
    )
    .join('');

  const cosGrid = el('cosmeticsGrid');
  if (cosGrid && Array.isArray(state.catalog.cosmetics)) {
    cosGrid.innerHTML = state.catalog.cosmetics
      .map(
        (cos) => `
        <div class="product-card">
          <div>
            <span class="step-tag sky">${cos.slot} • ${cos.rarity}${pct ? ` • -${pct}%` : ''}</span>
            <h3 style="margin-top:10px;font-size:18px;font-weight:900;">${cos.name}</h3>
            <p class="muted-sm" style="margin-top:4px">${cos.description}</p>
            <div class="price-big">${formatPriceHtml(cos.priceUzs, cos.priceLabel)}</div>
            <div class="muted-sm">${cos.usd}</div>
          </div>
          <button class="btn btn-primary full-w" onclick="openCheckout('cosmetic', '${cos.id}')">
            ✨ Sotib olish
          </button>
        </div>
      `
      )
      .join('');
  }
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

function updateCustomCoinCalc() {
  const slider = el('customCoinSlider');
  if (!slider) return;
  const amount = Number(slider.value || 1500);
  const bonus = amount >= 5000 ? Math.round(amount * 0.2) : amount >= 1500 ? Math.round(amount * 0.15) : 0;
  const basePriceUzs = amount * 25;
  const pct = getDiscountPercent();
  const finalPrice = pct ? Math.round(basePriceUzs * (1 - pct / 100)) : basePriceUzs;
  el('calcCoinsLabel').textContent = `${amount.toLocaleString()} Coin`;
  el('calcBonusLabel').textContent = `+${bonus.toLocaleString()} Coin`;
  el('calcPriceLabel').innerHTML = pct
    ? `<s style="opacity:0.55;font-size:12px">${basePriceUzs.toLocaleString()}</s> ${finalPrice.toLocaleString()} so'm (-${pct}%)`
    : `${basePriceUzs.toLocaleString()} so'm`;
}

function refreshCheckoutSummary() {
  if (!state.selectedCheckout) return;
  const { kind, itemId, coins, item } = state.selectedCheckout;
  let title = '';
  let baseUzs = 0;
  if (kind === 'custom_coins') {
    const amount = Number(coins || 1500);
    const bonus = amount >= 5000 ? Math.round(amount * 0.2) : amount >= 1500 ? Math.round(amount * 0.15) : 0;
    baseUzs = amount * 25;
    title = `${(amount + bonus).toLocaleString()} Coin (${amount.toLocaleString()} + ${bonus} bonus)`;
  } else if (item) {
    baseUzs = item.priceUzs || 0;
    title =
      kind === 'pro'
        ? `Hyper Launcher ${item.name}`
        : kind === 'cosmetic'
          ? `${item.name} (${item.slot})`
          : `${item.coins + item.bonus} Coin`;
  }
  const pct = getDiscountPercent();
  const finalUzs = pct ? Math.round(baseUzs * (1 - pct / 100)) : baseUzs;
  el('modalItemTitle').textContent = title;
  el('modalItemMeta').innerHTML = pct
    ? `<s style="opacity:0.6">${baseUzs.toLocaleString()} so'm</s> <b>${finalUzs.toLocaleString()} so'm (-${pct}% HYPER2011)</b> • ID: ${state.hyperId}`
    : `${baseUzs.toLocaleString()} so'm • ID: ${state.hyperId} (${state.mcUsername})`;
  if (el('modalPromoMsg')) {
    el('modalPromoMsg').innerHTML = pct
      ? `<span class="text-emerald">✓ HYPER2011 qo'llandi: narx 20% kamaytirildi!</span>`
      : `HYPER2011 kodini qo'llab 20% arzonroq oling.`;
  }
}

window.openCheckout = (kind, itemId, customAmount = null) => {
  if (kind === 'custom_coins') {
    state.selectedCheckout = { kind, itemId: 'custom', coins: Number(customAmount || 1500) };
  } else {
    const item =
      kind === 'pro'
        ? state.catalog.pro.find((p) => p.id === itemId)
        : kind === 'cosmetic'
          ? (state.catalog.cosmetics || []).find((x) => x.id === itemId)
          : state.catalog.coins.find((c) => c.id === itemId);
    if (!item) return;
    state.selectedCheckout = { kind, itemId, item };
  }

  refreshCheckoutSummary();
  el('checkoutStepForm')?.classList.remove('hidden');
  el('checkoutStepReceipt')?.classList.add('hidden');
  el('checkoutModal').classList.remove('hidden');
};

async function loadLiveServerStats() {
  try {
    const data = await apiFetch('/api/servers');
    const box = el('liveServerPreview');
    if (box && data?.servers?.length) {
      const onlineCount = data.servers.reduce((s, srv) => s + (srv.status?.players?.online || 0), 0);
      box.innerHTML = `<span class="pulse-dot"></span><span>Hamkor serverlar tayyor • ${data.servers.length} ta hub (${onlineCount} o'yinchi)</span>`;
    }
  } catch {
    const box = el('liveServerPreview');
    if (box) box.innerHTML = `<span class="pulse-dot"></span><span>Hamkor serverlar Launcherga ulangan</span>`;
  }
}

async function init() {
  runPreloader();
  initBackgroundCanvas();
  initScrollReveal();

  const params = new URLSearchParams(window.location.search);
  let savedAcc = null;
  try {
    savedAcc = JSON.parse(localStorage.getItem('hyper_portal_account') || 'null');
  } catch (_) {}
  const initialUid = params.get('uid') || savedAcc?.hyperId || 'HY-100001';
  const initialMc = params.get('mc') || savedAcc?.mcUsername || 'HyperPlayer';
  const buyParam = params.get('buy');

  state.catalog = await apiFetch('/api/catalog');
  renderCatalog();
  updateCustomCoinCalc();
  await loadPlayer(initialUid, initialMc);
  loadLiveServerStats();

  if (buyParam && buyParam.includes(':')) {
    const [bKind, bId] = buyParam.split(':');
    window.openCheckout(bKind, bId);
  }

  el('customCoinSlider')?.addEventListener('input', updateCustomCoinCalc);
  el('customCoinBuyBtn')?.addEventListener('click', () => {
    const amt = Number(el('customCoinSlider').value || 1500);
    window.openCheckout('custom_coins', 'custom', amt);
  });

  document.querySelectorAll('.nick-chip').forEach((btn) => {
    btn.addEventListener('click', () => loadPlayer(btn.dataset.uid, btn.dataset.nick));
  });

  // Articraft-style Profile Dropdown & Cabinet & Switch Account
  const triggerBtn = el('profileTriggerBtn');
  const dropdown = el('profileDropdown');
  triggerBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown?.classList.toggle('hidden');
  });
  document.addEventListener('click', () => dropdown?.classList.add('hidden'));

  el('openCabinetBtn')?.addEventListener('click', () => {
    dropdown?.classList.add('hidden');
    el('cabinetModal')?.classList.remove('hidden');
  });
  el('closeCabinetBtn')?.addEventListener('click', () => el('cabinetModal')?.classList.add('hidden'));
  el('cabCopyIdBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.hyperId);
    showToast(`ID nusxalandi: ${state.hyperId}`);
  });
  el('bannerCopyIdBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.hyperId);
    showToast(`ID nusxalandi: ${state.hyperId}`);
  });

  el('openSwitchAccountBtn')?.addEventListener('click', () => {
    dropdown?.classList.add('hidden');
    el('switchHyperIdInput').value = '';
    el('switchMcInput').value = '';
    el('switchTgInput').value = '';
    el('switchAccountModal')?.classList.remove('hidden');
  });
  el('navLoginBtn')?.addEventListener('click', () => {
    el('switchAccountModal')?.classList.remove('hidden');
  });
  el('closeSwitchBtn')?.addEventListener('click', () => el('switchAccountModal')?.classList.add('hidden'));

  el('confirmSwitchBtn')?.addEventListener('click', async () => {
    const newId = el('switchHyperIdInput').value.trim();
    const newMc = el('switchMcInput').value.trim() || 'HyperPlayer';
    const newTg = el('switchTgInput').value.trim();
    if (!newId && !newMc) return showToast('Hyper ID yoki Minecraft nik kiriting!');
    await loadPlayer(newId || newMc, newMc);
    if (newTg) {
      const res = await apiFetch('/api/telegram/link-manual', {
        method: 'POST',
        body: JSON.stringify({ hyperId: state.hyperId, mcUsername: state.mcUsername, tgUsername: newTg })
      });
      state.user = res.user;
      renderPlayerState();
    }
    el('profileMenuWrap')?.classList.remove('hidden');
    el('navLoginBtn')?.classList.add('hidden');
    el('switchAccountModal')?.classList.add('hidden');
    showToast(`${state.mcUsername} (${state.hyperId}) akkountiga kirildi!`);
  });

  el('logoutBtn')?.addEventListener('click', () => {
    dropdown?.classList.add('hidden');
    try { localStorage.removeItem('hyper_portal_account'); } catch (_) {}
    el('profileMenuWrap')?.classList.add('hidden');
    el('navLoginBtn')?.classList.remove('hidden');
    showToast('Akkountdan chiqildi');
  });

  // Donate Category Filter Tabs
  document.querySelectorAll('#donateTabs .dtab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      document.querySelectorAll('#donateTabs .dtab').forEach((b) => b.classList.remove('active'));
      tabBtn.classList.add('active');
      const t = tabBtn.dataset.tab;
      el('donateProWrap')?.classList.toggle('hidden', t !== 'all' && t !== 'pro');
      el('donateCoinsWrap')?.classList.toggle('hidden', t !== 'all' && t !== 'coins');
      el('donateCosmeticsWrap')?.classList.toggle('hidden', t !== 'all' && t !== 'cosmetics');
    });
  });

  // Gallery Lightbox
  document.querySelectorAll('.gallery-card').forEach((card) => {
    card.addEventListener('click', () => {
      const title = card.querySelector('.gallery-info h3')?.textContent || 'Galereya';
      const desc = card.querySelector('.gallery-info p')?.textContent || '';
      const previewHtml = card.querySelector('.gallery-preview')?.outerHTML || '';
      el('lightboxTitle').textContent = title;
      el('lightboxDesc').textContent = desc;
      el('lightboxPreview').innerHTML = previewHtml;
      el('lightboxModal').classList.remove('hidden');
    });
  });
  el('closeLightboxBtn')?.addEventListener('click', () => el('lightboxModal').classList.add('hidden'));

  el('loadPlayerBtn')?.addEventListener('click', async () => {
    await loadPlayer();
    renderCatalog();
    updateCustomCoinCalc();
  });

  async function applyPromoCode(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) return showToast('Promokod kiriting (masalan: HYPER2011)');
    try {
      const res = await apiFetch('/api/promo', {
        method: 'POST',
        body: JSON.stringify({ hyperId: state.hyperId, mcUsername: state.mcUsername, code })
      });
      state.user = res.user;
      renderPlayerState();
      renderCatalog();
      updateCustomCoinCalc();
      refreshCheckoutSummary();
      showToast(`Promokod qo'llandi: ${res.reward.label}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  el('promoBtn')?.addEventListener('click', () => applyPromoCode(el('promoInput')?.value));
  el('modalApplyPromoBtn')?.addEventListener('click', () => applyPromoCode(el('modalPromoInput')?.value));

  document.querySelectorAll('.promo-hints code').forEach((c) => {
    c.addEventListener('click', () => {
      el('promoInput').value = c.textContent;
    });
  });

  el('closeModalBtn').addEventListener('click', () => el('checkoutModal').classList.add('hidden'));

  const copyCardHandler = () => {
    navigator.clipboard?.writeText('9860080129201713');
    showToast('Karta raqami nusxalandi: 9860 0801 2920 1713 (N.A)');
  };
  el('bannerCopyCardBtn')?.addEventListener('click', copyCardHandler);
  el('modalCopyCardBtn')?.addEventListener('click', copyCardHandler);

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
          hyperId: state.hyperId,
          mcUsername: state.mcUsername,
          kind: state.selectedCheckout.kind,
          itemId: state.selectedCheckout.itemId,
          coins: state.selectedCheckout.coins,
          promoCode: state.user?.discountPromo?.code || '',
          method: state.paymentMethod
        })
      });

      await loadPlayer(state.hyperId, state.mcUsername);
      renderCatalog();
      updateCustomCoinCalc();

      const ord = created.order;
      const priceText = ord.discountPercent > 0
        ? `${Number(ord.amountUzs).toLocaleString()} so'm (-${ord.discountPercent}% ${ord.promoCode})`
        : `${Number(ord.amountUzs).toLocaleString()} so'm`;
      const receiptText = `Assalomu alaykum! Donat cheki:\nHyper ID: ${state.hyperId}\nNik: ${state.mcUsername}\nMahsulot: ${ord.title}\nSumma: ${priceText}\nBuyurtma: ${ord.id}\nTo'lov: ${state.paymentMethod}`;
      if (el('recOrderId')) el('recOrderId').textContent = ord.id;
      if (el('recHyperId')) el('recHyperId').textContent = state.hyperId;
      if (el('recTitle')) el('recTitle').textContent = `${ord.title} (${priceText})`;
      if (el('sendReceiptTgBtn')) {
        el('sendReceiptTgBtn').href = `https://t.me/Muzaffar20112011?text=${encodeURIComponent(receiptText)}`;
      }
      if (el('copyReceiptBtn')) {
        el('copyReceiptBtn').onclick = () => {
          navigator.clipboard?.writeText(receiptText);
          showToast('Chek matni nusxalandi! @Muzaffar20112011 ga yuboring.');
        };
      }
      el('checkoutStepForm')?.classList.add('hidden');
      el('checkoutStepReceipt')?.classList.remove('hidden');
      showToast(`Buyurtma yaratildi (${ord.id})! Chekni @Muzaffar20112011 ga yuboring.`);
    } catch (err) {
      showToast(err.message);
    }
  });
}

init();
