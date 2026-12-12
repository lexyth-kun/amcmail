const STORAGE_KEYS = {
  theme: 'amcmail_theme',
  userToken: 'amcmail_user_token',
};

const ORDER_STATUS_META = {
  pending: { label: 'Menunggu Pembayaran', cls: 'badge-brand' },
  waiting_confirmation: { label: 'Menunggu Verifikasi Admin', cls: 'badge-warn' },
  approved: { label: 'Aktif / Disetujui', cls: 'badge-otp' },
  rejected: { label: 'Ditolak', cls: 'badge-hard' },
  cancelled: { label: 'Dibatalkan', cls: 'badge-neutral' },
};

const PLAN_FALLBACK = {
  premium: {
    code: 'premium',
    name: 'AMC Mail Premium',
    pill: 'POPULER',
    pillCls: 'is-premium',
    priceIdr: 49000,
    durationDays: 30,
    durationLabel: '30 Hari',
    desc: 'Unlimited pembuatan email & akses penuh seluruh domain aktif website AMC Mail selama 30 hari.',
    features: [
      'Pembuatan alamat email <strong>Unlimited</strong> tanpa kuota bulanan',
      'Akses <strong>SEMUA domain publik aktif</strong> di website AMC Mail',
      'Otomatis mendapat domain baru yang ditambahkan tim AMC',
      'Sinkronisasi 2FA lintas perangkat + prioritas CS WhatsApp',
    ],
  },
  ultra: {
    code: 'ultra',
    name: 'AMC Mail Ultra Custom Domain',
    pill: 'EKSKLUSIF · CUSTOM DOMAIN',
    pillCls: 'is-ultra',
    priceIdr: 499000,
    durationDays: 365,
    durationLabel: '1 Tahun (365 Hari)',
    desc: 'Semua fitur Premium ditambah 1 Custom Domain eksklusif (.com, .co.id, .id, .net, atau bebas) khusus untuk akun Anda.',
    features: [
      '<strong>Semua fitur Premium</strong> (Unlimited email & semua domain website)',
      '<strong>+ 1 Custom Domain Eksklusif</strong> (<code>.com</code>, <code>.co.id</code>, <code>.id</code>, dll.)',
      'Dibantu pendaftaran & setup Cloudflare Email Routing oleh tim AMC',
      'Domain custom <strong>100% eksklusif</strong> hanya muncul di akun Anda',
    ],
  },
};

const $ = (id) => document.getElementById(id);

const els = {
  footerYear: $('co-footer-year'),
  btnTheme: $('co-btn-theme'),
  headerUserPill: $('co-header-user-pill'),
  headerUsername: $('co-header-username'),

  step1: $('co-step-1'),
  step2: $('co-step-2'),
  step3: $('co-step-3'),

  loading: $('co-loading'),
  stageConfig: $('co-stage-config'),
  stagePayment: $('co-stage-payment'),

  authedBox: $('co-authed-box'),
  userAvatar: $('co-user-avatar'),
  userDisplay: $('co-user-display'),
  userHandle: $('co-user-handle'),
  userPlanPill: $('co-user-plan-pill'),
  btnSwitchAccount: $('co-btn-switch-account'),

  guestAuth: $('co-guest-auth'),
  tabRegister: $('co-tab-register'),
  tabLogin: $('co-tab-login'),
  authForm: $('co-auth-form'),
  authUsername: $('co-auth-username'),
  authDisplayField: $('co-auth-display-field'),
  authDisplay: $('co-auth-display'),
  authPassword: $('co-auth-password'),
  btnTogglePass: $('co-btn-toggle-pass'),
  authConfirmField: $('co-auth-confirm-field'),
  authConfirm: $('co-auth-confirm'),
  authError: $('co-auth-error'),
  btnAuthSubmit: $('co-btn-auth-submit'),

  orderForm: $('co-order-form'),
  optPremium: $('co-opt-premium'),
  optUltra: $('co-opt-ultra'),
  customDomainBox: $('co-custom-domain-box'),
  inputDomain: $('co-input-domain'),
  inputWa: $('co-input-wa'),
  inputNotes: $('co-input-notes'),
  orderError: $('co-order-error'),
  formTotal: $('co-form-total'),
  btnCreateInvoice: $('co-btn-create-invoice'),

  sumPill: $('co-sum-pill'),
  sumTitle: $('co-sum-title'),
  sumDesc: $('co-sum-desc'),
  sumFeatures: $('co-sum-features'),
  sumDuration: $('co-sum-duration'),
  sumDomainRow: $('co-sum-domain-row'),
  sumDomain: $('co-sum-domain'),
  sumTotal: $('co-sum-total'),

  approvedCard: $('co-approved-card'),
  approvedDesc: $('co-approved-desc'),
  closedCard: $('co-closed-card'),
  closedTitle: $('co-closed-title'),
  closedDesc: $('co-closed-desc'),
  btnNewFromClosed: $('co-btn-new-from-closed'),

  qrisCard: $('co-qris-card'),
  payHeading: $('co-pay-heading'),
  payStatusBadge: $('co-pay-status-badge'),
  payAmount: $('co-pay-amount'),
  payExactBadge: $('co-pay-exact-badge'),
  btnCopyAmount: $('co-btn-copy-amount'),
  qrisImg: $('co-qris-img'),
  qrisCaption: $('co-qris-caption'),
  btnDownloadQris: $('co-btn-download-qris'),
  btnCheckStatus: $('co-btn-check-status'),

  invCode: $('co-inv-code'),
  btnCopyInvoice: $('co-btn-copy-invoice'),
  invUser: $('co-inv-user'),
  invPlan: $('co-inv-plan'),
  invDuration: $('co-inv-duration'),
  invDomainRow: $('co-inv-domain-row'),
  invDomain: $('co-inv-domain'),
  invModeRow: $('co-inv-mode-row'),
  invMode: $('co-inv-mode'),
  invAmount: $('co-inv-amount'),

  confirmBox: $('co-confirm-box'),
  inputPayNote: $('co-input-pay-note'),
  btnConfirmPaid: $('co-btn-confirm-paid'),
  btnWaCs: $('co-btn-wa-cs'),
  secondaryActions: $('co-secondary-actions'),
  btnNewOrder: $('co-btn-new-order'),
  btnCancelOrder: $('co-btn-cancel-order'),

  toastStack: $('toast-stack'),
};

const state = {
  userToken: '',
  userAuthenticated: false,
  userProfile: null,
  userSubscription: null,
  authTab: 'register',
  selectedPlan: 'premium',
  requestedOrderId: '',
  activeOrder: null,
  orders: [],
  totalPublicDomains: 10,
  qrisConfig: {
    premiumQrisUrl: '/assets/qris-premium-49k.png',
    premiumQrisIsExact: true,
    ultraQrisUrl: '/assets/qris-ultra-499k.png',
    ultraQrisIsExact: true,
    waCs: '6285117120101',
  },
  pollTimer: null,
};

function formatRupiah(amount) {
  return `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;
}

function formatExpiryDateId(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

function showToast(message, type = 'default') {
  if (!els.toastStack) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'is-success' : type === 'error' ? 'is-error' : ''}`;
  el.textContent = message;
  els.toastStack.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

async function copyText(text, successMsg, btn) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    if (btn) {
      btn.classList.add('is-copied');
      setTimeout(() => btn.classList.remove('is-copied'), 900);
    }
    showToast(successMsg || 'Disalin ke clipboard', 'success');
  } catch {
    showToast('Gagal menyalin otomatis. Silakan salin manual.', 'error');
  }
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.user && state.userToken) {
    headers.set('X-User-Token', state.userToken);
  }
  const res = await fetch(path, { credentials: 'same-origin', ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

function syncThemeUI() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (els.btnTheme) {
    els.btnTheme.setAttribute('aria-checked', String(isDark));
    els.btnTheme.setAttribute('aria-label', isDark ? 'Mode terang' : 'Mode gelap');
    els.btnTheme.classList.toggle('is-asleep', isDark);
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(STORAGE_KEYS.theme, next);
  } catch {}
  syncThemeUI();
}

function updateStepper(stage) {
  // stage: 1 = config, 2 = payment waiting, 3 = approved
  const steps = [els.step1, els.step2, els.step3];
  steps.forEach((el, idx) => {
    if (!el) return;
    const num = idx + 1;
    el.classList.toggle('is-done', num < stage || (stage === 3 && num === 3));
    el.classList.toggle('is-active', num === stage);
  });
}

function syncAuthTabUI() {
  const isReg = state.authTab === 'register';
  els.tabRegister?.classList.toggle('is-active', isReg);
  els.tabRegister?.setAttribute('aria-selected', String(isReg));
  els.tabLogin?.classList.toggle('is-active', !isReg);
  els.tabLogin?.setAttribute('aria-selected', String(!isReg));
  els.authDisplayField?.classList.toggle('hidden', !isReg);
  els.authConfirmField?.classList.toggle('hidden', !isReg);
  if (els.authPassword) {
    els.authPassword.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
  }
  if (els.btnAuthSubmit) {
    els.btnAuthSubmit.textContent = isReg ? 'Daftar & Lanjutkan' : 'Masuk & Lanjutkan';
  }
  els.authError?.classList.add('hidden');
}

function syncAccountUI() {
  const loggedIn = Boolean(state.userAuthenticated && state.userProfile);
  els.headerUserPill?.classList.toggle('hidden', !loggedIn);
  els.authedBox?.classList.toggle('hidden', !loggedIn);
  els.guestAuth?.classList.toggle('hidden', loggedIn);

  if (loggedIn) {
    const u = state.userProfile;
    const plan = state.userSubscription?.effectivePlan || u.plan || 'free';
    if (els.headerUsername) els.headerUsername.textContent = `@${u.username}`;
    if (els.userAvatar) els.userAvatar.textContent = (u.displayName || u.username || 'A').slice(0, 1).toUpperCase();
    if (els.userDisplay) els.userDisplay.textContent = u.displayName || u.username;
    if (els.userHandle) els.userHandle.textContent = `@${u.username}`;
    if (els.userPlanPill) {
      els.userPlanPill.className = `plan-pill is-${plan}`;
      els.userPlanPill.textContent = plan === 'ultra' ? 'ULTRA' : plan === 'premium' ? 'PREMIUM' : 'FREE';
    }
  }
}

function selectPlan(planCode) {
  const code = planCode === 'ultra' ? 'ultra' : 'premium';
  state.selectedPlan = code;
  const meta = PLAN_FALLBACK[code];

  const isPrem = code === 'premium';
  els.optPremium?.classList.toggle('is-active', isPrem);
  els.optPremium?.setAttribute('aria-checked', String(isPrem));
  els.optUltra?.classList.toggle('is-active', !isPrem);
  els.optUltra?.setAttribute('aria-checked', String(!isPrem));

  els.customDomainBox?.classList.toggle('hidden', isPrem);
  els.orderError?.classList.add('hidden');

  if (els.formTotal) els.formTotal.textContent = formatRupiah(meta.priceIdr);
  if (els.sumPill) {
    els.sumPill.className = `plan-pill ${meta.pillCls}`;
    els.sumPill.textContent = meta.pill;
  }
  if (els.sumTitle) els.sumTitle.textContent = meta.name;
  if (els.sumDesc) els.sumDesc.textContent = meta.desc;
  if (els.sumDuration) els.sumDuration.textContent = meta.durationLabel;
  if (els.sumTotal) els.sumTotal.textContent = formatRupiah(meta.priceIdr);

  if (els.sumFeatures) {
    const domCount = state.totalPublicDomains > 0 ? `${state.totalPublicDomains}` : '10+';
    els.sumFeatures.innerHTML = meta.features
      .map((f) => `<li>${f.replace('SEMUA domain publik aktif', `SEMUA domain publik aktif (${domCount} domain)`)}</li>`)
      .join('');
  }

  syncSummaryDomainPreview();
}

function syncSummaryDomainPreview() {
  if (!els.sumDomainRow || !els.sumDomain) return;
  if (state.selectedPlan === 'ultra') {
    const dom = String(els.inputDomain?.value || '').trim().toLowerCase();
    els.sumDomainRow.classList.remove('hidden');
    els.sumDomain.textContent = dom || 'Belum diisi';
  } else {
    els.sumDomainRow.classList.add('hidden');
  }
}

function buildWaLink(order) {
  const waNum = String(state.qrisConfig?.waCs || '6285117120101').replace(/[^\d]/g, '') || '6285117120101';
  const lines = [
    'Halo Admin AMC Mail, saya ingin konfirmasi pembayaran langganan:',
    `• Invoice: ${order.invoiceCode}`,
    `• Akun: @${order.username}`,
    `• Paket: ${order.planName}`,
    `• Nominal: ${formatRupiah(order.amountIdr)}`,
  ];
  if (order.customDomain) {
    const modeLabel = order.customDomainMode === 'own_domain' ? 'Pakai Domain Sendiri' : 'Bantu Beli & Setup AMC';
    lines.push(`• Custom Domain: ${order.customDomain} (${modeLabel})`);
  }
  const typedNote = String(els.inputPayNote?.value || '').trim();
  const finalNote = typedNote || order.paymentNote || '';
  if (finalNote) lines.push(`• Catatan Transfer: ${finalNote}`);
  lines.push('Mohon dibantu aktivasi paketnya. Terima kasih!');
  return `https://wa.me/${waNum}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function showConfigStage({ updateUrl = false } = {}) {
  stopStatusPoll();
  state.activeOrder = null;
  els.loading?.classList.add('hidden');
  els.stagePayment?.classList.add('hidden');
  els.stageConfig?.classList.remove('hidden');
  updateStepper(1);
  syncAccountUI();
  selectPlan(state.selectedPlan);
  if (updateUrl) {
    try {
      window.history.replaceState({}, '', `/checkout?plan=${encodeURIComponent(state.selectedPlan)}`);
    } catch {}
  }
}

function renderPaymentStage() {
  const order = state.activeOrder;
  if (!order) {
    showConfigStage();
    return;
  }

  els.loading?.classList.add('hidden');
  els.stageConfig?.classList.add('hidden');
  els.stagePayment?.classList.remove('hidden');

  const isUltra = order.planCode === 'ultra';
  const st = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
  const isApproved = order.status === 'approved';
  const isClosed = order.status === 'cancelled' || order.status === 'rejected';
  const isPayable = order.status === 'pending' || order.status === 'waiting_confirmation';

  updateStepper(isApproved ? 3 : 2);

  els.approvedCard?.classList.toggle('hidden', !isApproved);
  els.closedCard?.classList.toggle('hidden', !isClosed);
  els.qrisCard?.classList.toggle('hidden', !isPayable);
  els.confirmBox?.classList.toggle('hidden', !isPayable);
  els.btnCancelOrder?.classList.toggle('hidden', order.status !== 'pending');

  if (isApproved && els.approvedDesc) {
    const expStr = state.userSubscription?.expiresAt ? ` hingga ${formatExpiryDateId(state.userSubscription.expiresAt)}` : '';
    const domStr = order.customDomain ? ` beserta Custom Domain eksklusif "${order.customDomain}"` : '';
    els.approvedDesc.textContent = `Paket ${order.planName}${domStr} sudah aktif di akun @${order.username}${expStr}.`;
    stopStatusPoll();
  }

  if (isClosed) {
    if (els.closedTitle) {
      els.closedTitle.textContent = order.status === 'rejected' ? 'Pesanan Ditolak' : 'Invoice Dibatalkan';
    }
    if (els.closedDesc) {
      els.closedDesc.textContent =
        order.adminNote || 'Invoice ini sudah tidak aktif. Silakan buat pesanan baru jika Anda ingin melanjutkan.';
    }
    stopStatusPoll();
  }

  // Invoice Details panel
  if (els.invCode) els.invCode.textContent = order.invoiceCode;
  if (els.invUser) els.invUser.textContent = `@${order.username}`;
  if (els.invPlan) els.invPlan.textContent = order.planName;
  if (els.invDuration) els.invDuration.textContent = `${order.durationDays} Hari`;
  if (els.invAmount) els.invAmount.textContent = formatRupiah(order.amountIdr);

  if (order.customDomain) {
    els.invDomainRow?.classList.remove('hidden');
    if (els.invDomain) els.invDomain.textContent = order.customDomain;
    els.invModeRow?.classList.remove('hidden');
    if (els.invMode) {
      els.invMode.textContent =
        order.customDomainMode === 'own_domain' ? 'Pakai Domain Sendiri' : 'Bantu Beli & Setup AMC';
    }
  } else {
    els.invDomainRow?.classList.add('hidden');
    els.invModeRow?.classList.add('hidden');
  }

  if (isPayable) {
    const qrisUrl = isUltra
      ? state.qrisConfig?.ultraQrisUrl || '/assets/qris-ultra-499k.png'
      : state.qrisConfig?.premiumQrisUrl || '/assets/qris-premium-49k.png';
    const isExact = isUltra
      ? Boolean(state.qrisConfig?.ultraQrisIsExact)
      : Boolean(state.qrisConfig?.premiumQrisIsExact);

    if (els.payStatusBadge) {
      els.payStatusBadge.className = `badge ${st.cls}`;
      els.payStatusBadge.textContent = st.label;
    }
    if (els.payHeading) {
      els.payHeading.textContent =
        order.status === 'waiting_confirmation'
          ? 'Konfirmasi Diterima — Menunggu Aktivasi Admin'
          : 'Scan QRIS untuk Menyelesaikan Pembayaran';
    }
    if (els.payAmount) els.payAmount.textContent = formatRupiah(order.amountIdr);
    if (els.payExactBadge) {
      els.payExactBadge.textContent = isExact ? 'Nominal Otomatis' : 'Input Nominal Manual';
      els.payExactBadge.className = `badge ${isExact ? 'badge-otp' : 'badge-brand'}`;
    }
    if (els.qrisImg) els.qrisImg.src = qrisUrl;
    if (els.btnDownloadQris) {
      els.btnDownloadQris.href = qrisUrl;
      els.btnDownloadQris.download = isUltra ? 'QRIS-AMC-Mail-Ultra-499k.png' : 'QRIS-AMC-Mail-Premium-49k.png';
    }
    if (els.qrisCaption) {
      els.qrisCaption.innerHTML = isExact
        ? `<strong>Nominal ${formatRupiah(order.amountIdr)} terisi otomatis</strong> saat Anda memindai QRIS ini di e-wallet atau mobile banking.`
        : `Scan QRIS di atas lalu masukkan nominal tepat <strong>${formatRupiah(order.amountIdr)}</strong>.`;
    }
    if (els.inputPayNote && order.paymentNote && !els.inputPayNote.value) {
      els.inputPayNote.value = order.paymentNote;
    }
    if (els.btnConfirmPaid) {
      els.btnConfirmPaid.textContent =
        order.status === 'waiting_confirmation'
          ? 'Perbarui Catatan Pembayaran'
          : 'Saya Sudah Bayar (Kirim Verifikasi)';
    }
    if (els.btnWaCs) {
      els.btnWaCs.href = buildWaLink(order);
    }

    startStatusPoll();
  }
}

function startStatusPoll() {
  if (state.pollTimer) return;
  state.pollTimer = setInterval(() => {
    if (!document.hidden && state.activeOrder && (state.activeOrder.status === 'pending' || state.activeOrder.status === 'waiting_confirmation')) {
      refreshActiveOrderStatus({ silent: true });
    }
  }, 15000);
}

function stopStatusPoll() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

async function refreshActiveOrderStatus({ silent = false } = {}) {
  if (!state.userAuthenticated || !state.activeOrder) return;
  try {
    const res = await apiFetch('/api/user/orders', { user: true });
    state.orders = Array.isArray(res.orders) ? res.orders : [];
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;
    if (res.subscription) state.userSubscription = res.subscription;

    const updated = state.orders.find((o) => o.id === state.activeOrder.id);
    if (updated) {
      const prevStatus = state.activeOrder.status;
      state.activeOrder = updated;
      renderPaymentStage();
      if (prevStatus !== 'approved' && updated.status === 'approved') {
        showToast('Selamat! Pembayaran diverifikasi & paket Anda kini aktif!', 'success');
      } else if (!silent) {
        const meta = ORDER_STATUS_META[updated.status] || ORDER_STATUS_META.pending;
        showToast(`Status invoice ${updated.invoiceCode}: ${meta.label}`);
      }
    }
  } catch (err) {
    if (!silent) showToast(`Gagal mengecek status: ${err.message}`, 'error');
  }
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const isReg = state.authTab === 'register';
  const username = String(els.authUsername?.value || '').trim();
  const displayName = String(els.authDisplay?.value || '').trim();
  const password = String(els.authPassword?.value || '');
  const confirm = String(els.authConfirm?.value || '');

  const showErr = (msg) => {
    if (els.authError) {
      els.authError.textContent = msg;
      els.authError.classList.remove('hidden');
    }
  };
  els.authError?.classList.add('hidden');

  if (username.length < 3) {
    showErr('Username minimal 3 karakter.');
    els.authUsername?.focus();
    return;
  }
  if (password.length < 6) {
    showErr('Password minimal 6 karakter.');
    els.authPassword?.focus();
    return;
  }
  if (isReg && password !== confirm) {
    showErr('Konfirmasi password tidak cocok.');
    els.authConfirm?.focus();
    return;
  }

  if (els.btnAuthSubmit) {
    els.btnAuthSubmit.disabled = true;
    els.btnAuthSubmit.textContent = isReg ? 'Mendaftarkan...' : 'Memverifikasi...';
  }

  try {
    const res = await apiFetch(isReg ? '/api/user/register' : '/api/user/login', {
      method: 'POST',
      body: JSON.stringify(isReg ? { username, displayName, password } : { username, password }),
    });
    state.userToken = res.token || '';
    state.userAuthenticated = true;
    state.userProfile = res.user;
    state.userSubscription = res.subscription || null;
    try {
      localStorage.setItem(STORAGE_KEYS.userToken, state.userToken);
    } catch {}

    syncAccountUI();
    showToast(`${isReg ? 'Akun dibuat' : 'Berhasil masuk'} sebagai @${res.user.username}!`, 'success');

    // If the user opened /checkout?order=<id> before signing in, load their order now!
    if (state.requestedOrderId) {
      await loadOrdersAndResolveTarget(state.requestedOrderId);
    }
  } catch (err) {
    showErr(err.message || 'Gagal autentikasi akun.');
  } finally {
    if (els.btnAuthSubmit) {
      els.btnAuthSubmit.disabled = false;
      syncAuthTabUI();
    }
  }
}

async function handleCreateInvoice(e) {
  e.preventDefault();
  els.orderError?.classList.add('hidden');

  if (!state.userAuthenticated) {
    if (els.orderError) {
      els.orderError.textContent = 'Silakan daftar atau masuk akun AMC Mail di Langkah 1 di atas terlebih dahulu.';
      els.orderError.classList.remove('hidden');
    }
    els.authUsername?.focus();
    showToast('Daftar atau masuk akun terlebih dahulu di bagian atas.', 'error');
    return;
  }

  const planCode = state.selectedPlan === 'ultra' ? 'ultra' : 'premium';
  const customDomain = String(els.inputDomain?.value || '').trim().toLowerCase();
  const modeEl = document.querySelector('input[name="co-domain-mode"]:checked');
  const customDomainMode = modeEl ? modeEl.value : 'buy_and_setup';
  const whatsapp = String(els.inputWa?.value || '').trim();
  const notes = String(els.inputNotes?.value || '').trim();

  if (planCode === 'ultra' && !customDomain) {
    if (els.orderError) {
      els.orderError.textContent = 'Masukkan nama Custom Domain yang diinginkan (contoh: bisnisku.com atau toko.co.id).';
      els.orderError.classList.remove('hidden');
    }
    els.inputDomain?.focus();
    return;
  }

  if (els.btnCreateInvoice) {
    els.btnCreateInvoice.disabled = true;
    els.btnCreateInvoice.textContent = 'Membuat Invoice QRIS...';
  }

  try {
    const res = await apiFetch('/api/user/orders', {
      method: 'POST',
      user: true,
      body: JSON.stringify({ planCode, customDomain, customDomainMode, whatsapp, notes }),
    });
    state.activeOrder = res.order;
    state.orders = res.orders || [];
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;

    try {
      window.history.replaceState({}, '', `/checkout?order=${encodeURIComponent(res.order.id)}`);
    } catch {}

    renderPaymentStage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Invoice ${res.order.invoiceCode} berhasil dibuat! Silakan scan QRIS.`, 'success');
  } catch (err) {
    if (els.orderError) {
      els.orderError.textContent = err.message;
      els.orderError.classList.remove('hidden');
    }
    showToast(err.message, 'error');
  } finally {
    if (els.btnCreateInvoice) {
      els.btnCreateInvoice.disabled = false;
      els.btnCreateInvoice.innerHTML =
        '<span>Lanjut ke Pembayaran QRIS</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>';
    }
  }
}

async function handleConfirmPaid() {
  if (!state.activeOrder || !state.userAuthenticated) return;
  const paymentNote = String(els.inputPayNote?.value || '').trim();

  if (els.btnConfirmPaid) {
    els.btnConfirmPaid.disabled = true;
    els.btnConfirmPaid.textContent = 'Mengirim Verifikasi...';
  }
  try {
    const res = await apiFetch(`/api/user/orders/${encodeURIComponent(state.activeOrder.id)}/confirm`, {
      method: 'POST',
      user: true,
      body: JSON.stringify({ paymentNote }),
    });
    state.activeOrder = res.order;
    state.orders = res.orders || state.orders;
    renderPaymentStage();
    showToast('Konfirmasi pembayaran terkirim! Admin AMC segera memverifikasi & mengaktifkan paket Anda.', 'success');
  } catch (err) {
    showToast(`Gagal mengirim konfirmasi: ${err.message}`, 'error');
  } finally {
    if (els.btnConfirmPaid) {
      els.btnConfirmPaid.disabled = false;
      els.btnConfirmPaid.textContent = 'Perbarui Catatan Pembayaran';
    }
  }
}

async function handleCancelOrder() {
  if (!state.activeOrder || !state.userAuthenticated) return;
  if (!window.confirm(`Batalkan invoice ${state.activeOrder.invoiceCode}?`)) return;
  try {
    const res = await apiFetch(`/api/user/orders/${encodeURIComponent(state.activeOrder.id)}/cancel`, {
      method: 'POST',
      user: true,
    });
    state.orders = res.orders || [];
    const updated = state.orders.find((o) => o.id === state.activeOrder.id);
    if (updated) {
      state.activeOrder = updated;
      renderPaymentStage();
    } else {
      showConfigStage({ updateUrl: true });
    }
    showToast('Invoice dibatalkan.');
  } catch (err) {
    showToast(`Gagal membatalkan invoice: ${err.message}`, 'error');
  }
}

async function loadOrdersAndResolveTarget(targetKey) {
  if (!state.userAuthenticated) return false;
  try {
    const res = await apiFetch('/api/user/orders', { user: true });
    state.orders = Array.isArray(res.orders) ? res.orders : [];
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;
    if (res.subscription) state.userSubscription = res.subscription;

    if (targetKey) {
      const clean = targetKey.trim().toLowerCase();
      const match = state.orders.find(
        (o) => String(o.id).toLowerCase() === clean || String(o.invoiceCode).toLowerCase() === clean
      );
      if (match) {
        state.activeOrder = match;
        state.selectedPlan = match.planCode === 'ultra' ? 'ultra' : 'premium';
        renderPaymentStage();
        return true;
      }
    }
  } catch {}
  return false;
}

function bindEvents() {
  els.btnTheme?.addEventListener('click', toggleTheme);

  els.tabRegister?.addEventListener('click', () => {
    state.authTab = 'register';
    syncAuthTabUI();
  });
  els.tabLogin?.addEventListener('click', () => {
    state.authTab = 'login';
    syncAuthTabUI();
  });
  els.btnTogglePass?.addEventListener('click', () => {
    if (!els.authPassword) return;
    const show = els.authPassword.type === 'password';
    els.authPassword.type = show ? 'text' : 'password';
    els.btnTogglePass.classList.toggle('is-awake', show);
    els.btnTogglePass.setAttribute('aria-pressed', String(show));
  });
  els.authForm?.addEventListener('submit', handleAuthSubmit);

  els.btnSwitchAccount?.addEventListener('click', async () => {
    try {
      await apiFetch('/api/user/logout', { method: 'POST', user: true });
    } catch {}
    state.userToken = '';
    state.userAuthenticated = false;
    state.userProfile = null;
    state.userSubscription = null;
    try {
      localStorage.removeItem(STORAGE_KEYS.userToken);
    } catch {}
    state.authTab = 'login';
    syncAuthTabUI();
    syncAccountUI();
    showToast('Silakan masuk dengan akun AMC Mail lain.');
  });

  document.querySelectorAll('[data-co-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.coPlan === 'ultra' ? 'ultra' : 'premium';
      selectPlan(code);
      try {
        window.history.replaceState({}, '', `/checkout?plan=${code}`);
      } catch {}
    });
  });

  els.inputDomain?.addEventListener('input', () => {
    els.orderError?.classList.add('hidden');
    syncSummaryDomainPreview();
  });

  els.orderForm?.addEventListener('submit', handleCreateInvoice);

  els.btnCopyAmount?.addEventListener('click', () => {
    if (!state.activeOrder) return;
    copyText(String(state.activeOrder.amountIdr), `Nominal ${formatRupiah(state.activeOrder.amountIdr)} disalin`, els.btnCopyAmount);
  });

  els.btnCopyInvoice?.addEventListener('click', () => {
    if (!state.activeOrder) return;
    copyText(state.activeOrder.invoiceCode, `Invoice ${state.activeOrder.invoiceCode} disalin`, els.btnCopyInvoice);
  });

  els.inputPayNote?.addEventListener('input', () => {
    if (state.activeOrder && els.btnWaCs) {
      els.btnWaCs.href = buildWaLink(state.activeOrder);
    }
  });

  els.btnConfirmPaid?.addEventListener('click', handleConfirmPaid);
  els.btnCheckStatus?.addEventListener('click', () => refreshActiveOrderStatus({ silent: false }));
  els.btnCancelOrder?.addEventListener('click', handleCancelOrder);
  els.btnNewOrder?.addEventListener('click', () => showConfigStage({ updateUrl: true }));
  els.btnNewFromClosed?.addEventListener('click', () => showConfigStage({ updateUrl: true }));
}

async function init() {
  if (els.footerYear) els.footerYear.textContent = String(new Date().getFullYear());
  syncThemeUI();
  syncAuthTabUI();

  const params = new URLSearchParams(window.location.search);
  const planParam = (params.get('plan') || '').trim().toLowerCase();
  const orderParam = (params.get('order') || '').trim();
  state.selectedPlan = planParam === 'ultra' ? 'ultra' : 'premium';
  state.requestedOrderId = orderParam;

  try {
    state.userToken = localStorage.getItem(STORAGE_KEYS.userToken) || '';
  } catch {}

  bindEvents();

  try {
    const plansRes = await apiFetch('/api/plans');
    if (plansRes.qrisConfig) state.qrisConfig = plansRes.qrisConfig;
    if (Number(plansRes.totalPublicDomains) > 0) {
      state.totalPublicDomains = Number(plansRes.totalPublicDomains);
    }
  } catch {}

  if (state.userToken) {
    try {
      const sess = await apiFetch('/api/user/session', { user: true });
      if (sess?.user) {
        state.userAuthenticated = true;
        state.userProfile = sess.user;
        state.userSubscription = sess.subscription || null;
      }
    } catch {
      state.userToken = '';
      try {
        localStorage.removeItem(STORAGE_KEYS.userToken);
      } catch {}
    }
  }

  syncAccountUI();

  if (state.requestedOrderId && state.userAuthenticated) {
    const found = await loadOrdersAndResolveTarget(state.requestedOrderId);
    if (found) return;
  }

  showConfigStage();
}

init();
