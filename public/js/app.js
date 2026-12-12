const POLL_INTERVAL_SEC = 10;
const STORAGE_KEYS = {
  theme: 'amc_mail_theme',
  activeAddress: 'amc_mail_active_address',
  adminToken: 'amc_mail_admin_token',
  userToken: 'amc_mail_user_token',
  saved2fa: 'amc_mail_saved_2fa',
  twoFaShares: 'amc_mail_2fa_shares',
};

const LOCAL_PART_REGEX = /^[a-z0-9][a-z0-9._+-]{0,62}$/;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SAMPLE_2FA_KEY = 'JBSWY3DPEHPK3PXP';
const DEFAULT_FREE_DOMAINS = ['simanis.biz.id', 'zizi.web.id', 'bluebot.biz.id', 'almuthi.web.id'];

const ADMIN_VIEW_META = {
  mailboxes: {
    title: 'Buat & Kelola Alamat Email',
    subtitle: 'Buat alamat email baru pada domain Al Muthi Creative, bagikan link kotak masuk baca-saja, atau kelola status aksesnya.',
  },
  compose: {
    title: 'Kirim Email & Riwayat Terkirim',
    subtitle: 'Kirim email keluar langsung dari alamat terdaftar atau domain aktif Al Muthi Creative ke tujuan mana pun.',
  },
  catchall: {
    title: 'Semua Pesan (Catch-All)',
    subtitle: 'Baca langsung seluruh email masuk dan kode OTP dari semua domain AMC dalam satu kotak masuk terpadu.',
  },
  domains: {
    title: 'Kelola Domain AMC',
    subtitle: 'Tambahkan domain baru, atur paket Gratis / Premium / Custom, status aktif, dan hubungkan Cloudflare Email Routing.',
  },
  subscriptions: {
    title: 'Langganan, Order & QRIS Otomatis',
    subtitle: 'Verifikasi pesanan Premium (49k) & Ultra Custom Domain (499k), kelola paket akun publik, dan atur gambar QRIS nominal otomatis.',
  },
  settings: {
    title: 'Pengaturan & Pengiriman Email',
    subtitle: 'Konfigurasi provider pengiriman email keluar, masa retensi pesan, dan simulasi uji kotak masuk.',
  },
};

const state = {
  publicTool: 'inbox',

  domains: [],
  freeDomains: [...DEFAULT_FREE_DOMAINS],
  defaultDomain: 'simanis.biz.id',
  blockedUsernames: [],
  retentionHours: 168,

  activeLocalPart: '',
  activeDomain: '',
  activeMailboxValid: false,
  activeMailboxLabel: '',

  filter: 'all',
  searchQuery: '',
  messages: [],
  counts: { all: 0, inbox: 0, otp: 0, unread: 0 },
  inboxLoading: false,
  inboxError: null,
  inboxErrorCode: null,
  knownMessageIds: new Set(),
  hasLoadedInitialInbox: false,

  selectedId: null,
  selectedDetail: null,
  readerTab: 'html',
  allowExternalImages: true,

  pollTimer: null,

  userToken: '',
  userAuthenticated: false,
  userProfile: null,
  userSubscription: null,
  userMailboxes: [],
  userOrders: [],
  userAuthTab: 'login',
  userAuthBusy: false,
  pendingUpgradeLocalId: null,
  pendingPostAuthAction: null,

  plansMeta: null,
  qrisConfig: {
    premiumQrisUrl: '/assets/qris-amc.png',
    premiumQrisIsExact: false,
    ultraQrisUrl: '/assets/qris-amc.png',
    ultraQrisIsExact: false,
    waCs: '6285117120101',
  },
  selectedOrderPlan: 'premium',
  activeOrder: null,

  twoFaActive: null,
  twoFaCurrentCode: '',
  twoFaSaved: [],
  twoFaCloud: [],
  twoFaSaveScope: 'cloud',
  twoFaFilter: 'all',
  twoFaShares: [],
  twoFaSharedView: null,
  twoFaTimer: null,
  twoFaLastEpoch: -1,

  qrModalTab: 'camera',
  qrStream: null,
  qrScanRaf: null,
  qrFacingMode: 'environment',
  qrBusy: false,
  qrMigrationAccounts: [],

  adminToken: '',
  adminAuthenticated: false,
  adminDefaultPin: false,
  adminView: 'mailboxes',
  adminMailboxes: [],
  adminMailboxAddressSet: new Set(),
  adminDomains: [],
  adminOrders: [],
  adminUsers: [],
  adminSubStats: null,
  adminQrisDraft: {
    premiumQrisUrl: '/assets/qris-amc.png',
    premiumQrisIsExact: false,
    ultraQrisUrl: '/assets/qris-amc.png',
    ultraQrisIsExact: false,
    waCs: '6285117120101',
  },
  adminMessages: [],
  adminSelectedId: null,
  adminSelectedDetail: null,
  adminReaderTab: 'html',
  adminAllowImages: true,
  outboundConfig: null,
  adminSentEmails: [],
  composeFromMode: 'mailbox',
  composeBodyMode: 'text',
  composeAttachments: [],
  composeReplyContext: null,
  composeSending: false,
  lastFocusedBeforeModal: null,
};

const $ = (id) => document.getElementById(id);

const els = {
  sidebarBrandSub: $('sidebar-brand-sub'),
  mobileBrandSub: $('mobile-brand-sub'),
  sidebarPublicBlock: $('sidebar-public-block'),
  sidebarAdminBlock: $('sidebar-admin-block'),

  sidebarActiveAddr: $('sidebar-active-addr'),
  btnSidebarCopy: $('btn-sidebar-copy'),

  btnSidebarQuickCreate: $('btn-sidebar-quick-create'),
  btnSidebarQuickCompose: $('btn-sidebar-quick-compose'),
  adminSideMailboxes: $('admin-side-mailboxes'),
  adminSideSent: $('admin-side-sent'),
  adminSideMessages: $('admin-side-messages'),
  adminSideDomains: $('admin-side-domains'),
  adminSideOrders: $('admin-side-orders'),

  btnSidebarTheme: $('btn-sidebar-theme'),
  sidebarThemeLabel: $('sidebar-theme-label'),
  sidebarThemeSub: $('sidebar-theme-sub'),
  sidebarBlobVisual: $('sidebar-blob-visual'),
  btnSidebarLogout: $('btn-sidebar-logout'),

  publicToolNav: $('public-tool-nav'),
  publicNavBlob: $('public-nav-blob'),
  btnThemeToggle: $('btn-theme-toggle'),
  btnOpenAdmin: $('btn-open-admin'),
  btnMobileLogout: $('btn-mobile-logout'),

  mobNavAdminBar: $('mob-nav-admin-bar'),

  adminWorkspaceShell: $('admin-workspace-shell'),
  publicViewerShell: $('public-viewer-shell'),
  adminReaderBanner: $('admin-reader-banner'),

  toolPanelInbox: $('tool-panel-inbox'),
  toolPanel2fa: $('tool-panel-2fa'),
  toolPanelPricing: $('tool-panel-pricing'),

  adminViewTitle: $('admin-view-title'),
  adminViewSubtitle: $('admin-view-subtitle'),
  adminDefaultPinWarning: $('admin-default-pin-warning'),

  kpiTotalMailboxes: $('kpi-total-mailboxes'),
  kpiActiveMailboxes: $('kpi-active-mailboxes'),
  kpiTotalEmails: $('kpi-total-emails'),
  kpiEmails24h: $('kpi-emails-24h'),
  kpiTotalSent: $('kpi-total-sent'),
  kpiSent24h: $('kpi-sent-24h'),
  kpiActiveDomains: $('kpi-active-domains'),
  kpiPendingDomains: $('kpi-pending-domains'),

  adminViewMailboxes: $('admin-view-mailboxes'),
  adminViewCompose: $('admin-view-compose'),
  adminViewCatchall: $('admin-view-catchall'),
  adminViewDomains: $('admin-view-domains'),
  adminViewSubscriptions: $('admin-view-subscriptions'),
  adminViewSettings: $('admin-view-settings'),

  composeProviderPill: $('compose-provider-pill'),
  composeReplyBanner: $('compose-reply-banner'),
  composeReplyInfo: $('compose-reply-info'),
  btnComposeCancelReply: $('btn-compose-cancel-reply'),
  adminComposeForm: $('admin-compose-form'),
  composeFromMailboxWrap: $('compose-from-mailbox-wrap'),
  composeFromCustomWrap: $('compose-from-custom-wrap'),
  selectComposeFromMailbox: $('select-compose-from-mailbox'),
  inputComposeFromName: $('input-compose-from-name'),
  inputComposeFromUser: $('input-compose-from-user'),
  selectComposeFromDomain: $('select-compose-from-domain'),
  inputComposeFromNameCustom: $('input-compose-from-name-custom'),
  checkComposeRegisterMb: $('check-compose-register-mb'),
  inputComposeTo: $('input-compose-to'),
  btnComposeToggleExtra: $('btn-compose-toggle-extra'),
  composeExtraFields: $('compose-extra-fields'),
  inputComposeCc: $('input-compose-cc'),
  inputComposeBcc: $('input-compose-bcc'),
  inputComposeReplyto: $('input-compose-replyto'),
  inputComposeSubject: $('input-compose-subject'),
  inputComposeBody: $('input-compose-body'),
  btnComposePreviewHtml: $('btn-compose-preview-html'),
  composeHtmlPreviewWrap: $('compose-html-preview-wrap'),
  composeHtmlPreviewFrame: $('compose-html-preview-frame'),
  inputComposeFiles: $('input-compose-files'),
  btnComposeAddFile: $('btn-compose-add-file'),
  composeAttHint: $('compose-att-hint'),
  composeAttachmentsList: $('compose-attachments-list'),
  composeFeedback: $('compose-feedback'),
  btnComposeSubmit: $('btn-compose-submit'),
  btnComposeSubmitLabel: $('btn-compose-submit-label'),
  btnComposeReset: $('btn-compose-reset'),
  btnAdminRefreshSent: $('btn-admin-refresh-sent'),
  adminSentFilterDomain: $('admin-sent-filter-domain'),
  adminSentFilterStatus: $('admin-sent-filter-status'),
  adminSentFilterSearch: $('admin-sent-filter-search'),
  adminSentTbody: $('admin-sent-tbody'),

  adminOutboundForm: $('admin-outbound-form'),
  outboundStatusBadge: $('outbound-status-badge'),
  selectOutboundProvider: $('select-outbound-provider'),
  inputOutboundFromName: $('input-outbound-from-name'),
  outboundPanelCloudflare: $('outbound-panel-cloudflare'),
  outboundPanelBrevo: $('outbound-panel-brevo'),
  outboundPanelResend: $('outbound-panel-resend'),
  outboundPanelSmtp: $('outbound-panel-smtp'),
  outboundCfBindingBadge: $('outbound-cf-binding-badge'),
  inputOutboundBrevoKey: $('input-outbound-brevo-key'),
  outboundBrevoStatus: $('outbound-brevo-status'),
  btnClearBrevoKey: $('btn-clear-brevo-key'),
  inputOutboundResendKey: $('input-outbound-resend-key'),
  outboundResendStatus: $('outbound-resend-status'),
  btnClearResendKey: $('btn-clear-resend-key'),
  inputOutboundSmtpHost: $('input-outbound-smtp-host'),
  inputOutboundSmtpPort: $('input-outbound-smtp-port'),
  selectOutboundSmtpSecure: $('select-outbound-smtp-secure'),
  inputOutboundSmtpUser: $('input-outbound-smtp-user'),
  inputOutboundSmtpPass: $('input-outbound-smtp-pass'),
  outboundSmtpStatus: $('outbound-smtp-status'),
  btnClearSmtpPass: $('btn-clear-smtp-pass'),

  adminQuickMailboxForm: $('admin-quick-mailbox-form'),
  inputQuickUsername: $('input-quick-username'),
  selectQuickDomain: $('select-quick-domain'),
  inputQuickLabel: $('input-quick-label'),
  adminCreateMailboxForm: $('admin-create-mailbox-form'),
  inputNewMailboxes: $('input-new-mailboxes'),
  selectNewMailboxDomain: $('select-new-mailbox-domain'),
  inputNewMailboxLabel: $('input-new-mailbox-label'),
  adminMailboxFilterDomain: $('admin-mailbox-filter-domain'),
  adminMailboxFilterSearch: $('admin-mailbox-filter-search'),
  btnAdminRefreshMailboxes: $('btn-admin-refresh-mailboxes'),
  adminMailboxesTbody: $('admin-mailboxes-tbody'),

  adminFilterDomain: $('admin-filter-domain'),
  adminFilterSearch: $('admin-filter-search'),
  btnAdminRefreshMsgs: $('btn-admin-refresh-msgs'),
  adminCatchallWorkspace: $('admin-catchall-workspace'),
  adminCatchallCountLabel: $('admin-catchall-count-label'),
  adminCatchallList: $('admin-catchall-list'),
  adminCatchallEmpty: $('admin-catchall-empty'),
  adminCatchallReader: $('admin-catchall-reader'),

  adminAddDomainForm: $('admin-add-domain-form'),
  inputNewDomains: $('input-new-domains'),
  selectNewDomainStatus: $('select-new-domain-status'),
  inputNewDomainNotes: $('input-new-domain-notes'),
  adminDomainsTbody: $('admin-domains-tbody'),

  adminSettingsForm: $('admin-settings-form'),
  selectRetentionHours: $('select-retention-hours'),
  checkAutoRegister: $('check-auto-register'),
  inputBlockedUsers: $('input-blocked-users'),
  btnAdminPurge: $('btn-admin-purge'),

  adminSimForm: $('admin-sim-form'),
  inputAdminSimTo: $('input-admin-sim-to'),
  selectAdminSimType: $('select-admin-sim-type'),

  addressForm: $('address-form'),
  inputUsername: $('input-username'),
  selectDomain: $('select-domain'),
  btnOpenInbox: $('btn-open-inbox'),
  btnCopyEmail: $('btn-copy-email'),
  btnCopyLabel: $('btn-copy-label'),
  builderError: $('builder-error'),
  readonlyNotice: $('readonly-notice'),
  btnRefreshInbox: $('btn-refresh-inbox'),

  mailWorkspace: $('mail-workspace'),
  inboxActiveLabel: $('inbox-active-label'),
  btnClearInbox: $('btn-clear-inbox'),
  inputInboxSearch: $('input-inbox-search'),
  inboxList: $('inbox-list'),
  countAll: $('count-all'),

  readerEmpty: $('reader-empty'),
  readerContent: $('reader-content'),

  domainPills: $('domain-pills'),
  retentionInfo: $('retention-info'),
  footerYear: $('footer-year'),

  twofaSharedCard: $('twofa-shared-card'),
  twofaSharedLabel: $('twofa-shared-label'),
  twofaSharedExp: $('twofa-shared-exp'),
  twofaSharedCode: $('twofa-shared-code'),
  btnExitShared2fa: $('btn-exit-shared-2fa'),
  btnCopyShared2fa: $('btn-copy-shared-2fa'),
  twofaForm: $('twofa-form'),
  input2faLabel: $('input-2fa-label'),
  input2faSecret: $('input-2fa-secret'),
  btn2faGenerate: $('btn-2fa-generate'),
  btn2faSave: $('btn-2fa-save'),
  btn2faSample: $('btn-2fa-sample'),
  btn2faClear: $('btn-2fa-clear'),
  twofaError: $('twofa-error'),
  twofaActiveTitle: $('twofa-active-title'),
  twofaStatusPill: $('twofa-status-pill'),
  twofaCurrentCode: $('twofa-current-code'),
  btnCopy2faCode: $('btn-copy-2fa-code'),
  select2faShareExp: $('select-2fa-share-exp'),
  btn2faCreateShare: $('btn-2fa-create-share'),
  twofaShareOutput: $('twofa-share-output'),
  input2faShareUrl: $('input-2fa-share-url'),
  btnCopy2faShareUrl: $('btn-copy-2fa-share-url'),
  twofaSaveScopeBar: $('twofa-save-scope-bar'),
  btnScopeCloud: $('btn-scope-cloud'),
  btnScopeLocal: $('btn-scope-local'),
  twofaSavedSubtitle: $('twofa-saved-subtitle'),
  twofaSavedCount: $('twofa-saved-count'),
  twofaSyncBanner: $('twofa-sync-banner'),
  twofaSyncTitle: $('twofa-sync-title'),
  twofaSyncSub: $('twofa-sync-sub'),
  twofaSyncActions: $('twofa-sync-actions'),
  twofaMigrateBanner: $('twofa-migrate-banner'),
  twofaMigrateTitle: $('twofa-migrate-title'),
  twofaMigrateSub: $('twofa-migrate-sub'),
  btnTwofaMigrateAll: $('btn-twofa-migrate-all'),
  twofaScopeFilters: $('twofa-scope-filters'),
  twofaSavedList: $('twofa-saved-list'),
  twofaSharesWrap: $('twofa-shares-wrap'),
  twofaSharesList: $('twofa-shares-list'),

  btnOpenUserAuth: $('btn-open-user-auth'),
  headerUserDot: $('header-user-dot'),
  headerUserLabel: $('header-user-label'),
  userAuthModal: $('user-auth-modal'),
  userAuthModalHeading: $('user-auth-modal-heading'),
  btnCloseUserAuth: $('btn-close-user-auth'),
  userAuthGuestView: $('user-auth-guest-view'),
  tabUserLogin: $('tab-user-login'),
  tabUserRegister: $('tab-user-register'),
  userAuthForm: $('user-auth-form'),
  userAuthSubtitle: $('user-auth-subtitle'),
  inputUserUsername: $('input-user-username'),
  fieldUserDisplay: $('field-user-display'),
  inputUserDisplay: $('input-user-display'),
  inputUserPassword: $('input-user-password'),
  btnUserTogglePass: $('btn-user-toggle-pass'),
  fieldUserPasswordConfirm: $('field-user-password-confirm'),
  inputUserPasswordConfirm: $('input-user-password-confirm'),
  userAuthMigrateBox: $('user-auth-migrate-box'),
  userAuthMigrateHeadText: $('user-auth-migrate-head-text'),
  checkUserAuthMigrate: $('check-user-auth-migrate'),
  userAuthMigrateCheckboxLabel: $('user-auth-migrate-checkbox-label'),
  userAuthError: $('user-auth-error'),
  btnUserAuthSubmit: $('btn-user-auth-submit'),
  userAuthProfileView: $('user-auth-profile-view'),
  userProfileAvatar: $('user-profile-avatar'),
  userProfileName: $('user-profile-name'),
  userProfileHandle: $('user-profile-handle'),
  userProfilePlanBadge: $('user-profile-plan-badge'),
  userProfileEmailQuota: $('user-profile-email-quota'),
  userProfileCloudCount: $('user-profile-cloud-count'),
  userProfileLocalCount: $('user-profile-local-count'),
  btnProfileOpenPricing: $('btn-profile-open-pricing'),
  btnProfileMigrateLocal: $('btn-profile-migrate-local'),
  btnProfileOpen2fa: $('btn-profile-open-2fa'),
  btnUserLogout: $('btn-user-logout'),

  /* Inbox Self-Service Mailbox Bar */
  userMailboxStrip: $('user-mailbox-strip'),
  userMailboxGuest: $('user-mailbox-guest'),
  userMailboxAuthed: $('user-mailbox-authed'),
  btnInboxOpenRegister: $('btn-inbox-open-register'),
  btnInboxViewPlans: $('btn-inbox-view-plans'),
  inboxUserPlanPill: $('inbox-user-plan-pill'),
  inboxUserQuotaText: $('inbox-user-quota-text'),
  btnInboxUpgradePlan: $('btn-inbox-upgrade-plan'),
  userCreateMailForm: $('user-create-mail-form'),
  inputUserNewMb: $('input-user-new-mb'),
  btnUserRandomMb: $('btn-user-random-mb'),
  selectUserNewDomain: $('select-user-new-domain'),
  btnUserCreateMb: $('btn-user-create-mb'),
  userCreateMbError: $('user-create-mb-error'),
  userMyMailboxesWrap: $('user-my-mailboxes-wrap'),
  userMyMailboxesCount: $('user-my-mailboxes-count'),
  userMyMailboxesList: $('user-my-mailboxes-list'),

  /* 2FA QR Scanner */
  btn2faScanQr: $('btn-2fa-scan-qr'),
  twofaQrModal: $('twofa-qr-modal'),
  btnCloseTwofaQr: $('btn-close-twofa-qr'),
  tabQrCamera: $('tab-qr-camera'),
  tabQrImage: $('tab-qr-image'),
  qrPanelCamera: $('qr-panel-camera'),
  qrPanelImage: $('qr-panel-image'),
  qrCameraVideo: $('qr-camera-video'),
  qrCameraOverlay: $('qr-camera-overlay'),
  qrCameraOverlayMsg: $('qr-camera-overlay-msg'),
  btnQrFallbackUpload: $('btn-qr-fallback-upload'),
  qrCameraStatus: $('qr-camera-status'),
  btnQrSwitchCamera: $('btn-qr-switch-camera'),
  qrDropzone: $('qr-dropzone'),
  inputQrFile: $('input-qr-file'),
  qrUploadPreview: $('qr-upload-preview'),
  qrUploadPreviewImg: $('qr-upload-preview-img'),
  qrMigrationResult: $('qr-migration-result'),
  qrMigrationTitle: $('qr-migration-title'),
  btnQrImportAll: $('btn-qr-import-all'),
  qrMigrationList: $('qr-migration-list'),
  qrScanError: $('qr-scan-error'),

  /* Pricing, Checkout & QRIS Order Page */
  pricingActivePlanPill: $('pricing-active-plan-pill'),
  pricingActivePlanExp: $('pricing-active-plan-exp'),
  pricingActivePlanQuota: $('pricing-active-plan-quota'),
  pricingAccountActions: $('pricing-account-actions'),
  pricingTotalDomainsLabel: $('pricing-total-domains-label'),
  btnChoosePlanFree: $('btn-choose-plan-free'),
  btnChoosePlanPremium: $('btn-choose-plan-premium'),
  btnChoosePlanUltra: $('btn-choose-plan-ultra'),
  subscriptionOrderForm: $('subscription-order-form'),
  optOrderPremium: $('opt-order-premium'),
  optOrderUltra: $('opt-order-ultra'),
  checkoutCustomDomainBox: $('checkout-custom-domain-box'),
  inputOrderCustomDomain: $('input-order-custom-domain'),
  inputOrderWhatsapp: $('input-order-whatsapp'),
  inputOrderNotes: $('input-order-notes'),
  orderFormError: $('order-form-error'),
  checkoutTotalPrice: $('checkout-total-price'),
  btnSubmitOrder: $('btn-submit-order'),
  paymentCardTitle: $('payment-card-title'),
  paymentCardSub: $('payment-card-sub'),
  paymentInvoiceStatus: $('payment-invoice-status'),
  payMetaPlan: $('pay-meta-plan'),
  payMetaInvoiceRow: $('pay-meta-invoice-row'),
  payMetaInvoice: $('pay-meta-invoice'),
  payMetaDomainRow: $('pay-meta-domain-row'),
  payMetaDomain: $('pay-meta-domain'),
  payMetaAmount: $('pay-meta-amount'),
  btnCopyPayAmount: $('btn-copy-pay-amount'),
  paymentQrisImg: $('payment-qris-img'),
  paymentQrisCaption: $('payment-qris-caption'),
  btnDownloadQris: $('btn-download-qris'),
  paymentConfirmBox: $('payment-confirm-box'),
  inputPaymentNote: $('input-payment-note'),
  btnConfirmOrderPaid: $('btn-confirm-order-paid'),
  btnOrderWaCs: $('btn-order-wa-cs'),
  pricingOrdersCard: $('pricing-orders-card'),
  btnRefreshUserOrders: $('btn-refresh-user-orders'),
  userOrdersList: $('user-orders-list'),

  /* Admin Domains Tier + Admin Subscriptions & QRIS */
  selectNewDomainTier: $('select-new-domain-tier'),
  adminStatPendingOrders: $('admin-stat-pending-orders'),
  adminStatTotalUsers: $('admin-stat-total-users'),
  adminStatPremiumUsers: $('admin-stat-premium-users'),
  adminStatUltraUsers: $('admin-stat-ultra-users'),
  btnAdminRefreshSubs: $('btn-admin-refresh-subs'),
  adminOrdersTbody: $('admin-orders-tbody'),
  adminUsersTbody: $('admin-users-tbody'),
  adminQrisForm: $('admin-qris-form'),
  adminQrisPremiumBadge: $('admin-qris-premium-badge'),
  adminQrisPremiumPreview: $('admin-qris-premium-preview'),
  inputAdminQrisPremium: $('input-admin-qris-premium'),
  btnResetQrisPremium: $('btn-reset-qris-premium'),
  checkQrisPremiumExact: $('check-qris-premium-exact'),
  adminQrisUltraBadge: $('admin-qris-ultra-badge'),
  adminQrisUltraPreview: $('admin-qris-ultra-preview'),
  inputAdminQrisUltra: $('input-admin-qris-ultra'),
  btnResetQrisUltra: $('btn-reset-qris-ultra'),
  checkQrisUltraExact: $('check-qris-ultra-exact'),
  inputAdminWaCs: $('input-admin-wa-cs'),
  btnAdminSaveQris: $('btn-admin-save-qris'),

  adminUserPlanModal: $('admin-user-plan-modal'),
  btnCloseAdminUserPlan: $('btn-close-admin-user-plan'),
  adminUserPlanForm: $('admin-user-plan-form'),
  inputAdminPlanUserid: $('input-admin-plan-userid'),
  adminPlanUserCaption: $('admin-plan-user-caption'),
  selectAdminUserPlan: $('select-admin-user-plan'),
  fieldAdminPlanDays: $('field-admin-plan-days'),
  inputAdminPlanDays: $('input-admin-plan-days'),
  fieldAdminPlanDomain: $('field-admin-plan-domain'),
  inputAdminPlanDomain: $('input-admin-plan-domain'),
  adminUserPlanError: $('admin-user-plan-error'),
  btnSubmitAdminUserPlan: $('btn-submit-admin-user-plan'),

  adminModal: $('admin-modal'),
  btnCloseAdmin: $('btn-close-admin'),
  adminLoginForm: $('admin-login-form'),
  inputAdminPin: $('input-admin-pin'),
  adminLoginError: $('admin-login-error'),

  sentDetailModal: $('sent-detail-modal'),
  sentDetailTitle: $('sent-detail-title'),
  sentDetailBody: $('sent-detail-body'),
  btnCloseSentDetail: $('btn-close-sent-detail'),

  toastStack: $('toast-stack'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getActiveAddress() {
  if (!state.activeLocalPart || !state.activeDomain) return '';
  return `${state.activeLocalPart}@${state.activeDomain}`;
}

function formatRelativeTime(ts) {
  if (!ts) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

function formatFullDateTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRetentionLabel(hours) {
  const h = Number(hours || 168);
  if (h < 48) return `${h} jam`;
  return `${Math.round(h / 24)} hari`;
}

const copyBtnStateMap = new WeakMap();
const refreshBtnBusySet = new WeakSet();
let lastClickedButton = null;
let navBlobGlideTimer = null;

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function triggerClassAnim(el, className, durationMs = 620) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => {
    el.classList.remove(className);
  }, durationMs);
}

/* ---- AMC Confirm Dialog: pengganti confirm() bawaan browser, sesuai tema ---- */
function amcConfirm({
  title = 'Konfirmasi',
  message = '',
  confirmText = 'Ya, Hapus',
  cancelText = 'Batal',
  danger = true,
} = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const root = document.createElement('div');
    root.className = 'amc-confirm-backdrop';
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    root.innerHTML = `
      <div class="amc-confirm-panel ${danger ? 'is-danger' : ''}">
        <div class="amc-confirm-icon">${danger ? TRASH_SVG : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4M12 8h.01"></path></svg>'}</div>
        <h3 class="amc-confirm-title">${escapeHtml(title)}</h3>
        <p class="amc-confirm-msg">${escapeHtml(message)}</p>
        <div class="amc-confirm-actions">
          <button type="button" class="btn btn-soft" data-confirm-cancel>${escapeHtml(cancelText)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-confirm-ok>${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    requestAnimationFrame(() => root.classList.add('is-open'));
    const okBtn = root.querySelector('[data-confirm-ok]');
    okBtn.focus();

    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      root.classList.remove('is-open');
      root.classList.add('is-closing');
      setTimeout(() => {
        root.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
      }, prefersReducedMotion() ? 0 : 220);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      if (e.key === 'Enter' && document.activeElement?.hasAttribute('data-confirm-cancel')) { e.preventDefault(); finish(false); }
    };
    document.addEventListener('keydown', onKey, true);
    root.addEventListener('click', (e) => {
      if (e.target === root || e.target.closest('[data-confirm-cancel]')) finish(false);
      else if (e.target.closest('[data-confirm-ok]')) finish(true);
    });
  });
}

/* ---- AMC Trash Motion: animasi buang/hapus (item menyusut, berputar, jatuh ke tong sampah) ---- */
const TRASH_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="amc-trash-lid"><path d="M3 6h18"></path><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"></path></g><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>';

function spawnTrashPuff(rect) {
  if (prefersReducedMotion() || !rect) return;
  const puff = document.createElement('div');
  puff.className = 'amc-trash-puff';
  const size = 46;
  const cx = Math.min(Math.max(rect.left + rect.width / 2, size), window.innerWidth - size);
  const cy = Math.min(Math.max(rect.top + rect.height / 2, size), window.innerHeight - size);
  puff.style.left = `${cx}px`;
  puff.style.top = `${cy}px`;
  let bits = '';
  for (let i = 0; i < 8; i += 1) {
    const ang = (Math.PI * 2 * i) / 8 + Math.random() * 0.5;
    const dist = 26 + Math.random() * 26;
    bits += `<i style="--tx:${(Math.cos(ang) * dist).toFixed(1)}px;--ty:${(Math.sin(ang) * dist - 10).toFixed(1)}px;--d:${(i * 22) % 120}ms"></i>`;
  }
  puff.innerHTML = `<span class="amc-trash-bin">${TRASH_SVG}</span>${bits}`;
  document.body.appendChild(puff);
  setTimeout(() => puff.remove(), 1100);
}

/** Animasikan elemen yang dihapus lalu selesai saat animasi usai. */
async function animateRemove(el, { puff = true, delay = 0 } = {}) {
  if (!el || !el.isConnected) return;
  if (prefersReducedMotion()) return;
  if (delay) await waitMs(delay);
  const rect = el.getBoundingClientRect();
  const isRow = el.tagName === 'TR';
  if (!isRow) {
    el.style.setProperty('--amc-h', `${Math.round(rect.height)}px`);
  }
  el.classList.add(isRow ? 'amc-removing-row' : 'amc-removing');
  if (puff) spawnTrashPuff(rect);
  await waitMs(isRow ? 560 : 640);
}

/** Animasikan banyak elemen berurutan (stagger) - untuk hapus semua. */
async function animateRemoveMany(nodes, { max = 8 } = {}) {
  const list = Array.from(nodes || []).slice(0, max);
  if (!list.length || prefersReducedMotion()) return;
  await Promise.all(list.map((n, i) => animateRemove(n, { puff: i === 0, delay: i * 70 })));
}

function findMsgCardEls(id) {
  const safe = String(id).replace(/"/g, '\\"');
  return document.querySelectorAll(
    `[data-open-id="${safe}"], [data-admin-open-id="${safe}"], [data-ms-open-id="${safe}"]`
  );
}

function spawnSkySparkles(targetEl, count = 5, palette = 'sky') {
  if (!targetEl || prefersReducedMotion()) return;
  const rect = targetEl.getBoundingClientRect();
  if (!rect.width && !rect.height) return;

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const burst = document.createElement('div');
  burst.className = `amc-sparkle-burst is-${palette}`;
  burst.style.left = `${Math.round(cx)}px`;
  burst.style.top = `${Math.round(cy)}px`;

  const halfW = Math.min(rect.width * 0.42, 46);
  const halfH = Math.min(rect.height * 0.42, 22);

  for (let i = 0; i < count; i++) {
    const star = document.createElement('i');
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2 + (i % 2 === 0 ? 0.18 : -0.18);
    const dist = 14 + (i % 3) * 6;
    const ox = Math.cos(angle) * (halfW * 0.55);
    const oy = Math.sin(angle) * (halfH * 0.55);
    const tx = Math.cos(angle) * (halfW * 0.55 + dist);
    const ty = Math.sin(angle) * (halfH * 0.55 + dist) - 3;
    star.style.setProperty('--ox', `${ox.toFixed(1)}px`);
    star.style.setProperty('--oy', `${oy.toFixed(1)}px`);
    star.style.setProperty('--tx', `${tx.toFixed(1)}px`);
    star.style.setProperty('--ty', `${ty.toFixed(1)}px`);
    star.style.setProperty('--sdelay', `${i * 32}ms`);
    star.style.setProperty('--ssize', `${i % 2 === 0 ? 8 : 6}px`);
    burst.appendChild(star);
  }

  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 720);
}

function triggerCopyFeedback(btnEl) {
  if (!btnEl || !(btnEl instanceof HTMLElement)) return;

  let labelEl = btnEl.querySelector('span:not(.amc-jelly-ripple)');
  if (!labelEl) {
    const textNodes = Array.from(btnEl.childNodes).filter(
      (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0
    );
    if (textNodes.length > 0) {
      const wrap = document.createElement('span');
      wrap.className = 'btn-copy-text';
      wrap.textContent = textNodes.map((n) => n.textContent).join('').trim();
      textNodes.forEach((n) => n.remove());
      btnEl.appendChild(wrap);
      labelEl = wrap;
    }
  }

  let checkSvg = btnEl.querySelector('.amc-copy-check-icon');
  if (!checkSvg) {
    checkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    checkSvg.setAttribute('viewBox', '0 0 24 24');
    checkSvg.setAttribute('fill', 'none');
    checkSvg.setAttribute('stroke', 'currentColor');
    checkSvg.setAttribute('stroke-width', '2.6');
    checkSvg.setAttribute('stroke-linecap', 'round');
    checkSvg.setAttribute('stroke-linejoin', 'round');
    checkSvg.setAttribute('aria-hidden', 'true');
    checkSvg.classList.add('amc-copy-check-icon');
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', '20 6 9 17 4 12');
    checkSvg.appendChild(poly);
    btnEl.insertBefore(checkSvg, btnEl.firstChild);
  }

  let saved = copyBtnStateMap.get(btnEl);
  if (!saved) {
    const rect = btnEl.getBoundingClientRect();
    saved = {
      origLabel: labelEl ? labelEl.textContent : '',
      origMinWidth: btnEl.style.minWidth || '',
      lockedWidth: rect.width > 0 ? `${Math.ceil(rect.width)}px` : '',
      timer: null,
    };
    copyBtnStateMap.set(btnEl, saved);
  } else if (saved.timer) {
    clearTimeout(saved.timer);
  }

  if (saved.lockedWidth) {
    btnEl.style.minWidth = saved.lockedWidth;
  }

  if (labelEl && saved.origLabel) {
    const isOtpPill = btnEl.hasAttribute('data-quick-otp') || btnEl.hasAttribute('data-copy-otp');
    labelEl.textContent = isOtpPill ? 'OTP Tersalin!' : 'Tersalin!';
  }

  btnEl.classList.remove('is-copied', 'is-copy-pop');
  void btnEl.offsetWidth;
  btnEl.classList.add('is-copied', 'is-copy-pop');
  spawnSkySparkles(btnEl, 6, 'mint');

  saved.timer = setTimeout(() => {
    btnEl.classList.remove('is-copied', 'is-copy-pop');
    if (labelEl && saved.origLabel) {
      labelEl.textContent = saved.origLabel;
    }
    btnEl.style.minWidth = saved.origMinWidth;
    copyBtnStateMap.delete(btnEl);
  }, 1600);
}

async function runRefreshWithAnim(btnEl, asyncAction) {
  if (!btnEl) {
    return typeof asyncAction === 'function' ? asyncAction() : undefined;
  }
  if (refreshBtnBusySet.has(btnEl)) return undefined;
  refreshBtnBusySet.add(btnEl);

  btnEl.classList.remove('is-refresh-done');
  btnEl.classList.add('is-refreshing');

  try {
    const minSpin = prefersReducedMotion() ? Promise.resolve() : waitMs(680);
    const [res] = await Promise.all([
      Promise.resolve().then(() => (typeof asyncAction === 'function' ? asyncAction() : undefined)),
      minSpin,
    ]);
    btnEl.classList.remove('is-refreshing');
    if (!prefersReducedMotion()) {
      btnEl.classList.add('is-refresh-done');
      spawnSkySparkles(btnEl, 4, 'sky');
      setTimeout(() => btnEl.classList.remove('is-refresh-done'), 560);
    }
    return res;
  } catch (err) {
    btnEl.classList.remove('is-refreshing');
    throw err;
  } finally {
    refreshBtnBusySet.delete(btnEl);
  }
}

function pulseCodeElement(el) {
  if (!el) return;
  triggerClassAnim(el, 'is-code-pop', 520);
}

function showToast(message, variant = 'default') {
  const div = document.createElement('div');
  const vClass = variant === 'error' ? 'is-error' : variant === 'success' ? 'is-success' : 'is-info';
  div.className = `toast ${vClass}`;

  const iconSvg =
    variant === 'success'
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>'
      : variant === 'error'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.2L19 10l-5.1 1.8L12 17l-1.9-5.2L5 10l5.1-1.8L12 3z"></path></svg>';

  const badge = document.createElement('span');
  badge.className = 'toast-blob-icon';
  badge.innerHTML = iconSvg;

  const textSpan = document.createElement('span');
  textSpan.className = 'toast-msg';
  textSpan.textContent = message;

  div.appendChild(badge);
  div.appendChild(textSpan);
  els.toastStack.appendChild(div);

  setTimeout(() => {
    div.classList.add('is-leaving');
    setTimeout(() => div.remove(), 280);
  }, 2900);
}

async function copyText(text, successMsg = 'Disalin ke clipboard', triggerEl = null) {
  const targetBtn = triggerEl || lastClickedButton;
  try {
    if (navigator.clipboard && window.isSecureContext) {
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
    if (targetBtn && targetBtn.isConnected) {
      triggerCopyFeedback(targetBtn);
    }
    if (successMsg) showToast(successMsg, 'success');
    return true;
  } catch {
    showToast('Gagal menyalin otomatis. Salin secara manual.', 'error');
    return false;
  }
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if ((options.admin || options.withOptionalAdmin) && state.adminToken) {
    headers.set('Authorization', `Bearer ${state.adminToken}`);
  }
  if ((options.user || options.withOptionalUser) && state.userToken) {
    headers.set('X-User-Token', state.userToken);
  }
  const res = await fetch(path, { credentials: 'same-origin', ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const errMsg = (data && data.error) || `HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

function syncThemeUI() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (els.btnThemeToggle) {
    els.btnThemeToggle.setAttribute('aria-checked', String(isDark));
    els.btnThemeToggle.setAttribute('aria-label', isDark ? 'Mode terang' : 'Mode gelap');
    els.btnThemeToggle.classList.toggle('is-asleep', isDark);
  }
  if (els.btnSidebarTheme) {
    els.btnSidebarTheme.setAttribute('aria-checked', String(isDark));
  }
  if (els.sidebarBlobVisual) {
    els.sidebarBlobVisual.classList.toggle('is-asleep', isDark);
  }
  if (els.sidebarThemeLabel) {
    els.sidebarThemeLabel.textContent = isDark ? 'Mode Gelap' : 'Mode Terang';
  }
  if (els.sidebarThemeSub) {
    els.sidebarThemeSub.textContent = isDark ? 'Blob tidur lelap' : 'Blob bangun cerah';
  }
}

let blobAnimTimer = null;

function toggleTheme(e) {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  const isDark = root.getAttribute('data-theme') === 'dark';
  if (isDark) {
    root.removeAttribute('data-theme');
    try { localStorage.setItem(STORAGE_KEYS.theme, 'light'); } catch {}
  } else {
    root.setAttribute('data-theme', 'dark');
    try { localStorage.setItem(STORAGE_KEYS.theme, 'dark'); } catch {}
  }

  const switches = [els.btnThemeToggle, els.sidebarBlobVisual].filter(Boolean);
  switches.forEach((sw) => {
    sw.classList.remove('is-rolling');
    void sw.offsetWidth;
    sw.classList.add('is-rolling');
  });
  clearTimeout(blobAnimTimer);
  blobAnimTimer = setTimeout(() => {
    switches.forEach((sw) => sw.classList.remove('is-rolling'));
  }, 700);

  const clickedEl = e?.currentTarget || els.btnThemeToggle;
  if (clickedEl) {
    spawnSkySparkles(clickedEl, 5, 'sky');
  }

  syncThemeUI();
  void root.offsetHeight;
  requestAnimationFrame(() => root.classList.remove('theme-switching'));
}

function parseAddressInput(rawInput, selectedDomain) {
  const raw = String(rawInput || '').trim().toLowerCase();
  if (!raw) {
    return { valid: false, error: 'Masukkan username atau alamat email terlebih dahulu.' };
  }

  let localPart = raw;
  let domain = selectedDomain || state.defaultDomain;

  if (raw.includes('@')) {
    const parts = raw.split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { valid: false, error: 'Format alamat email tidak valid.' };
    }
    localPart = parts[0].trim();
    domain = parts[1].trim();
  }

  if (!LOCAL_PART_REGEX.test(localPart)) {
    return { valid: false, error: 'Username hanya boleh huruf kecil, angka, titik, strip, plus, atau garis bawah.' };
  }
  if (localPart.includes('..') || localPart.endsWith('.')) {
    return { valid: false, error: 'Username tidak boleh mengandung dua titik berurutan atau diakhiri titik.' };
  }
  if (state.domains.length > 0 && !state.domains.some((d) => d.domain === domain)) {
    return { valid: false, error: `Domain @${domain} belum aktif di AMC Mail.` };
  }
  return { valid: true, localPart, domain };
}

function resolveToolFromLocation() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/2fa') return '2fa';
  if (path === '/langganan' || path === '/order' || path === '/pricing') return 'pricing';
  return 'inbox';
}

function syncPublicNavBlob({ animate = false } = {}) {
  const nav = els.publicToolNav;
  const blob = els.publicNavBlob;
  if (!nav || !blob) return;

  const activeLink = nav.querySelector('.public-tool-link.is-active');
  if (!activeLink || nav.offsetParent === null) {
    nav.classList.remove('has-blob-ready');
    return;
  }

  const x = activeLink.offsetLeft;
  const y = activeLink.offsetTop;
  const w = activeLink.offsetWidth;
  const h = activeLink.offsetHeight;
  if (!w || !h) return;

  if (!animate) {
    blob.classList.add('is-instant');
  }
  blob.style.width = `${w}px`;
  blob.style.height = `${h}px`;
  blob.style.translate = `${x}px ${y}px`;
  nav.classList.add('has-blob-ready');

  if (!animate) {
    requestAnimationFrame(() => blob.classList.remove('is-instant'));
  } else if (!prefersReducedMotion()) {
    blob.classList.remove('is-gliding');
    void blob.offsetWidth;
    blob.classList.add('is-gliding');
    clearTimeout(navBlobGlideTimer);
    navBlobGlideTimer = setTimeout(() => blob.classList.remove('is-gliding'), 560);
    triggerClassAnim(activeLink, 'is-tab-pop', 480);
  }
}

function syncPublicToolPanels({ animateNav = false } = {}) {
  const tool = state.publicTool || 'inbox';
  if (els.toolPanelInbox) els.toolPanelInbox.classList.toggle('hidden', tool !== 'inbox');
  if (els.toolPanel2fa) els.toolPanel2fa.classList.toggle('hidden', tool !== '2fa');
  if (els.toolPanelPricing) els.toolPanelPricing.classList.toggle('hidden', tool !== 'pricing');

  document.querySelectorAll('.public-tool-link[data-public-nav]').forEach((link) => {
    const active = link.dataset.publicNav === tool;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  requestAnimationFrame(() => syncPublicNavBlob({ animate: animateNav }));
}

function setPublicTool(tool, { pushHistory = true } = {}) {
  const nextTool = ['inbox', '2fa', 'pricing'].includes(tool) ? tool : 'inbox';
  const changed = state.publicTool !== nextTool;
  closeActiveDropdown();
  state.publicTool = nextTool;

  if (state.adminAuthenticated) {
    if (nextTool === '2fa') state.adminView = 'tool-2fa';
    else if (nextTool === 'pricing') state.adminView = 'tool-pricing';
    else state.adminView = 'reader';
  }

  if (pushHistory && window.history?.pushState) {
    const url = new URL(window.location.href);
    if (nextTool === '2fa') {
      url.pathname = '/2fa';
      url.searchParams.delete('email');
    } else if (nextTool === 'pricing') {
      url.pathname = '/langganan';
      url.searchParams.delete('email');
      url.searchParams.delete('share');
    } else {
      url.pathname = '/';
      url.searchParams.delete('share');
      const addr = getActiveAddress();
      if (addr) url.searchParams.set('email', addr);
    }
    window.history.pushState({}, '', url.toString());
  }

  syncModeShell({ animateNav: changed });
  if (nextTool === '2fa') {
    refreshTwoFaCodes();
  } else if (nextTool === 'pricing') {
    loadPublicPlans({ silent: true });
    if (state.userAuthenticated) loadUserOrders({ silent: true });
    renderPricingPage();
  }
}

function syncModeShell({ animateNav = false } = {}) {
  const isAdmin = state.adminAuthenticated;
  document.body.classList.toggle('is-admin-mode', isAdmin);

  els.sidebarBrandSub.textContent = isAdmin ? 'Workspace Admin' : 'Al Muthi Creative';
  els.mobileBrandSub.textContent = isAdmin ? 'Workspace Admin' : 'Al Muthi Creative';

  els.sidebarPublicBlock.classList.toggle('hidden', isAdmin);
  els.sidebarAdminBlock.classList.toggle('hidden', !isAdmin);
  els.btnSidebarLogout.classList.toggle('hidden', !isAdmin);

  els.btnOpenAdmin.classList.toggle('hidden', isAdmin);
  els.btnMobileLogout.classList.toggle('hidden', !isAdmin);

  if (els.mobNavAdminBar) els.mobNavAdminBar.classList.toggle('hidden', !isAdmin);

  els.adminDefaultPinWarning.classList.toggle('hidden', !(isAdmin && state.adminDefaultPin));
  els.btnClearInbox.classList.toggle('hidden', !isAdmin);
  els.adminReaderBanner.classList.toggle('hidden', !isAdmin);

  if (els.readonlyNotice) {
    els.readonlyNotice.classList.toggle('is-admin', isAdmin);
    els.readonlyNotice.textContent = isAdmin
      ? 'Mode Admin aktif: Anda dapat membuka semua alamat dan mengelola pesan.'
      : 'Masukkan alamat email terdaftar untuk membaca pesan & kode OTP, atau masuk akun untuk membuat alamat email sendiri.';
  }

  if (isAdmin) {
    if (state.adminView === 'reader') state.publicTool = 'inbox';
    else if (state.adminView === 'tool-2fa') state.publicTool = '2fa';
    else if (state.adminView === 'tool-pricing') state.publicTool = 'pricing';

    const showUtilityShell = ['reader', 'tool-2fa', 'tool-pricing'].includes(state.adminView);
    els.adminWorkspaceShell.classList.toggle('hidden', showUtilityShell);
    els.publicViewerShell.classList.toggle('hidden', !showUtilityShell);

    if (!showUtilityShell) {
      const meta = ADMIN_VIEW_META[state.adminView] || ADMIN_VIEW_META.mailboxes;
      els.adminViewTitle.textContent = meta.title;
      els.adminViewSubtitle.textContent = meta.subtitle;

      els.adminViewMailboxes.classList.toggle('hidden', state.adminView !== 'mailboxes');
      els.adminViewCompose.classList.toggle('hidden', state.adminView !== 'compose');
      els.adminViewCatchall.classList.toggle('hidden', state.adminView !== 'catchall');
      els.adminViewDomains.classList.toggle('hidden', state.adminView !== 'domains');
      if (els.adminViewSubscriptions) {
        els.adminViewSubscriptions.classList.toggle('hidden', state.adminView !== 'subscriptions');
      }
      els.adminViewSettings.classList.toggle('hidden', state.adminView !== 'settings');
    }

    document.querySelectorAll('[data-admin-view]').forEach((el) => {
      if (el.classList.contains('sidebar-link') || el.classList.contains('mobile-nav-item')) {
        el.classList.toggle('is-active', el.dataset.adminView === state.adminView);
      }
    });
  } else {
    els.adminWorkspaceShell.classList.add('hidden');
    els.publicViewerShell.classList.remove('hidden');
  }

  syncPublicToolPanels({ animateNav });
  updateAddressActionButtons();
  if (state.selectedDetail) {
    renderPublicReader();
  }
}

function switchAdminView(view, { focusQuickInput = false } = {}) {
  if (!state.adminAuthenticated) return;
  closeActiveDropdown();
  state.adminView = view;
  syncModeShell();
  window.scrollTo({ top: 0, behavior: 'auto' });

  if (view === 'mailboxes') {
    loadAdminMailboxes();
    if (focusQuickInput) setTimeout(() => els.inputQuickUsername.focus(), 40);
  } else if (view === 'compose') {
    loadAdminSentEmails();
    renderComposeFromMailboxes();
    syncOutboundUiBadges();
  } else if (view === 'catchall') {
    loadAdminStatsAndMessages();
  } else if (view === 'domains') {
    loadAdminDomains();
  } else if (view === 'subscriptions') {
    loadAdminSubscriptions();
  } else if (view === 'settings') {
    loadAdminStatsAndMessages();
  } else if (view === 'tool-2fa') {
    refreshTwoFaCodes();
  } else if (view === 'tool-pricing') {
    loadPublicPlans({ silent: true });
    renderPricingPage();
  }
}

function updateAddressActionButtons() {
  const addr = getActiveAddress();
  const hasUsable = Boolean(addr) && (state.activeMailboxValid || state.adminAuthenticated);
  els.btnCopyEmail.disabled = !hasUsable;
  els.btnSidebarCopy.disabled = !hasUsable;
  els.btnRefreshInbox.disabled = !addr;

  if (addr) {
    els.sidebarActiveAddr.textContent = addr;
    els.inboxActiveLabel.textContent = addr;
  } else {
    els.sidebarActiveAddr.textContent = 'Belum dipilih';
    els.inboxActiveLabel.textContent = 'Belum dipilih';
  }
}

function setActiveAddress(localPart, domain, { pushUrl = true } = {}) {
  const cleanUser = String(localPart || '').trim().toLowerCase();
  const cleanDomain = String(domain || state.defaultDomain).trim().toLowerCase();

  state.activeLocalPart = cleanUser;
  state.activeDomain = cleanDomain;
  state.activeMailboxValid = false;
  state.activeMailboxLabel = '';
  state.selectedId = null;
  state.selectedDetail = null;
  state.knownMessageIds = new Set();
  state.hasLoadedInitialInbox = false;
  state.inboxError = null;
  state.inboxErrorCode = null;
  state.messages = [];
  state.counts = { all: 0, inbox: 0, otp: 0, unread: 0 };

  els.inputUsername.value = cleanUser;
  if (els.selectDomain.querySelector(`option[value="${CSS.escape(cleanDomain)}"]`)) {
    els.selectDomain.value = cleanDomain;
    syncCustomDropdown(els.selectDomain);
  }
  els.builderError.classList.add('hidden');
  els.mailWorkspace.classList.remove('is-reading');

  const full = getActiveAddress();
  if (full) {
    try { localStorage.setItem(STORAGE_KEYS.activeAddress, full); } catch {}
    if (pushUrl && window.history?.replaceState && state.publicTool === 'inbox') {
      const url = new URL(window.location.href);
      url.pathname = '/';
      url.searchParams.set('email', full);
      window.history.replaceState({}, '', url.toString());
    }
  }

  updateAddressActionButtons();
  renderDomainPills();
  renderUserMyMailboxes();
  renderReaderEmpty();
  renderFilterCounts();
  if (full) {
    fetchInbox({ silent: false });
  } else {
    renderInboxList();
  }
}

function renderDomainControls() {
  const list = state.domains;
  els.selectDomain.innerHTML = '';
  for (const d of list) {
    const opt = document.createElement('option');
    opt.value = d.domain;
    opt.textContent = d.isOwnedCustom ? `${d.domain} (Custom)` : d.domain;
    els.selectDomain.appendChild(opt);
  }
  if (state.activeDomain && list.some((d) => d.domain === state.activeDomain)) {
    els.selectDomain.value = state.activeDomain;
  } else if (state.defaultDomain && list.some((d) => d.domain === state.defaultDomain)) {
    els.selectDomain.value = state.defaultDomain;
  }
  syncCustomDropdown(els.selectDomain);

  if (els.retentionInfo) {
    els.retentionInfo.textContent = `Retensi otomatis: ${formatRetentionLabel(state.retentionHours)}`;
  }
  renderDomainPills();
  renderUserCreateDomainSelect();
}

function renderDomainPills() {
  if (!els.domainPills) return;
  const selectedDom = state.activeDomain || els.selectDomain.value || state.defaultDomain;
  els.domainPills.innerHTML = state.domains
    .map((d) => {
      const current = d.domain === selectedDom;
      return `
        <button type="button" class="domain-card-btn ${current ? 'is-current' : ''}" data-pick-domain="${escapeHtml(d.domain)}">
          <span class="domain-card-name">@${escapeHtml(d.domain)}</span>
          <span class="domain-card-tag">${current ? 'Dipilih' : 'Pilih'}</span>
        </button>
      `;
    })
    .join('');
}

function renderFilterCounts() {
  if (els.countAll) els.countAll.textContent = String(state.counts.all || 0);
}

function getMessageAvatarMarkup(msg, senderLabel) {
  if (msg.otpCode) {
    return `<span class="msg-avatar is-otp" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg></span>`;
  }
  const clean = String(senderLabel || 'M').replace(/^[^a-zA-Z0-9]+/, '');
  const initial = (clean[0] || 'M').toUpperCase();
  return `<span class="msg-avatar" aria-hidden="true">${escapeHtml(initial)}</span>`;
}

function isDesktopSplitViewport() {
  return window.innerWidth > 820;
}

function renderMessageCard(msg, { selected, showRecipient = false, openAttr = 'data-open-id', variant = 'compact' }) {
  const badges = [];

  if (msg.otpCode) {
    badges.push(
      `<button type="button" class="badge badge-otp mono btn-copy-anim" data-quick-otp="${escapeHtml(msg.otpCode)}" title="Klik untuk menyalin kode OTP"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="width:12px;height:12px;"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Salin OTP ${escapeHtml(msg.otpCode)}</span></button>`
    );
  }

  if (msg.folderTag === 'Junk') {
    badges.push('<span class="badge badge-neutral">Junk / Spam</span>');
  }

  if (msg.hasAttachments) {
    badges.push('<span class="badge badge-neutral">Lampiran</span>');
  }

  const senderLabel = msg.fromName || msg.fromAddress || msg.sender || '(Tanpa Pengirim)';

  if (variant === 'simple') {
    return `
      <article class="message-item is-simple-row ${selected ? 'is-selected' : ''} ${msg.isRead ? '' : 'is-unread'}" data-msg-id="${escapeHtml(msg.id)}">
        <button type="button" class="message-open-btn is-simple-open" ${openAttr}="${escapeHtml(msg.id)}" aria-current="${selected ? 'true' : 'false'}">
          ${getMessageAvatarMarkup(msg, senderLabel)}
          <span class="msg-simple-body">
            <span class="msg-row-top">
              <span class="msg-sender">
                ${msg.isRead ? '' : '<span class="unread-label">Baru</span>'}
                <span class="msg-sender-name">${escapeHtml(senderLabel)}</span>
              </span>
              <span class="msg-time">${escapeHtml(formatRelativeTime(msg.receivedAt))}</span>
            </span>
            <span class="msg-subject">${escapeHtml(msg.subject || '(Tanpa Subjek)')}</span>
            <span class="msg-snippet">${escapeHtml(msg.snippet || '')}</span>
          </span>
          <span class="msg-row-arrow" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </span>
        </button>
        ${badges.length ? `<div class="msg-badges-bar is-simple-badges">${badges.join('')}</div>` : ''}
      </article>
    `;
  }

  return `
    <article class="message-item ${selected ? 'is-selected' : ''} ${msg.isRead ? '' : 'is-unread'}" data-msg-id="${escapeHtml(msg.id)}">
      <button type="button" class="message-open-btn" ${openAttr}="${escapeHtml(msg.id)}" aria-current="${selected ? 'true' : 'false'}">
        ${showRecipient ? `<span class="catchall-rcpt-tag">Ke: ${escapeHtml(msg.recipient)}</span>` : ''}
        <div class="msg-row-top">
          <div class="msg-sender">
            ${msg.isRead ? '' : '<span class="unread-label">Baru</span>'}
            <span class="msg-sender-name">${escapeHtml(senderLabel)}</span>
          </div>
          <span class="msg-time">${escapeHtml(formatRelativeTime(msg.receivedAt))}</span>
        </div>
        <div class="msg-subject">${escapeHtml(msg.subject || '(Tanpa Subjek)')}</div>
        <div class="msg-snippet">${escapeHtml(msg.snippet || '')}</div>
      </button>
      ${badges.length ? `<div class="msg-badges-bar">${badges.join('')}</div>` : ''}
    </article>
  `;
}

function renderInboxList() {
  renderFilterCounts();
  const addr = getActiveAddress();

  if (!addr) {
    els.inboxList.innerHTML = `
      <div class="state-panel">
        <h3>Masukkan Alamat Email</h3>
        <p>Ketik alamat email yang diberikan Admin di kotak atas lalu klik <strong>Buka Inbox</strong> untuk melihat pesan masuk.</p>
      </div>
    `;
    return;
  }

  if (state.inboxLoading && state.messages.length === 0) {
    els.inboxList.innerHTML = `
      <div class="state-panel">
        <h3>Memuat Kotak Masuk</h3>
        <p>Mengambil pesan untuk <strong>${escapeHtml(addr)}</strong>...</p>
      </div>
    `;
    return;
  }

  if (state.inboxError) {
    const isNotRegistered = state.inboxErrorCode === 'MAILBOX_NOT_FOUND';
    const isDisabled = state.inboxErrorCode === 'MAILBOX_DISABLED';
    const title = isNotRegistered
      ? 'Alamat Email Belum Terdaftar'
      : isDisabled
        ? 'Alamat Email Dinonaktifkan'
        : 'Gagal Memuat Kotak Masuk';

    els.inboxList.innerHTML = `
      <div class="state-panel">
        <h3 class="state-error-title">${title}</h3>
        <div class="state-addr-box">${escapeHtml(addr)}</div>
        <p>${escapeHtml(state.inboxError)}</p>
        ${!isNotRegistered && !isDisabled ? '<button type="button" class="btn btn-soft btn-sm btn-refresh-anim" id="btn-retry-inbox"><svg class="icon-refresh" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg><span>Coba Lagi</span></button>' : ''}
      </div>
    `;
    const retryBtn = $('btn-retry-inbox');
    if (retryBtn) retryBtn.addEventListener('click', () => runRefreshWithAnim(retryBtn, () => fetchInbox({ silent: false })));
    return;
  }

  if (state.messages.length === 0) {
    const emptyMsg = state.searchQuery
      ? `Tidak ada pesan yang cocok dengan kata kunci "${escapeHtml(state.searchQuery)}".`
      : 'Belum ada pesan masuk di alamat ini. Halaman akan memperbarui secara otomatis saat email tiba.';

    els.inboxList.innerHTML = `
      <div class="state-panel">
        <h3>Kotak Masuk Masih Kosong</h3>
        <div class="state-addr-box">${escapeHtml(addr)}</div>
        <p>${emptyMsg}</p>
      </div>
    `;
    return;
  }

  els.inboxList.innerHTML = state.messages
    .map((msg) =>
      renderMessageCard(msg, {
        selected: msg.id === state.selectedId,
        showRecipient: false,
        openAttr: 'data-open-id',
        variant: 'simple',
      })
    )
    .join('');
}

async function fetchInbox({ silent = false } = {}) {
  const addr = getActiveAddress();
  if (!addr) {
    renderInboxList();
    return;
  }

  if (!silent) {
    state.inboxLoading = true;
    state.inboxError = null;
    state.inboxErrorCode = null;
    renderInboxList();
  }

  let autoOpenId = null;

  try {
    const params = new URLSearchParams({
      address: addr,
      filter: 'all',
      limit: '60',
    });
    if (state.searchQuery.trim()) params.set('q', state.searchQuery.trim());

    const res = await apiFetch(`/api/inbox?${params.toString()}`, { withOptionalAdmin: true });
    if (getActiveAddress() !== addr) return;

    state.activeMailboxValid = true;
    state.activeMailboxLabel = res.mailbox?.label || '';
    state.inboxError = null;
    state.inboxErrorCode = null;
    els.builderError.classList.add('hidden');
    updateAddressActionButtons();

    const prevIds = state.knownMessageIds;
    const incoming = res.messages || [];

    if (state.hasLoadedInitialInbox) {
      const newlyArrived = incoming.filter((m) => !prevIds.has(m.id));
      if (newlyArrived.length > 0) {
        const firstNew = newlyArrived[0];
        if (firstNew.otpCode) {
          showToast(`Kode OTP baru masuk: ${firstNew.otpCode}`, 'success');
        } else {
          showToast(`${newlyArrived.length} pesan baru masuk di ${addr}`);
        }
      }
    }

    for (const m of incoming) state.knownMessageIds.add(m.id);
    state.hasLoadedInitialInbox = true;
    state.messages = incoming;
    state.counts = res.counts || { all: 0, inbox: 0, otp: 0, unread: 0 };

    if (state.selectedId && !incoming.some((m) => m.id === state.selectedId) && !state.searchQuery) {
      state.selectedId = null;
      state.selectedDetail = null;
      renderReaderEmpty();
    }

    if (!state.selectedId && incoming.length > 0 && isDesktopSplitViewport()) {
      autoOpenId = incoming[0].id;
    }
  } catch (err) {
    if (getActiveAddress() !== addr) return;
    state.inboxError = err.message;
    state.inboxErrorCode = err.code || null;
    if (err.code === 'MAILBOX_NOT_FOUND' || err.code === 'MAILBOX_DISABLED') {
      state.activeMailboxValid = false;
      state.messages = [];
      state.counts = { all: 0, inbox: 0, otp: 0, unread: 0 };
      state.selectedId = null;
      state.selectedDetail = null;
      renderReaderEmpty();
      els.builderError.textContent = err.message;
      els.builderError.classList.remove('hidden');
      updateAddressActionButtons();
    }
  } finally {
    state.inboxLoading = false;
    renderInboxList();
  }

  if (autoOpenId) {
    openMessage(autoOpenId);
  }
}

function renderReaderEmpty() {
  els.readerEmpty.classList.remove('hidden');
  els.readerContent.classList.add('hidden');
  els.readerContent.innerHTML = '';
}

function normalizeImageUrl(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!val) return '';
  if (/^\/\//.test(val)) return `https:${val}`;
  return val;
}

function normalizeSrcset(rawSrcset) {
  return String(rawSrcset || '')
    .split(',')
    .map((entry) => {
      const trimmed = entry.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('//')) return `https:${trimmed}`;
      return trimmed;
    })
    .filter(Boolean)
    .join(', ');
}

function sanitizeEmailCss(cssText) {
  return String(cssText || '')
    .replace(/<\/style/gi, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/url\s*\(\s*(['"]?)\s*javascript:[^)]*\)/gi, 'none')
    .replace(/url\s*\(\s*(['"]?)\s*\/\//gi, 'url($1https://');
}

function sanitizeEmailHtml(html, { allowExternalImages = true } = {}) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html || '', 'text/html');

  doc.querySelectorAll('script, iframe, object, embed, form, meta[http-equiv="refresh"], base, link[rel="import"]').forEach((el) => el.remove());

  const safeHeadStyles = [];
  if (doc.head) {
    doc.head.querySelectorAll('style').forEach((styleEl) => {
      const cleaned = sanitizeEmailCss(styleEl.textContent || '');
      if (cleaned.trim()) safeHeadStyles.push(cleaned);
    });
  }

  let blockedImageCount = 0;
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'src' || name === 'action' || name === 'background') && /^\s*(javascript|vbscript|data:text\/html)/i.test(val)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'style' && val) {
        const cleanedStyle = sanitizeEmailCss(val);
        if (cleanedStyle !== val) el.setAttribute('style', cleanedStyle);
      }
      if (name === 'background' && /^\/\//.test(val)) {
        el.setAttribute('background', `https:${val}`);
      }
    }

    if (el.tagName === 'STYLE') {
      el.textContent = sanitizeEmailCss(el.textContent || '');
    }

    if (el.tagName === 'A' && el.hasAttribute('href')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }

    if (el.tagName === 'SOURCE' && el.hasAttribute('srcset')) {
      el.setAttribute('srcset', normalizeSrcset(el.getAttribute('srcset')));
    }

    if (el.tagName === 'IMG') {
      let src = normalizeImageUrl(el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('data-original') || '');
      if (src) {
        el.setAttribute('src', src);
      }
      if (el.hasAttribute('srcset')) {
        el.setAttribute('srcset', normalizeSrcset(el.getAttribute('srcset')));
      }
      el.setAttribute('referrerpolicy', 'no-referrer');
      el.setAttribute('loading', 'eager');

      if (/^https?:\/\//i.test(src) && !allowExternalImages) {
        blockedImageCount++;
        el.removeAttribute('src');
        el.removeAttribute('srcset');
        el.setAttribute('alt', `[Gambar eksternal disembunyikan: ${el.getAttribute('alt') || 'gambar'}]`);
        el.style.border = '1px dashed #94a3b8';
        el.style.padding = '8px 10px';
        el.style.display = 'inline-block';
        el.style.fontSize = '12px';
        el.style.color = '#475569';
      }
    }
  });

  const cleanBody = doc.body ? doc.body.innerHTML : '';
  const emailStylesMarkup = safeHeadStyles.length ? `<style>${safeHeadStyles.join('\n')}</style>` : '';
  const srcdoc = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="referrer" content="no-referrer">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  body {
    margin: 0;
    padding: 16px;
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    font-size: 14px;
    line-height: 1.6;
    color: #0f172a;
    background: #ffffff;
    word-wrap: break-word;
  }
  code, pre {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  img { max-width: 100%; height: auto; }
  a { color: #075985; }
  pre { overflow-x: auto; background: #f0f9ff; border: 1px solid #bae6fd; padding: 10px; border-radius: 12px; }
  table { max-width: 100%; }
</style>
${emailStylesMarkup}
</head>
<body>${cleanBody}</body>
</html>`;

  return { srcdoc, blockedImageCount };
}

function buildMessageDetailMarkup(detail, { activeTab, allowExternalImages, mode = 'public' }) {
  const auth = detail.authResults || {};
  const canDelete = mode === 'admin' || state.adminAuthenticated;
  const addrParam = mode === 'public' ? `?address=${encodeURIComponent(detail.recipient)}` : '';
  const isUnregisteredCatchall = mode === 'admin' && !state.adminMailboxAddressSet.has(detail.recipient);
  const hasRawSource = Boolean(detail.rawSource);

  const authBadges = [];
  for (const key of ['spf', 'dkim', 'dmarc']) {
    if (auth[key]) {
      const val = String(auth[key]).toLowerCase();
      const cls = val === 'pass' ? 'badge-otp' : val === 'fail' || val === 'softfail' ? 'badge-hard' : 'badge-neutral';
      authBadges.push(`<span class="badge ${cls} mono">${key.toUpperCase()}: ${escapeHtml(val)}</span>`);
    }
  }

  let otpMarkup = '';
  if (detail.otpCode) {
    otpMarkup = `
      <div class="otp-banner">
        <div>
          <div class="otp-label">Kode OTP / Verifikasi Terdeteksi</div>
          <div class="otp-value">${escapeHtml(detail.otpCode)}</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm btn-copy-anim" data-copy-otp="${escapeHtml(detail.otpCode)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
          <span>Salin Kode OTP</span>
        </button>
      </div>
    `;
  }

  const tabIcons = {
    html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line></svg>',
    text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="17" y1="10" x2="3" y2="10"></line><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="14" x2="3" y2="14"></line><line x1="17" y1="18" x2="3" y2="18"></line></svg>',
    headers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
    raw: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>',
  };

  const availableTabs = [];
  if (detail.htmlBody) availableTabs.push({ id: 'html', label: 'Tampilan HTML', icon: tabIcons.html });
  availableTabs.push({ id: 'text', label: 'Teks Polos', icon: tabIcons.text });
  availableTabs.push({ id: 'headers', label: 'Header', count: (detail.headers || []).length, icon: tabIcons.headers });
  if (hasRawSource) {
    availableTabs.push({ id: 'raw', label: 'Raw EML', icon: tabIcons.raw });
  }

  const chosenTab = availableTabs.some((t) => t.id === activeTab) ? activeTab : availableTabs[0].id;
  let bodyMarkup = '';

  if (chosenTab === 'html') {
    const { srcdoc, blockedImageCount } = sanitizeEmailHtml(detail.htmlBody, { allowExternalImages });
    const showPrivacyBar = blockedImageCount > 0;
    bodyMarkup = `
      ${
        showPrivacyBar
          ? `<div class="privacy-bar">
               <span>${blockedImageCount} gambar eksternal sedang disembunyikan.</span>
               <button type="button" class="btn btn-sm" data-toggle-images="${mode}">Tampilkan Gambar</button>
             </div>`
          : ''
      }
      <iframe
        class="html-frame"
        width="800"
        height="460"
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerpolicy="no-referrer"
        title="Isi HTML email"
        srcdoc="${escapeHtml(srcdoc)}"
      ></iframe>
    `;
  } else if (chosenTab === 'text') {
    bodyMarkup = `<pre class="plain-pre">${escapeHtml(detail.textBody || '(Tidak ada isi teks polos)')}</pre>`;
  } else if (chosenTab === 'headers') {
    const rows = (detail.headers || [])
      .map((h) => `<tr><th>${escapeHtml(h.key || h.name || '')}</th><td>${escapeHtml(h.value)}</td></tr>`)
      .join('');
    bodyMarkup = `
      <div class="data-table-wrap">
        <table class="headers-table">
          <tbody>${rows || '<tr><td colspan="2">Tidak ada header tercatat.</td></tr>'}</tbody>
        </table>
      </div>
    `;
  } else if (chosenTab === 'raw') {
    bodyMarkup = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
        <button type="button" class="btn btn-soft btn-sm btn-copy-anim" data-copy-raw="${mode}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
          <span>Salin Raw EML</span>
        </button>
      </div>
      <pre class="plain-pre">${escapeHtml(detail.rawSource || '')}</pre>
    `;
  }

  let attachmentsMarkup = '';
  if (detail.attachments && detail.attachments.length > 0) {
    const items = detail.attachments
      .map((att) => {
        const href = `/api/attachments/${encodeURIComponent(att.id)}${addrParam}`;
        return `
          <a class="attachment-pill" href="${href}" download="${escapeHtml(att.filename)}">
            <span>${escapeHtml(att.filename)}</span>
            <span class="attachment-size">${escapeHtml(formatBytes(att.sizeBytes))}</span>
          </a>
        `;
      })
      .join('');
    attachmentsMarkup = `
      <div class="attachments-strip">
        <div class="attachments-title">Lampiran (${detail.attachments.length})</div>
        <div class="attachments-list">${items}</div>
      </div>
    `;
  }

  const backLabel = mode === 'public' ? 'Kembali ke Kotak Masuk' : 'Kembali ke Daftar';

  return `
    <div class="reader-header">
      <button type="button" class="btn btn-soft btn-sm mobile-back-btn" data-mobile-back="${mode}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true" style="width:15px;height:15px;"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
        <span>${backLabel}</span>
      </button>
      <div class="reader-top-bar">
        <h2 class="reader-subject">${escapeHtml(detail.subject || '(Tanpa Subjek)')}</h2>
        <div class="reader-actions">
          ${
            canDelete
              ? `<button type="button" class="btn btn-sm btn-primary" data-reply-email="${escapeHtml(detail.id)}" data-reply-mode="${mode}">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" aria-hidden="true" style="width:14px;height:14px;"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg>
                  <span>Balas</span>
                </button>`
              : ''
          }
          ${
            isUnregisteredCatchall
              ? `<button type="button" class="btn btn-sm btn-soft" data-admin-register-addr="${escapeHtml(detail.recipient)}">Daftarkan Email</button>`
              : ''
          }
          ${
            hasRawSource
              ? `<a class="btn btn-sm" href="/api/emails/${encodeURIComponent(detail.id)}/raw${addrParam}" download>Unduh .eml</a>`
              : ''
          }
          ${
            canDelete
              ? `<button type="button" class="btn btn-sm btn-danger-outline" data-delete-email="${escapeHtml(detail.id)}" data-delete-mode="${mode}">${TRASH_SVG}<span>Hapus</span></button>`
              : ''
          }
        </div>
      </div>

      <div class="reader-meta-grid">
        <div class="meta-item">
          <span class="meta-label">Dari</span>
          <span class="meta-value">${
            detail.fromName && (detail.fromAddress || detail.sender) && detail.fromName !== (detail.fromAddress || detail.sender)
              ? `<strong>${escapeHtml(detail.fromName)}</strong> <span class="mono" style="color:var(--text-secondary);overflow-wrap:anywhere;">${escapeHtml(detail.fromAddress || detail.sender)}</span>`
              : escapeHtml(detail.fromAddress || detail.fromName || detail.sender || '(Tanpa Pengirim)')
          }</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Kepada (Penerima)</span>
          <span class="meta-value mono">${escapeHtml(detail.recipient)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Diterima</span>
          <span class="meta-value">${escapeHtml(formatFullDateTime(detail.receivedAt))} (${escapeHtml(formatBytes(detail.sizeBytes))})</span>
        </div>
      </div>

      ${authBadges.length ? `<div class="auth-strip">${authBadges.join('')}</div>` : ''}
    </div>

    ${otpMarkup}

    <div class="reader-tabs">
      <div class="reader-tab-list" role="tablist">
        ${availableTabs
          .map(
            (t) =>
              `<button type="button" class="reader-tab ${t.id === chosenTab ? 'is-active' : ''}" data-reader-tab="${t.id}" data-tab-mode="${mode}" role="tab" aria-selected="${t.id === chosenTab ? 'true' : 'false'}">${t.icon}<span>${escapeHtml(t.label)}</span>${
                typeof t.count === 'number' ? `<span class="tab-count-chip">${t.count}</span>` : ''
              }</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="reader-body-area">${bodyMarkup}</div>
    ${attachmentsMarkup}
  `;
}

function renderPublicReader() {
  if (!state.selectedDetail) {
    renderReaderEmpty();
    return;
  }
  els.readerEmpty.classList.add('hidden');
  els.readerContent.classList.remove('hidden');
  els.readerContent.innerHTML = buildMessageDetailMarkup(state.selectedDetail, {
    activeTab: state.readerTab,
    allowExternalImages: state.allowExternalImages,
    mode: 'public',
  });
}

async function openMessage(emailId) {
  const addr = getActiveAddress();
  if (!addr || !emailId) return;

  state.selectedId = emailId;
  state.allowExternalImages = true;
  els.mailWorkspace.classList.add('is-reading');
  renderInboxList();

  els.readerEmpty.classList.add('hidden');
  els.readerContent.classList.remove('hidden');
  els.readerContent.innerHTML = '<div class="state-panel"><h3>Memuat Pesan...</h3></div>';

  try {
    const res = await apiFetch(
      `/api/emails/${encodeURIComponent(emailId)}?address=${encodeURIComponent(addr)}`,
      { withOptionalAdmin: true }
    );
    if (state.selectedId !== emailId) return;
    state.selectedDetail = res.email;
    state.readerTab = res.email.htmlBody ? 'html' : 'text';

    const listItem = state.messages.find((m) => m.id === emailId);
    if (listItem) listItem.isRead = true;

    renderInboxList();
    renderPublicReader();
  } catch (err) {
    els.readerContent.innerHTML = `
      <div class="state-panel">
        <h3 class="state-error-title">Gagal Membuka Pesan</h3>
        <p>${escapeHtml(err.message)}</p>
      </div>
    `;
  }
}

function startPollingLoop() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (document.hidden) return;

    if (state.adminAuthenticated && state.adminView === 'catchall') {
      loadAdminStatsAndMessages({ silent: true });
      return;
    }

    if (state.publicTool === 'inbox' && getActiveAddress() && state.activeMailboxValid) {
      fetchInbox({ silent: true });
    }
  }, POLL_INTERVAL_SEC * 1000);
}

function openAdminLoginModal() {
  if (state.adminAuthenticated) {
    switchAdminView('mailboxes');
    return;
  }
  state.lastFocusedBeforeModal = document.activeElement;
  els.adminModal.classList.remove('hidden');
  els.adminLoginError.classList.add('hidden');
  setTimeout(() => els.inputAdminPin.focus(), 40);
}

function closeAdminLoginModal() {
  els.adminModal.classList.add('hidden');
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

async function loadAdminAll() {
  await Promise.all([
    loadAdminDomains(),
    loadAdminMailboxes(),
    loadAdminStatsAndMessages(),
    loadAdminSentEmails({ silent: true }),
    loadAdminSubscriptions({ silent: true }),
  ]);
  const activeAddr = getActiveAddress();
  if (activeAddr && !els.inputAdminSimTo.value) {
    els.inputAdminSimTo.value = activeAddr;
  }
}

async function loadAdminStatsAndMessages({ silent = false } = {}) {
  try {
    const params = new URLSearchParams({
      domain: els.adminFilterDomain.value || 'all',
      type: 'all',
      limit: '80',
    });
    if (els.adminFilterSearch.value.trim()) {
      params.set('q', els.adminFilterSearch.value.trim());
    }

    const [statsRes, msgRes] = await Promise.all([
      apiFetch('/api/admin/stats', { admin: true }),
      apiFetch(`/api/admin/messages?${params.toString()}`, { admin: true }),
    ]);

    const st = statsRes.stats || {};
    els.kpiTotalMailboxes.textContent = String(st.totalMailboxes || 0);
    els.kpiActiveMailboxes.textContent = String(st.activeMailboxes || 0);
    els.kpiTotalEmails.textContent = String(st.totalEmails || 0);
    els.kpiEmails24h.textContent = String(st.emails24h || 0);
    if (els.kpiTotalSent) els.kpiTotalSent.textContent = String(st.sentOk ?? st.totalSent ?? 0);
    if (els.kpiSent24h) els.kpiSent24h.textContent = String(st.sent24h || 0);
    els.kpiActiveDomains.textContent = String(st.activeDomains || 0);
    els.kpiPendingDomains.textContent = String(st.pendingDomains || 0);

    els.adminSideMailboxes.textContent = String(st.totalMailboxes || 0);
    if (els.adminSideSent) els.adminSideSent.textContent = String(st.totalSent || 0);
    els.adminSideMessages.textContent = String(st.totalEmails || 0);
    els.adminSideDomains.textContent = String(st.activeDomains || 0);

    if (statsRes.settings) {
      els.selectRetentionHours.value = String(statsRes.settings.retentionHours || 168);
      syncCustomDropdown(els.selectRetentionHours);
      els.checkAutoRegister.checked = Boolean(statsRes.settings.autoRegisterDomains);
      els.inputBlockedUsers.value = statsRes.settings.blockedUsernamesRaw || '';
    }

    if (statsRes.outbound) {
      applyOutboundConfig(statsRes.outbound);
    }

    state.adminMessages = msgRes.messages || [];

    if (state.adminSelectedId && !state.adminMessages.some((m) => m.id === state.adminSelectedId)) {
      state.adminSelectedId = null;
      state.adminSelectedDetail = null;
      renderAdminCatchallReader();
    }

    renderAdminCatchallList();

    if (state.adminView === 'catchall' && !state.adminSelectedId && state.adminMessages.length > 0 && isDesktopSplitViewport()) {
      openAdminCatchallMessage(state.adminMessages[0].id);
    }
  } catch (err) {
    if (err.status === 401) {
      handleAdminSessionExpired();
    } else if (!silent) {
      showToast(`Gagal memuat pesan Admin: ${err.message}`, 'error');
    }
  }
}

function renderAdminCatchallList() {
  els.adminCatchallCountLabel.textContent = `${state.adminMessages.length} pesan`;
  if (state.adminMessages.length === 0) {
    els.adminCatchallList.innerHTML = `
      <div class="state-panel">
        <h3>Belum Ada Pesan</h3>
        <p>Belum ada pesan yang cocok dengan filter pencarian saat ini.</p>
      </div>
    `;
    return;
  }

  els.adminCatchallList.innerHTML = state.adminMessages
    .map((msg) =>
      renderMessageCard(msg, {
        selected: msg.id === state.adminSelectedId,
        showRecipient: true,
        openAttr: 'data-admin-open-id',
      })
    )
    .join('');
}

function renderAdminCatchallReader() {
  if (!state.adminSelectedDetail) {
    els.adminCatchallEmpty.classList.remove('hidden');
    els.adminCatchallReader.classList.add('hidden');
    els.adminCatchallReader.innerHTML = '';
    return;
  }
  els.adminCatchallEmpty.classList.add('hidden');
  els.adminCatchallReader.classList.remove('hidden');
  els.adminCatchallReader.innerHTML = buildMessageDetailMarkup(state.adminSelectedDetail, {
    activeTab: state.adminReaderTab,
    allowExternalImages: state.adminAllowImages,
    mode: 'admin',
  });
}

async function openAdminCatchallMessage(emailId) {
  if (!emailId) return;
  state.adminSelectedId = emailId;
  state.adminAllowImages = true;
  els.adminCatchallWorkspace.classList.add('is-reading');
  renderAdminCatchallList();

  els.adminCatchallEmpty.classList.add('hidden');
  els.adminCatchallReader.classList.remove('hidden');
  els.adminCatchallReader.innerHTML = '<div class="state-panel"><h3>Memuat Pesan...</h3></div>';

  try {
    const res = await apiFetch(`/api/emails/${encodeURIComponent(emailId)}`, { admin: true });
    if (state.adminSelectedId !== emailId) return;
    state.adminSelectedDetail = res.email;
    state.adminReaderTab = res.email.htmlBody ? 'html' : 'text';
    renderAdminCatchallReader();
  } catch (err) {
    els.adminCatchallReader.innerHTML = `
      <div class="state-panel">
        <h3 class="state-error-title">Gagal Membuka Pesan</h3>
        <p>${escapeHtml(err.message)}</p>
      </div>
    `;
  }
}

/* =========================================================
 * PUBLIC TOOL 2: 2FA TOTP AUTHENTICATOR (/2fa)
 * ========================================================= */
function cleanBase32Client(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[\s\-=]+/g, '');
}

function base32ToBytesClient(rawSecret) {
  const cleaned = cleanBase32Client(rawSecret);
  if (!cleaned) {
    throw new Error('Setup key 2FA masih kosong.');
  }
  if (cleaned.length < 8) {
    throw new Error('Setup key 2FA terlalu pendek. Masukkan minimal 8 karakter Base32.');
  }

  let bits = 0;
  let value = 0;
  const output = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Karakter "${cleaned[i]}" tidak valid untuk format Base32 (gunakan A-Z dan 2-7).`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(output);
}

function parseClientTotpInput(rawInput, fallbackLabel = '') {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Masukkan setup key Base32 atau tautan otpauth:// terlebih dahulu.' };
  }

  let secret = '';
  let label = String(fallbackLabel || '').trim();
  let digits = 6;
  let period = 30;
  let algorithm = 'SHA-1';

  if (/^otpauth:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      if (parsedUrl.protocol.toLowerCase() !== 'otpauth:') {
        return { valid: false, error: 'Skema tautan 2FA tidak dikenali.' };
      }
      const hostType = parsedUrl.hostname.toLowerCase();
      if (hostType && hostType !== 'totp') {
        return { valid: false, error: 'Hanya format TOTP (otpauth://totp/...) yang didukung.' };
      }
      secret = cleanBase32Client(parsedUrl.searchParams.get('secret') || '');
      const pathLabel = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, '')).trim();
      const issuer = (parsedUrl.searchParams.get('issuer') || '').trim();
      if (!label) {
        if (pathLabel) {
          label = issuer && !pathLabel.toLowerCase().startsWith(issuer.toLowerCase())
            ? `${issuer} (${pathLabel})`
            : pathLabel;
        } else if (issuer) {
          label = issuer;
        }
      }

      const rawDigits = Number(parsedUrl.searchParams.get('digits') || 6);
      if (rawDigits === 6 || rawDigits === 8) digits = rawDigits;

      const rawPeriod = Number(parsedUrl.searchParams.get('period') || 30);
      if (rawPeriod >= 10 && rawPeriod <= 120) period = Math.round(rawPeriod);

      const rawAlgo = String(parsedUrl.searchParams.get('algorithm') || 'SHA1').toUpperCase().replace('-', '');
      if (rawAlgo === 'SHA256') algorithm = 'SHA-256';
      else if (rawAlgo === 'SHA512') algorithm = 'SHA-512';
      else algorithm = 'SHA-1';
    } catch {
      return { valid: false, error: 'Format tautan otpauth:// tidak valid.' };
    }
  } else {
    secret = cleanBase32Client(trimmed);
  }

  try {
    base32ToBytesClient(secret);
  } catch (err) {
    return { valid: false, error: err.message };
  }

  return {
    valid: true,
    secret,
    label: label.slice(0, 120),
    digits,
    period,
    algorithm,
  };
}

async function computeClientTotpCode(secretBase32, { period = 30, digits = 6, algorithm = 'SHA-1' } = {}) {
  const keyBytes = base32ToBytesClient(secretBase32);
  const epochSeconds = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epochSeconds / period);

  const counterBytes = new Uint8Array(8);
  let temp = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = temp & 0xff;
    temp = Math.floor(temp / 256);
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: { name: algorithm } },
    false,
    ['sign']
  );

  const sig = await crypto.subtle.sign('HMAC', cryptoKey, counterBytes);
  const hmac = new Uint8Array(sig);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

function formatOtpDigits(code) {
  const clean = String(code || '').replace(/\s+/g, '');
  if (clean.length === 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  if (clean.length === 8) return `${clean.slice(0, 4)} ${clean.slice(4)}`;
  return clean || '--- ---';
}

function maskSecretHint(secret) {
  const clean = cleanBase32Client(secret);
  if (clean.length <= 6) return 'Base32 tersimpan';
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

function loadTwoFaLocalState() {
  try {
    const rawSaved = JSON.parse(localStorage.getItem(STORAGE_KEYS.saved2fa) || '[]');
    if (Array.isArray(rawSaved)) {
      state.twoFaSaved = rawSaved.filter((item) => item && item.secret);
    }
  } catch {
    state.twoFaSaved = [];
  }

  try {
    const rawShares = JSON.parse(localStorage.getItem(STORAGE_KEYS.twoFaShares) || '[]');
    const now = Date.now();
    if (Array.isArray(rawShares)) {
      state.twoFaShares = rawShares.filter((s) => s && s.id && (!s.expiresAt || s.expiresAt > now));
      localStorage.setItem(STORAGE_KEYS.twoFaShares, JSON.stringify(state.twoFaShares));
    }
  } catch {
    state.twoFaShares = [];
  }
}

function persistSavedTwoFa() {
  try {
    localStorage.setItem(STORAGE_KEYS.saved2fa, JSON.stringify(state.twoFaSaved));
  } catch {}
}

function persistTwoFaShares() {
  try {
    localStorage.setItem(STORAGE_KEYS.twoFaShares, JSON.stringify(state.twoFaShares));
  } catch {}
}

async function activateTwoFaEntry(entry, { hideShareUrl = true } = {}) {
  state.twoFaActive = {
    label: entry.label || 'Akun 2FA Aktif',
    secret: entry.secret,
    digits: entry.digits || 6,
    period: entry.period || 30,
    algorithm: entry.algorithm || 'SHA-1',
  };
  els.twofaError.classList.add('hidden');
  if (hideShareUrl) {
    els.twofaShareOutput.classList.add('hidden');
  }

  const code = await computeClientTotpCode(state.twoFaActive.secret, state.twoFaActive);
  const changed = state.twoFaCurrentCode !== code;
  state.twoFaCurrentCode = code;
  els.twofaCurrentCode.textContent = formatOtpDigits(code);
  if (changed) pulseCodeElement(els.twofaCurrentCode);
  els.twofaActiveTitle.textContent = state.twoFaActive.label;
  els.twofaStatusPill.textContent = 'Kode Aktif';
  els.btnCopy2faCode.disabled = false;
  els.btn2faCreateShare.disabled = false;
  renderSavedTwoFaList();
}

function clearTwoFaActive() {
  state.twoFaActive = null;
  state.twoFaCurrentCode = '';
  els.input2faLabel.value = '';
  els.input2faSecret.value = '';
  els.twofaError.classList.add('hidden');
  els.twofaShareOutput.classList.add('hidden');
  els.twofaCurrentCode.textContent = '--- ---';
  els.twofaActiveTitle.textContent = 'Tempel setup key untuk menampilkan kode';
  els.twofaStatusPill.textContent = 'Siap digunakan';
  els.btnCopy2faCode.disabled = true;
  els.btn2faCreateShare.disabled = true;
  renderSavedTwoFaList();
}

const CLOUD_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"></path></svg>';
const DEVICE_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>';

function getCloudSecretSet() {
  const set = new Set();
  for (const item of state.twoFaCloud) {
    if (item?.secret) set.add(cleanBase32Client(item.secret));
  }
  return set;
}

function getUnmigratedLocalTwoFa() {
  const cloudSecrets = getCloudSecretSet();
  return state.twoFaSaved
    .filter((item) => item && item.secret && !cloudSecrets.has(cleanBase32Client(item.secret)))
    .map((item) => ({ ...item, scope: 'local' }));
}

function getAllTwoFaEntries() {
  const cloudEntries = state.twoFaCloud.map((item) => ({ ...item, scope: 'cloud' }));
  const localEntries = getUnmigratedLocalTwoFa();
  return [...cloudEntries, ...localEntries];
}

function findTwoFaEntryByIdAndScope(id, scope) {
  if (scope === 'cloud') {
    return state.twoFaCloud.find((item) => item.id === id) || null;
  }
  if (scope === 'local') {
    return state.twoFaSaved.find((item) => item.id === id) || null;
  }
  return (
    state.twoFaCloud.find((item) => item.id === id) ||
    state.twoFaSaved.find((item) => item.id === id) ||
    null
  );
}

function syncTwoFaSaveScopeUI() {
  const loggedIn = Boolean(state.userAuthenticated && state.userProfile);
  if (els.twofaSaveScopeBar) {
    els.twofaSaveScopeBar.classList.toggle('hidden', !loggedIn);
  }
  const activeScope = loggedIn ? (state.twoFaSaveScope === 'local' ? 'local' : 'cloud') : 'local';
  if (els.btnScopeCloud) {
    const isCloud = activeScope === 'cloud';
    els.btnScopeCloud.classList.toggle('is-active', isCloud);
    els.btnScopeCloud.setAttribute('aria-checked', String(isCloud));
  }
  if (els.btnScopeLocal) {
    const isLocal = activeScope === 'local';
    els.btnScopeLocal.classList.toggle('is-active', isLocal);
    els.btnScopeLocal.setAttribute('aria-checked', String(isLocal));
  }
  if (els.btn2faSave) {
    els.btn2faSave.textContent =
      loggedIn && activeScope === 'cloud' ? 'Simpan ke Semua Perangkat' : 'Simpan ke Perangkat';
  }
}

function setUserAuthTab(tab) {
  const nextTab = tab === 'register' ? 'register' : 'login';
  state.userAuthTab = nextTab;
  const isReg = nextTab === 'register';

  if (els.tabUserLogin) {
    els.tabUserLogin.classList.toggle('is-active', !isReg);
    els.tabUserLogin.setAttribute('aria-selected', String(!isReg));
  }
  if (els.tabUserRegister) {
    els.tabUserRegister.classList.toggle('is-active', isReg);
    els.tabUserRegister.setAttribute('aria-selected', String(isReg));
  }
  if (els.fieldUserDisplay) els.fieldUserDisplay.classList.toggle('hidden', !isReg);
  if (els.fieldUserPasswordConfirm) els.fieldUserPasswordConfirm.classList.toggle('hidden', !isReg);
  if (els.inputUserPassword) {
    els.inputUserPassword.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
  }
  if (els.userAuthSubtitle) {
    els.userAuthSubtitle.textContent = isReg
      ? 'Buat akun publik gratis untuk menyimpan dan mengakses kode 2FA kamu di HP, laptop, maupun browser lain.'
      : 'Masuk dengan akun publik untuk membuka dan menyinkronkan kunci 2FA di semua perangkat.';
  }
  if (els.btnUserAuthSubmit) {
    els.btnUserAuthSubmit.textContent = isReg ? 'Daftar & Sinkronkan 2FA' : 'Masuk & Sinkronkan 2FA';
  }
  if (els.userAuthError) {
    els.userAuthError.classList.add('hidden');
    els.userAuthError.textContent = '';
  }
}

function syncUserAuthUI() {
  const loggedIn = Boolean(state.userAuthenticated && state.userProfile);
  const user = state.userProfile;
  const unmigratedLocal = getUnmigratedLocalTwoFa();
  const cloudCount = state.twoFaCloud.length;
  const localCount = unmigratedLocal.length;

  if (els.btnOpenUserAuth) {
    els.btnOpenUserAuth.classList.toggle('is-logged-in', loggedIn);
    els.btnOpenUserAuth.setAttribute(
      'title',
      loggedIn
        ? `Akun aktif: @${user.username} (${cloudCount} kunci 2FA tersinkron)`
        : 'Masuk atau daftar akun publik untuk sinkronisasi 2FA di semua perangkat'
    );
  }
  if (els.headerUserDot) {
    els.headerUserDot.classList.toggle('hidden', !loggedIn);
  }
  if (els.headerUserLabel) {
    els.headerUserLabel.textContent = loggedIn ? `@${user.username}` : 'Masuk Akun';
  }

  syncTwoFaSaveScopeUI();

  if (els.twofaSavedSubtitle) {
    els.twofaSavedSubtitle.textContent = loggedIn
      ? `Terhubung ke akun @${user.username}. Kunci bertanda Semua Perangkat otomatis muncul saat login di perangkat lain.`
      : 'Simpan lokal di perangkat ini atau masuk akun publik untuk akses & sinkronisasi di semua perangkat.';
  }

  if (els.twofaSyncBanner && els.twofaSyncTitle && els.twofaSyncSub && els.twofaSyncActions) {
    if (loggedIn) {
      els.twofaSyncTitle.innerHTML = `${CLOUD_ICON_SVG}<span>Sinkronisasi Aktif · @${escapeHtml(user.username)}</span>`;
      els.twofaSyncSub.textContent =
        cloudCount > 0
          ? `${cloudCount} kunci aktif di semua perangkat${localCount > 0 ? ` · ${localCount} masih lokal di perangkat ini` : ''}.`
          : 'Akun aktif. Simpan kunci baru atau pindahkan kunci lokal agar bisa dibuka dari perangkat mana pun.';
      els.twofaSyncActions.innerHTML = `
        <button type="button" class="btn btn-soft btn-sm" id="btn-twofa-sync-refresh">Segarkan</button>
        <button type="button" class="btn btn-sm" id="btn-twofa-open-account">Akun</button>
      `;
    } else {
      els.twofaSyncTitle.innerHTML = `${CLOUD_ICON_SVG}<span>Sinkronisasi 2FA Semua Perangkat</span>`;
      els.twofaSyncSub.textContent =
        localCount > 0
          ? `Ada ${localCount} kunci 2FA yang tersimpan hanya di perangkat ini. Masuk akun untuk mengganti aksesnya ke semua perangkat.`
          : 'Masuk atau daftar akun publik agar kunci 2FA kamu bisa dibuka di HP, laptop, dan browser mana pun.';
      els.twofaSyncActions.innerHTML = `
        <button type="button" class="btn btn-primary btn-sm" id="btn-twofa-open-login">${localCount > 0 ? 'Masuk & Sinkronkan' : 'Masuk / Daftar'}</button>
      `;
    }
  }

  if (els.twofaMigrateBanner) {
    const showMigrate = loggedIn && localCount > 0;
    els.twofaMigrateBanner.classList.toggle('hidden', !showMigrate);
    if (showMigrate) {
      if (els.twofaMigrateTitle) {
        els.twofaMigrateTitle.textContent = `${localCount} kunci 2FA masih hanya tersimpan di perangkat ini`;
      }
      if (els.twofaMigrateSub) {
        els.twofaMigrateSub.textContent = `Ubah aksesnya ke akun @${user.username} agar langsung tersedia di semua perangkat yang login.`;
      }
      if (els.btnTwofaMigrateAll) {
        els.btnTwofaMigrateAll.textContent = `Pindahkan Semua (${localCount}) ke Akun`;
      }
    }
  }

  if (els.twofaScopeFilters) {
    const showFilters = loggedIn && cloudCount > 0 && localCount > 0;
    els.twofaScopeFilters.classList.toggle('hidden', !showFilters);
    if (!showFilters && state.twoFaFilter !== 'all') {
      state.twoFaFilter = 'all';
    }
    els.twofaScopeFilters.querySelectorAll('[data-twofa-filter]').forEach((btn) => {
      const f = btn.getAttribute('data-twofa-filter');
      const active = state.twoFaFilter === f;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      if (f === 'all') btn.textContent = `Semua (${cloudCount + localCount})`;
      else if (f === 'cloud') btn.textContent = `Semua Perangkat (${cloudCount})`;
      else if (f === 'local') btn.textContent = `Perangkat Ini (${localCount})`;
    });
  }

  if (els.userAuthGuestView && els.userAuthProfileView) {
    els.userAuthGuestView.classList.toggle('hidden', loggedIn);
    els.userAuthProfileView.classList.toggle('hidden', !loggedIn);
    if (els.userAuthModalHeading) {
      els.userAuthModalHeading.textContent = loggedIn ? 'Akun Publik AMC Mail' : 'Akun Publik AMC Mail';
    }
    if (loggedIn && user) {
      const sub = state.userSubscription || { effectivePlan: user.plan || 'free', monthlyLimit: 10, monthlyUsed: 0 };
      const effPlan = sub.effectivePlan || 'free';
      const initial = String(user.displayName || user.username || 'A').trim().charAt(0).toUpperCase() || 'A';
      if (els.userProfileAvatar) els.userProfileAvatar.textContent = initial;
      if (els.userProfileName) els.userProfileName.textContent = user.displayName || user.username;
      if (els.userProfileHandle) els.userProfileHandle.textContent = `@${user.username}`;
      if (els.userProfilePlanBadge) {
        els.userProfilePlanBadge.className = `plan-pill is-${effPlan}`;
        els.userProfilePlanBadge.textContent =
          effPlan === 'ultra' ? 'ULTRA CUSTOM' : effPlan === 'premium' ? 'PREMIUM' : 'FREE';
      }
      if (els.userProfileEmailQuota) {
        els.userProfileEmailQuota.textContent =
          sub.monthlyLimit === null ? `${sub.monthlyUsed || 0} / ∞` : `${sub.monthlyUsed || 0}/${sub.monthlyLimit}`;
      }
      if (els.userProfileCloudCount) els.userProfileCloudCount.textContent = String(cloudCount);
      if (els.userProfileLocalCount) els.userProfileLocalCount.textContent = String(localCount);
      if (els.btnProfileMigrateLocal) {
        els.btnProfileMigrateLocal.classList.toggle('hidden', localCount === 0);
        els.btnProfileMigrateLocal.textContent = `Pindahkan ${localCount} Kunci Perangkat ke Semua Perangkat`;
      }
    } else if (els.userAuthMigrateBox) {
      const pendingItem = state.pendingUpgradeLocalId
        ? state.twoFaSaved.find((k) => k.id === state.pendingUpgradeLocalId)
        : null;
      const hasLocal = state.twoFaSaved.length > 0;
      els.userAuthMigrateBox.classList.toggle('hidden', !hasLocal);
      if (hasLocal) {
        if (pendingItem) {
          els.userAuthMigrateHeadText.textContent = `Kunci "${pendingItem.label || 'Akun 2FA'}" siap dibuka ke semua perangkat`;
          els.userAuthMigrateCheckboxLabel.textContent =
            state.twoFaSaved.length > 1
              ? `Sekaligus pindahkan seluruh ${state.twoFaSaved.length} kunci perangkat ini ke akun setelah masuk (jika tidak dicentang, hanya "${pendingItem.label || 'Akun 2FA'}" yang dipindahkan)`
              : `Langsung pindahkan "${pendingItem.label || 'Akun 2FA'}" ke semua perangkat setelah masuk`;
        } else {
          els.userAuthMigrateHeadText.textContent = `Ditemukan ${state.twoFaSaved.length} kunci 2FA tersimpan di perangkat ini`;
          els.userAuthMigrateCheckboxLabel.textContent =
            'Langsung pindahkan semua kunci perangkat ini agar bisa diakses di semua perangkat setelah masuk';
        }
      }
    }
  }

  renderUserMailboxStrip();
  renderPricingPage();
}

function openUserAuthModal({ tab = 'login', pendingLocalId = null, postAuthAction = null } = {}) {
  if (!els.userAuthModal) return;
  state.lastFocusedBeforeModal = document.activeElement;
  state.pendingUpgradeLocalId = pendingLocalId || null;
  state.pendingPostAuthAction = postAuthAction || null;
  if (!state.userAuthenticated) {
    setUserAuthTab(tab);
    if (els.checkUserAuthMigrate) els.checkUserAuthMigrate.checked = true;
  }
  syncUserAuthUI();
  els.userAuthModal.classList.remove('hidden');
  if (!state.userAuthenticated && els.inputUserUsername) {
    setTimeout(() => els.inputUserUsername.focus(), 40);
  }
}

function closeUserAuthModal() {
  if (!els.userAuthModal) return;
  els.userAuthModal.classList.add('hidden');
  state.pendingUpgradeLocalId = null;
  if (els.userAuthError) {
    els.userAuthError.classList.add('hidden');
    els.userAuthError.textContent = '';
  }
  if (els.inputUserPassword) els.inputUserPassword.value = '';
  if (els.inputUserPasswordConfirm) els.inputUserPasswordConfirm.value = '';
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

async function loadUserCloudTwoFa({ silent = false } = {}) {
  if (!state.userAuthenticated) {
    state.twoFaCloud = [];
    syncUserAuthUI();
    await renderSavedTwoFaList();
    return;
  }
  try {
    const res = await apiFetch('/api/user/2fa', { user: true });
    state.twoFaCloud = Array.isArray(res.keys) ? res.keys : [];
    syncUserAuthUI();
    await renderSavedTwoFaList();
    if (!silent) {
      showToast(`Sinkronisasi selesai (${state.twoFaCloud.length} kunci di semua perangkat).`, 'success');
    }
  } catch (err) {
    if (err.status === 401) {
      clearUserSessionLocal();
      syncUserAuthUI();
      await renderSavedTwoFaList();
      if (!silent) showToast('Sesi akun berakhir. Silakan masuk ulang.', 'error');
    } else if (!silent) {
      showToast(`Gagal memuat kunci 2FA akun: ${err.message}`, 'error');
    }
  }
}

function clearUserSessionLocal() {
  state.userToken = '';
  state.userAuthenticated = false;
  state.userProfile = null;
  state.userSubscription = null;
  state.userMailboxes = [];
  state.userOrders = [];
  state.activeOrder = null;
  state.twoFaCloud = [];
  state.twoFaFilter = 'all';
  try {
    localStorage.removeItem(STORAGE_KEYS.userToken);
  } catch {}
}

async function migrateLocalKeysToCloud(localItems, { silentToast = false } = {}) {
  if (!state.userAuthenticated) {
    openUserAuthModal({ tab: 'login' });
    return false;
  }
  const list = (localItems || []).filter((item) => item && item.secret);
  if (list.length === 0) return true;

  const res = await apiFetch('/api/user/2fa/import', {
    method: 'POST',
    user: true,
    body: JSON.stringify({
      items: list.map((item) => ({
        label: item.label || 'Akun 2FA',
        secret: item.secret,
        digits: item.digits || 6,
        period: item.period || 30,
        algorithm: item.algorithm || 'SHA-1',
        createdAt: item.createdAt || Date.now(),
      })),
    }),
  });

  state.twoFaCloud = Array.isArray(res.keys) ? res.keys : state.twoFaCloud;
  const cloudSecrets = getCloudSecretSet();
  state.twoFaSaved = state.twoFaSaved.filter((item) => !cloudSecrets.has(cleanBase32Client(item.secret)));
  persistSavedTwoFa();
  syncUserAuthUI();
  await renderSavedTwoFaList();

  if (!silentToast) {
    const movedTotal = Number(res.importedCount || 0) + Number(res.updatedCount || 0);
    showToast(
      `${movedTotal} kunci 2FA berhasil diubah aksesnya ke Semua Perangkat (@${state.userProfile.username}).`,
      'success'
    );
  }
  return true;
}

async function upgradeSingleLocalKeyToCloud(localId) {
  const found = state.twoFaSaved.find((item) => item.id === localId);
  if (!found) return;

  if (!state.userAuthenticated) {
    openUserAuthModal({ tab: 'login', pendingLocalId: localId });
    return;
  }

  try {
    const res = await apiFetch('/api/user/2fa', {
      method: 'POST',
      user: true,
      body: JSON.stringify({
        label: found.label || 'Akun 2FA',
        secret: found.secret,
        createdAt: found.createdAt || Date.now(),
      }),
    });
    state.twoFaCloud = Array.isArray(res.keys) ? res.keys : state.twoFaCloud;
    const targetClean = cleanBase32Client(found.secret);
    state.twoFaSaved = state.twoFaSaved.filter((item) => cleanBase32Client(item.secret) !== targetClean);
    persistSavedTwoFa();
    syncUserAuthUI();
    await renderSavedTwoFaList();
    showToast(`"${found.label || 'Akun 2FA'}" sekarang bisa diakses di semua perangkat.`, 'success');
  } catch (err) {
    showToast(`Gagal mengubah akses ke semua perangkat: ${err.message}`, 'error');
  }
}

async function downgradeSingleCloudKeyToLocal(cloudId) {
  const found = state.twoFaCloud.find((item) => item.id === cloudId);
  if (!found) return;

  const ok = await amcConfirm({
    title: 'Ubah ke Perangkat Ini Saja?',
    message: `Kunci "${found.label || 'Akun 2FA'}" akan dipindahkan ke browser perangkat ini saja dan tidak lagi muncul saat login di perangkat lain.`,
    confirmText: 'Pindah ke Perangkat',
    cancelText: 'Batal',
    danger: false,
  });
  if (!ok) return;

  // Persist locally FIRST so the 2FA secret is never lost if network fails.
  const targetClean = cleanBase32Client(found.secret);
  const existingIdx = state.twoFaSaved.findIndex((item) => cleanBase32Client(item.secret) === targetClean);
  if (existingIdx >= 0) {
    state.twoFaSaved[existingIdx].label = found.label || state.twoFaSaved[existingIdx].label;
  } else {
    state.twoFaSaved.unshift({
      id: `2fa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      label: found.label || 'Akun 2FA',
      secret: found.secret,
      digits: found.digits || 6,
      period: found.period || 30,
      algorithm: found.algorithm || 'SHA-1',
      createdAt: found.createdAt || Date.now(),
    });
  }
  persistSavedTwoFa();

  try {
    const res = await apiFetch(`/api/user/2fa/${encodeURIComponent(cloudId)}`, {
      method: 'DELETE',
      user: true,
    });
    state.twoFaCloud = Array.isArray(res.keys)
      ? res.keys
      : state.twoFaCloud.filter((item) => item.id !== cloudId);
    syncUserAuthUI();
    await renderSavedTwoFaList();
    showToast(`"${found.label || 'Akun 2FA'}" dipindahkan ke perangkat ini saja.`, 'success');
  } catch (err) {
    showToast(`Gagal memperbarui server: ${err.message}`, 'error');
  }
}

async function handleUserAuthSubmit(e) {
  e.preventDefault();
  if (state.userAuthBusy) return;

  const isReg = state.userAuthTab === 'register';
  const username = String(els.inputUserUsername?.value || '').trim().toLowerCase();
  const displayName = String(els.inputUserDisplay?.value || '').trim();
  const password = String(els.inputUserPassword?.value || '');
  const confirmPass = String(els.inputUserPasswordConfirm?.value || '');

  const showErr = (msg) => {
    if (els.userAuthError) {
      els.userAuthError.textContent = msg;
      els.userAuthError.classList.remove('hidden');
    }
  };

  if (els.userAuthError) els.userAuthError.classList.add('hidden');

  if (username.length < 3) {
    showErr('Username atau email minimal 3 karakter.');
    els.inputUserUsername?.focus();
    return;
  }
  if (password.length < 6) {
    showErr('Password minimal 6 karakter.');
    els.inputUserPassword?.focus();
    return;
  }
  if (isReg && password !== confirmPass) {
    showErr('Konfirmasi password tidak cocok.');
    els.inputUserPasswordConfirm?.focus();
    return;
  }

  const pendingLocalId = state.pendingUpgradeLocalId;
  const shouldMigrateAll = Boolean(els.checkUserAuthMigrate?.checked);

  state.userAuthBusy = true;
  if (els.btnUserAuthSubmit) {
    els.btnUserAuthSubmit.disabled = true;
    els.btnUserAuthSubmit.textContent = isReg ? 'Mendaftarkan Akun...' : 'Memverifikasi...';
  }

  try {
    const endpoint = isReg ? '/api/user/register' : '/api/user/login';
    const payload = isReg ? { username, displayName, password } : { username, password };
    const res = await apiFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    state.userToken = res.token || '';
    state.userAuthenticated = true;
    state.userProfile = res.user;
    state.userSubscription = res.subscription || null;
    state.twoFaSaveScope = 'cloud';
    try {
      localStorage.setItem(STORAGE_KEYS.userToken, state.userToken);
    } catch {}

    await Promise.all([
      loadUserCloudTwoFa({ silent: true }),
      loadUserMailboxes({ silent: true }),
      loadUserOrders({ silent: true }),
      refreshPublicDomains(),
    ]);

    let migratedMsg = '';
    const unmigrated = getUnmigratedLocalTwoFa();
    if (shouldMigrateAll && unmigrated.length > 0) {
      await migrateLocalKeysToCloud(unmigrated, { silentToast: true });
      migratedMsg = ` & ${unmigrated.length} kunci perangkat dipindahkan ke semua perangkat`;
    } else if (pendingLocalId) {
      const target = state.twoFaSaved.find((k) => k.id === pendingLocalId);
      if (target) {
        await migrateLocalKeysToCloud([target], { silentToast: true });
        migratedMsg = ` & "${target.label || 'Akun 2FA'}" dipindahkan ke semua perangkat`;
      }
    }

    const postAction = state.pendingPostAuthAction;
    state.pendingPostAuthAction = null;

    closeUserAuthModal();
    syncUserAuthUI();
    await renderSavedTwoFaList();
    spawnSkySparkles(els.btnOpenUserAuth, 6, 'sky');
    showToast(
      `${isReg ? 'Akun berhasil dibuat' : 'Berhasil masuk'} sebagai @${res.user.username}${migratedMsg}.`,
      'success'
    );
    if (typeof postAction === 'function') {
      try { await postAction(); } catch {}
    }
  } catch (err) {
    showErr(err.message || 'Gagal memproses login akun.');
  } finally {
    state.userAuthBusy = false;
    if (els.btnUserAuthSubmit) {
      els.btnUserAuthSubmit.disabled = false;
      els.btnUserAuthSubmit.textContent = isReg ? 'Daftar Akun' : 'Masuk Akun';
    }
  }
}

async function handleUserLogout() {
  try {
    await apiFetch('/api/user/logout', { method: 'POST', user: true });
  } catch {}
  clearUserSessionLocal();
  closeUserAuthModal();
  await refreshPublicDomains();
  syncUserAuthUI();
  await renderSavedTwoFaList();
  showToast('Berhasil keluar dari akun publik. Kunci lokal di perangkat ini tetap aman.');
}

async function renderSavedTwoFaList() {
  if (!els.twofaSavedList) return;
  const allEntries = getAllTwoFaEntries();
  els.twofaSavedCount.textContent = String(allEntries.length);

  const visibleEntries =
    state.twoFaFilter === 'cloud'
      ? allEntries.filter((item) => item.scope === 'cloud')
      : state.twoFaFilter === 'local'
        ? allEntries.filter((item) => item.scope === 'local')
        : allEntries;

  if (visibleEntries.length === 0) {
    const emptyHint = state.userAuthenticated
      ? 'Tempel setup key di sebelah kiri lalu klik <strong>Simpan ke Semua Perangkat</strong> agar kode 6 digit langsung tersedia di semua perangkat.'
      : 'Tempel setup key di sebelah kiri lalu klik <strong>Simpan ke Perangkat</strong>, atau masuk akun publik untuk menyimpan ke semua perangkat.';
    els.twofaSavedList.innerHTML = `
      <div class="state-panel" style="padding:24px 18px;">
        <h3>Belum Ada Kunci Tersimpan</h3>
        <p>${emptyHint}</p>
      </div>
    `;
    return;
  }

  const itemsWithCodes = await Promise.all(
    visibleEntries.map(async (item) => {
      try {
        const code = await computeClientTotpCode(item.secret, item);
        return { ...item, liveCode: code };
      } catch {
        return { ...item, liveCode: '------' };
      }
    })
  );

  els.twofaSavedList.innerHTML = itemsWithCodes
    .map((item) => {
      const isCloud = item.scope === 'cloud';
      const isActive = state.twoFaActive && state.twoFaActive.secret === item.secret;
      const scopeBadge = isCloud
        ? `<span class="twofa-scope-pill is-cloud">${CLOUD_ICON_SVG}<span>Semua Perangkat</span></span>`
        : `<span class="twofa-scope-pill is-local">${DEVICE_ICON_SVG}<span>Perangkat Ini</span></span>`;
      const accessSwitchBtn = isCloud
        ? `<button type="button" class="btn btn-sm btn-access-switch" data-2fa-move-local="${escapeHtml(item.id)}" title="Ubah akses menjadi hanya di perangkat ini">${DEVICE_ICON_SVG}<span>Ke Perangkat Ini</span></button>`
        : `<button type="button" class="btn btn-soft btn-sm btn-access-switch" data-2fa-upgrade-cloud="${escapeHtml(item.id)}" title="Ubah akses kunci ini ke semua perangkat yang login">${CLOUD_ICON_SVG}<span>Ke Semua Perangkat</span></button>`;

      return `
        <div class="twofa-saved-item ${isCloud ? 'is-cloud' : 'is-local'} ${isActive ? 'is-active' : ''}" data-saved-id="${escapeHtml(item.id)}" data-saved-scope="${isCloud ? 'cloud' : 'local'}">
          <div class="twofa-saved-meta">
            <div class="twofa-saved-name">${escapeHtml(item.label || 'Akun 2FA')}</div>
            <div class="twofa-saved-subrow">
              <span class="twofa-saved-hint mono">${escapeHtml(maskSecretHint(item.secret))}</span>
              ${scopeBadge}
            </div>
          </div>
          <div class="twofa-saved-right">
            <span class="twofa-saved-live mono">${escapeHtml(formatOtpDigits(item.liveCode))}</span>
            <button type="button" class="btn btn-primary btn-sm btn-copy-anim" data-2fa-copy="${escapeHtml(item.liveCode)}" data-2fa-name="${escapeHtml(item.label || 'Akun 2FA')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Salin</span></button>
            <button type="button" class="btn btn-soft btn-sm" data-2fa-use="${escapeHtml(item.id)}" data-2fa-scope="${isCloud ? 'cloud' : 'local'}">Buka</button>
            ${accessSwitchBtn}
            <button type="button" class="btn btn-sm btn-danger-outline" data-2fa-delete="${escapeHtml(item.id)}" data-2fa-scope="${isCloud ? 'cloud' : 'local'}">${TRASH_SVG}<span>Hapus</span></button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderTwoFaSharesList() {
  if (!els.twofaSharesWrap || !els.twofaSharesList) return;
  const now = Date.now();
  state.twoFaShares = state.twoFaShares.filter((s) => !s.expiresAt || s.expiresAt > now);
  persistTwoFaShares();

  if (state.twoFaShares.length === 0) {
    els.twofaSharesWrap.classList.add('hidden');
    els.twofaSharesList.innerHTML = '';
    return;
  }

  els.twofaSharesWrap.classList.remove('hidden');
  els.twofaSharesList.innerHTML = state.twoFaShares
    .map((s) => {
      const shareUrl = s.url || `${window.location.origin}/2fa?share=${encodeURIComponent(s.id)}`;
      return `
        <div class="twofa-share-row">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.label || 'Link 2FA')}</div>
            <div style="font-size:0.72rem;color:var(--text-muted);">Aktif s/d ${escapeHtml(formatFullDateTime(s.expiresAt))}</div>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-soft btn-sm btn-copy-anim" data-share-copy="${escapeHtml(shareUrl)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Salin Link</span></button>
            <button type="button" class="btn btn-sm btn-danger-outline" data-share-revoke="${escapeHtml(s.id)}">Cabut</button>
          </div>
        </div>
      `;
    })
    .join('');
}

async function loadSharedTwoFaFromUrl(shareId, { silent = false } = {}) {
  const cleanId = String(shareId || '').trim();
  if (!cleanId) return;
  try {
    const res = await apiFetch(`/api/2fa/share/${encodeURIComponent(cleanId)}`);
    const prevCode = state.twoFaSharedView?.code || '';
    state.twoFaSharedView = res.share;
    els.twofaSharedCard.classList.remove('hidden');
    els.twofaSharedLabel.textContent = res.share.label || 'Akun 2FA Bersama';
    els.twofaSharedExp.textContent = `Berlaku hingga ${formatFullDateTime(res.share.expiresAt)} | Setup key rahasia disembunyikan`;
    els.twofaSharedCode.textContent = formatOtpDigits(res.share.code);
    if (res.share.code && res.share.code !== prevCode) {
      pulseCodeElement(els.twofaSharedCode);
    }
  } catch (err) {
    state.twoFaSharedView = null;
    els.twofaSharedCard.classList.add('hidden');
    if (!silent) {
      showToast(err.message || 'Link kode 2FA tidak valid atau sudah kedaluwarsa.', 'error');
    }
  }
}

async function handleCreateTwoFaShare() {
  if (!state.twoFaActive) return;
  els.btn2faCreateShare.disabled = true;
  try {
    const expiresInHours = Number(els.select2faShareExp.value || 24);
    const res = await apiFetch('/api/2fa/share', {
      method: 'POST',
      body: JSON.stringify({
        label: state.twoFaActive.label,
        secret: state.twoFaActive.secret,
        expiresInHours,
      }),
    });
    const share = res.share;
    const shareUrl = `${window.location.origin}/2fa?share=${encodeURIComponent(share.id)}`;
    els.input2faShareUrl.value = shareUrl;
    els.twofaShareOutput.classList.remove('hidden');

    state.twoFaShares.unshift({
      id: share.id,
      label: share.label,
      expiresAt: share.expiresAt,
      revokeKey: share.revokeKey,
      url: shareUrl,
    });
    persistTwoFaShares();
    renderTwoFaSharesList();
    showToast('Link privat 2FA berhasil dibuat (tanpa memperlihatkan setup key).', 'success');
  } catch (err) {
    showToast(`Gagal membuat link 2FA: ${err.message}`, 'error');
  } finally {
    els.btn2faCreateShare.disabled = !state.twoFaActive;
  }
}

async function handleRevokeTwoFaShare(shareId) {
  const found = state.twoFaShares.find((s) => s.id === shareId);
  try {
    const q = found?.revokeKey ? `?revokeKey=${encodeURIComponent(found.revokeKey)}` : '';
    await apiFetch(`/api/2fa/share/${encodeURIComponent(shareId)}${q}`, {
      method: 'DELETE',
      withOptionalAdmin: true,
    });
  } catch {}
  state.twoFaShares = state.twoFaShares.filter((s) => s.id !== shareId);
  persistTwoFaShares();
  renderTwoFaSharesList();
  if (els.input2faShareUrl.value.includes(shareId)) {
    els.twofaShareOutput.classList.add('hidden');
    els.input2faShareUrl.value = '';
  }
  showToast('Link privat 2FA telah dicabut.');
}

async function refreshTwoFaCodes() {
  if (state.twoFaActive) {
    try {
      const code = await computeClientTotpCode(state.twoFaActive.secret, state.twoFaActive);
      const changed = state.twoFaCurrentCode !== code;
      state.twoFaCurrentCode = code;
      els.twofaCurrentCode.textContent = formatOtpDigits(code);
      if (changed) pulseCodeElement(els.twofaCurrentCode);
    } catch {}
  }
  if (getAllTwoFaEntries().length > 0) {
    await renderSavedTwoFaList();
  }
  if (state.twoFaSharedView?.id) {
    await loadSharedTwoFaFromUrl(state.twoFaSharedView.id, { silent: true });
  }
  renderTwoFaSharesList();
}

function startTwoFaEpochLoop() {
  if (state.twoFaTimer) clearInterval(state.twoFaTimer);
  state.twoFaLastEpoch = Math.floor(Date.now() / 30000);
  state.twoFaTimer = setInterval(() => {
    if (document.hidden) return;
    const epoch = Math.floor(Date.now() / 30000);
    if (epoch !== state.twoFaLastEpoch) {
      state.twoFaLastEpoch = epoch;
      refreshTwoFaCodes();
    }
  }, 1000);
}

/* =========================================================
 * SELF-SERVICE PUBLIC MAILBOX CREATION & QUOTA BAR
 * ========================================================= */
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

function getEffectiveUserPlan() {
  return state.userSubscription?.effectivePlan || state.userProfile?.plan || 'free';
}

function isDomainAllowedForCurrentUser(domainObj) {
  if (!domainObj) return false;
  if (state.adminAuthenticated) return true;
  const plan = getEffectiveUserPlan();
  if (domainObj.tier === 'custom') {
    return Boolean(domainObj.isOwnedCustom && plan === 'ultra');
  }
  if (plan === 'premium' || plan === 'ultra') return true;
  return domainObj.tier === 'free';
}

function generateRandomUsername() {
  const words = ['sky', 'nova', 'bintang', 'awan', 'cahaya', 'karya', 'amc', 'mail', 'surya', 'pelangi', 'kilat', 'muthi'];
  const pick = words[Math.floor(Math.random() * words.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${pick}${num}`;
}

function renderUserCreateDomainSelect() {
  const sel = els.selectUserNewDomain;
  if (!sel) return;
  const prev = sel.value;
  const plan = getEffectiveUserPlan();
  const list = state.domains || [];

  sel.innerHTML = '';
  for (const d of list) {
    const opt = document.createElement('option');
    opt.value = d.domain;
    if (d.isOwnedCustom) {
      opt.textContent = `${d.domain} ★ Custom`;
    } else if (d.tier === 'free') {
      opt.textContent = `${d.domain} (Gratis)`;
    } else {
      opt.textContent = plan === 'free' ? `${d.domain} 🔒 Premium` : `${d.domain} (Premium)`;
    }
    sel.appendChild(opt);
  }

  const allowedList = list.filter((d) => isDomainAllowedForCurrentUser(d));
  if (prev && list.some((d) => d.domain === prev)) {
    sel.value = prev;
  } else if (allowedList.length > 0) {
    sel.value = allowedList[0].domain;
  }
  syncCustomDropdown(sel);
}

function renderUserMyMailboxes() {
  if (!els.userMyMailboxesList || !els.userMyMailboxesCount) return;
  const list = state.userMailboxes || [];
  els.userMyMailboxesCount.textContent = String(list.length);
  const activeAddr = getActiveAddress();

  if (list.length === 0) {
    els.userMyMailboxesList.innerHTML =
      '<span class="user-mb-empty">Belum ada email buatan sendiri. Ketik username di atas lalu klik <strong>+ Buat Email</strong>.</span>';
    return;
  }

  els.userMyMailboxesList.innerHTML = list
    .map((mb) => {
      const isActive = activeAddr && activeAddr === mb.address;
      return `
        <div class="user-mb-chip ${isActive ? 'is-active' : ''}">
          <button type="button" class="user-mb-chip-open mono" data-user-mb-open="${escapeHtml(mb.address)}" title="Buka inbox ${escapeHtml(mb.address)}">
            <span>${escapeHtml(mb.address)}</span>
            <span class="user-mb-chip-count">${Number(mb.totalEmails || 0)}</span>
          </button>
          <button type="button" class="user-mb-chip-del" data-user-mb-del="${mb.id}" data-user-mb-addr="${escapeHtml(mb.address)}" aria-label="Hapus ${escapeHtml(mb.address)}" title="Hapus alamat email">&times;</button>
        </div>
      `;
    })
    .join('');
}

function renderUserMailboxStrip() {
  if (!els.userMailboxStrip || !els.userMailboxGuest || !els.userMailboxAuthed) return;
  const loggedIn = Boolean(state.userAuthenticated && state.userProfile);
  els.userMailboxGuest.classList.toggle('hidden', loggedIn);
  els.userMailboxAuthed.classList.toggle('hidden', !loggedIn);

  if (!loggedIn) return;

  const sub = state.userSubscription || {
    effectivePlan: state.userProfile.plan || 'free',
    monthlyLimit: 10,
    monthlyUsed: 0,
    monthlyRemaining: 10,
    customDomains: [],
  };
  const plan = sub.effectivePlan || 'free';

  if (els.inboxUserPlanPill) {
    els.inboxUserPlanPill.className = `plan-pill is-${plan}`;
    els.inboxUserPlanPill.textContent =
      plan === 'ultra' ? 'ULTRA CUSTOM' : plan === 'premium' ? 'PREMIUM' : 'FREE';
  }

  if (els.inboxUserQuotaText) {
    if (plan === 'free') {
      const rem = Math.max(0, Number(sub.monthlyRemaining ?? 10));
      const lim = Number(sub.monthlyLimit || 10);
      els.inboxUserQuotaText.textContent = sub.isExpired
        ? `Paket sebelumnya telah berakhir · Kuota Gratis tersisa ${rem}/${lim} email bulan ini (4 domain gratis)`
        : `Sisa ${rem}/${lim} pembuatan email bulan ini · 4 domain gratis aktif`;
    } else if (plan === 'premium') {
      els.inboxUserQuotaText.textContent = `Unlimited pembuatan email · Semua domain website terbuka${sub.expiresAt ? ` · Aktif s/d ${formatExpiryDateId(sub.expiresAt)}` : ''}`;
    } else {
      const customNames = (sub.customDomains || []).map((d) => d.domain).join(', ');
      els.inboxUserQuotaText.textContent = `Unlimited email · Semua domain${customNames ? ` + Custom (${customNames})` : ''}${sub.expiresAt ? ` · s/d ${formatExpiryDateId(sub.expiresAt)}` : ''}`;
    }
  }

  if (els.btnInboxUpgradePlan) {
    els.btnInboxUpgradePlan.textContent =
      plan === 'free' ? 'Upgrade Premium 49k' : plan === 'premium' ? 'Custom Domain 499k' : 'Kelola Langganan';
  }

  renderUserCreateDomainSelect();
  renderUserMyMailboxes();
}

async function loadUserMailboxes({ silent = false } = {}) {
  if (!state.userAuthenticated) {
    state.userMailboxes = [];
    renderUserMailboxStrip();
    return;
  }
  try {
    const res = await apiFetch('/api/user/mailboxes', { user: true });
    state.userMailboxes = Array.isArray(res.mailboxes) ? res.mailboxes : [];
    if (res.subscription) state.userSubscription = res.subscription;
    renderUserMailboxStrip();
    renderPricingPage();
  } catch (err) {
    if (!silent) showToast(`Gagal memuat daftar email akun: ${err.message}`, 'error');
  }
}

async function handleCreateUserMailbox(e) {
  e.preventDefault();
  if (!state.userAuthenticated) {
    openUserAuthModal({ tab: 'register' });
    return;
  }
  if (els.userCreateMbError) els.userCreateMbError.classList.add('hidden');

  const rawUser = String(els.inputUserNewMb?.value || '').trim().toLowerCase();
  const domain = String(els.selectUserNewDomain?.value || '').trim().toLowerCase();
  if (!rawUser) {
    if (els.userCreateMbError) {
      els.userCreateMbError.textContent = 'Ketik username terlebih dahulu atau klik tombol Acak.';
      els.userCreateMbError.classList.remove('hidden');
    }
    els.inputUserNewMb?.focus();
    return;
  }

  const chosenDomObj = state.domains.find((d) => d.domain === domain);
  if (chosenDomObj && !isDomainAllowedForCurrentUser(chosenDomObj)) {
    if (els.userCreateMbError) {
      els.userCreateMbError.textContent = `Domain @${domain} khusus paket Premium/Ultra (Rp 49.000/bulan). Pilih salah satu dari 4 domain gratis atau upgrade paket sekarang.`;
      els.userCreateMbError.classList.remove('hidden');
    }
    showToast(`Domain @${domain} membutuhkan paket Premium 49k.`, 'error');
    return;
  }

  if (els.btnUserCreateMb) {
    els.btnUserCreateMb.disabled = true;
    els.btnUserCreateMb.textContent = 'Membuat...';
  }

  try {
    const res = await apiFetch('/api/user/mailboxes', {
      method: 'POST',
      user: true,
      body: JSON.stringify({ username: rawUser, domain }),
    });
    state.userMailboxes = res.mailboxes || [];
    if (res.subscription) state.userSubscription = res.subscription;
    if (els.inputUserNewMb) els.inputUserNewMb.value = '';
    syncUserAuthUI();
    spawnSkySparkles(els.btnUserCreateMb, 6, 'sky');
    showToast(`Email ${res.address} berhasil dibuat dan siap menerima pesan!`, 'success');
    const [u, d] = String(res.address || '').split('@');
    if (u && d) setActiveAddress(u, d);
  } catch (err) {
    if (els.userCreateMbError) {
      els.userCreateMbError.textContent = err.message;
      els.userCreateMbError.classList.remove('hidden');
    }
    showToast(err.message, 'error');
  } finally {
    if (els.btnUserCreateMb) {
      els.btnUserCreateMb.disabled = false;
      els.btnUserCreateMb.textContent = '+ Buat Email';
    }
  }
}

async function deleteOwnMailbox(mailboxId, address) {
  if (!state.userAuthenticated) return;
  const ok = await amcConfirm({
    title: 'Hapus Alamat Email?',
    message: `Alamat ${address} akan dihapus dari akun Anda. Catatan: menghapus email tidak mengembalikan kuota pembuatan bulanan paket Gratis.`,
    confirmText: 'Ya, Hapus',
    cancelText: 'Batal',
  });
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/user/mailboxes/${encodeURIComponent(mailboxId)}`, {
      method: 'DELETE',
      user: true,
    });
    state.userMailboxes = res.mailboxes || [];
    if (res.subscription) state.userSubscription = res.subscription;
    syncUserAuthUI();
    showToast(`Alamat ${address} dihapus.`);
  } catch (err) {
    showToast(`Gagal menghapus email: ${err.message}`, 'error');
  }
}

/* =========================================================
 * PUBLIC TOOL 3: HALAMAN PAKET LANGGANAN & ORDER QRIS
 * ========================================================= */
const ORDER_STATUS_META = {
  pending: { label: 'Menunggu Pembayaran', cls: 'badge-brand' },
  waiting_confirmation: { label: 'Menunggu Verifikasi Admin', cls: 'badge-brand' },
  approved: { label: 'Aktif / Disetujui', cls: 'badge-otp' },
  rejected: { label: 'Ditolak', cls: 'badge-neutral' },
  cancelled: { label: 'Dibatalkan', cls: 'badge-neutral' },
};

async function loadPublicPlans({ silent = true } = {}) {
  try {
    const res = await apiFetch('/api/plans');
    if (res.plans) state.plansMeta = res.plans;
    if (Array.isArray(res.freeDomains)) state.freeDomains = res.freeDomains;
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;
    if (els.pricingTotalDomainsLabel && Number(res.totalPublicDomains) > 0) {
      els.pricingTotalDomainsLabel.textContent = String(res.totalPublicDomains);
    }
    renderPricingPage();
  } catch (err) {
    if (!silent) showToast(`Gagal memuat info paket: ${err.message}`, 'error');
  }
}

async function loadUserOrders({ silent = true } = {}) {
  if (!state.userAuthenticated) {
    state.userOrders = [];
    state.activeOrder = null;
    renderPricingPage();
    return;
  }
  try {
    const res = await apiFetch('/api/user/orders', { user: true });
    state.userOrders = Array.isArray(res.orders) ? res.orders : [];
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;
    if (res.subscription) state.userSubscription = res.subscription;

    if (state.activeOrder) {
      state.activeOrder = state.userOrders.find((o) => o.id === state.activeOrder.id) || null;
    }
    if (!state.activeOrder) {
      state.activeOrder =
        state.userOrders.find((o) => o.status === 'pending' || o.status === 'waiting_confirmation') || null;
    }
    renderPricingPage();
    renderUserMailboxStrip();
  } catch (err) {
    if (!silent) showToast(`Gagal memuat riwayat pesanan: ${err.message}`, 'error');
  }
}

function selectCheckoutPlan(planCode, { scrollToCheckout = false } = {}) {
  const code = planCode === 'ultra' ? 'ultra' : 'premium';
  state.selectedOrderPlan = code;
  if (state.activeOrder && state.activeOrder.planCode !== code && state.activeOrder.status !== 'pending') {
    state.activeOrder = null;
  }

  if (els.optOrderPremium) {
    const isPrem = code === 'premium';
    els.optOrderPremium.classList.toggle('is-active', isPrem);
    els.optOrderPremium.setAttribute('aria-checked', String(isPrem));
  }
  if (els.optOrderUltra) {
    const isUltra = code === 'ultra';
    els.optOrderUltra.classList.toggle('is-active', isUltra);
    els.optOrderUltra.setAttribute('aria-checked', String(isUltra));
  }
  if (els.checkoutCustomDomainBox) {
    els.checkoutCustomDomainBox.classList.toggle('hidden', code !== 'ultra');
  }
  if (els.checkoutTotalPrice) {
    els.checkoutTotalPrice.textContent = code === 'ultra' ? 'Rp 499.000' : 'Rp 49.000';
  }
  if (els.orderFormError) {
    els.orderFormError.classList.add('hidden');
  }

  renderPaymentPanel();
  if (scrollToCheckout) {
    const sec = $('pricing-checkout-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (code === 'ultra' && els.inputOrderCustomDomain) {
      setTimeout(() => els.inputOrderCustomDomain.focus(), 350);
    }
  }
}

function buildOrderWaLink(order) {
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
  if (order.paymentNote) lines.push(`• Catatan Transfer: ${order.paymentNote}`);
  lines.push('Mohon dibantu aktivasi paketnya. Terima kasih!');
  return `https://wa.me/${waNum}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function renderPaymentPanel() {
  if (!els.paymentQrisImg) return;
  const order = state.activeOrder;
  const planCode = order ? order.planCode : state.selectedOrderPlan;
  const isUltra = planCode === 'ultra';
  const amount = order ? order.amountIdr : isUltra ? 499000 : 49000;
  const planLabel = order
    ? `${order.planName} (${order.durationDays} Hari)`
    : isUltra
      ? 'AMC Mail Ultra Custom Domain (1 Tahun)'
      : 'AMC Mail Premium (30 Hari)';

  const qrisUrl = isUltra
    ? state.qrisConfig?.ultraQrisUrl || '/assets/qris-amc.png'
    : state.qrisConfig?.premiumQrisUrl || '/assets/qris-amc.png';
  const isExact = isUltra
    ? Boolean(state.qrisConfig?.ultraQrisIsExact)
    : Boolean(state.qrisConfig?.premiumQrisIsExact);

  els.payMetaPlan.textContent = planLabel;
  els.payMetaAmount.textContent = formatRupiah(amount);
  els.btnCopyPayAmount.dataset.copyAmount = String(amount);

  if (order) {
    const st = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
    els.paymentInvoiceStatus.className = `badge ${st.cls}`;
    els.paymentInvoiceStatus.textContent = st.label;
    els.paymentCardTitle.textContent = `Invoice ${order.invoiceCode}`;
    els.paymentCardSub.textContent =
      order.status === 'approved'
        ? 'Pesanan ini telah disetujui dan paket sudah aktif di akun Anda!'
        : order.status === 'waiting_confirmation'
          ? 'Konfirmasi pembayaran Anda sudah diterima. Admin AMC sedang memverifikasi & mengaktifkan paket.'
          : 'Scan QRIS di bawah, lalu klik "Saya Sudah Bayar" atau konfirmasi langsung ke WhatsApp CS.';

    els.payMetaInvoiceRow.classList.remove('hidden');
    els.payMetaInvoice.textContent = order.invoiceCode;

    if (order.customDomain) {
      els.payMetaDomainRow.classList.remove('hidden');
      els.payMetaDomain.textContent = order.customDomain;
    } else {
      els.payMetaDomainRow.classList.add('hidden');
    }

    const canConfirm = order.status === 'pending' || order.status === 'waiting_confirmation';
    els.paymentConfirmBox.classList.toggle('hidden', !canConfirm);
    if (els.btnConfirmOrderPaid) {
      els.btnConfirmOrderPaid.textContent =
        order.status === 'waiting_confirmation'
          ? 'Perbarui Catatan Pembayaran'
          : 'Saya Sudah Bayar (Kirim Verifikasi)';
    }
    if (els.btnOrderWaCs) {
      els.btnOrderWaCs.href = buildOrderWaLink(order);
    }
  } else {
    els.paymentInvoiceStatus.className = 'badge badge-brand';
    els.paymentInvoiceStatus.textContent = 'Pratinjau QRIS';
    els.paymentCardTitle.textContent = 'Pembayaran QRIS Instan';
    els.paymentCardSub.textContent = 'Buat invoice terlebih dahulu di sebelah kiri agar pesanan tercatat di akun & antrean aktivasi Admin.';
    els.payMetaInvoiceRow.classList.add('hidden');
    els.payMetaDomainRow.classList.add('hidden');
    els.paymentConfirmBox.classList.add('hidden');
  }

  els.paymentQrisImg.src = qrisUrl;
  if (els.btnDownloadQris) {
    els.btnDownloadQris.href = qrisUrl;
    els.btnDownloadQris.download = isUltra ? 'QRIS-AMC-Mail-Ultra-499k.png' : 'QRIS-AMC-Mail-Premium-49k.png';
  }
  if (els.paymentQrisCaption) {
    els.paymentQrisCaption.innerHTML = isExact
      ? `<strong>QRIS Nominal Otomatis (${formatRupiah(amount)})</strong> — langsung scan tanpa perlu mengetik nominal manual.`
      : `Scan QRIS AMC di atas menggunakan e-wallet/m-banking lalu masukkan nominal <strong>${formatRupiah(amount)}</strong>.`;
  }
}

function renderUserOrdersList() {
  if (!els.pricingOrdersCard || !els.userOrdersList) return;
  const orders = state.userOrders || [];
  els.pricingOrdersCard.classList.toggle('hidden', !state.userAuthenticated || orders.length === 0);
  if (!state.userAuthenticated || orders.length === 0) return;

  els.userOrdersList.innerHTML = orders
    .map((o) => {
      const st = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.pending;
      const isSelected = state.activeOrder && state.activeOrder.id === o.id;
      return `
        <div class="user-order-row ${isSelected ? 'is-selected' : ''}">
          <div class="user-order-info">
            <div class="user-order-head">
              <strong class="mono">${escapeHtml(o.invoiceCode)}</strong>
              <span class="badge ${st.cls}">${escapeHtml(st.label)}</span>
              <span class="plan-pill is-${o.planCode}">${escapeHtml(o.planCode === 'ultra' ? 'ULTRA 499k' : 'PREMIUM 49k')}</span>
            </div>
            <div class="user-order-sub">
              ${escapeHtml(o.planName)} · <strong>${formatRupiah(o.amountIdr)}</strong>
              ${o.customDomain ? ` · Custom Domain: <code class="mono">${escapeHtml(o.customDomain)}</code>` : ''}
              · ${formatRelativeTime(o.createdAt)}
            </div>
            ${o.adminNote ? `<div class="user-order-sub">Catatan Admin: ${escapeHtml(o.adminNote)}</div>` : ''}
          </div>
          <div class="user-order-actions">
            ${
              o.status === 'pending' || o.status === 'waiting_confirmation'
                ? `<button type="button" class="btn btn-primary btn-sm" data-user-order-view="${escapeHtml(o.id)}">Lihat QRIS</button>`
                : ''
            }
            ${
              o.status === 'pending'
                ? `<button type="button" class="btn btn-sm btn-danger-outline" data-user-order-cancel="${escapeHtml(o.id)}">Batalkan</button>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');
}

function renderPricingPage() {
  if (!els.pricingActivePlanPill) return;
  const loggedIn = Boolean(state.userAuthenticated && state.userProfile);

  if (loggedIn) {
    const sub = state.userSubscription || {
      effectivePlan: state.userProfile.plan || 'free',
      monthlyLimit: 10,
      monthlyUsed: 0,
      monthlyRemaining: 10,
      customDomains: [],
    };
    const plan = sub.effectivePlan || 'free';
    els.pricingActivePlanPill.className = `plan-pill is-${plan}`;
    els.pricingActivePlanPill.textContent =
      plan === 'ultra' ? 'PAKET ULTRA AKTIF' : plan === 'premium' ? 'PAKET PREMIUM AKTIF' : 'PAKET GRATIS (FREE)';

    els.pricingActivePlanExp.textContent =
      plan === 'free'
        ? `@${state.userProfile.username}`
        : `@${state.userProfile.username}${sub.expiresAt ? ` · Aktif s/d ${formatExpiryDateId(sub.expiresAt)}` : ''}`;

    if (plan === 'free') {
      els.pricingActivePlanQuota.textContent = `Kuota pembuatan email bulan ini: ${sub.monthlyUsed}/${sub.monthlyLimit} terpakai (tersisa ${sub.monthlyRemaining}). Domain gratis: simanis.biz.id, zizi.web.id, bluebot.biz.id, almuthi.web.id.`;
    } else if (plan === 'premium') {
      els.pricingActivePlanQuota.textContent = `Unlimited pembuatan email di seluruh domain publik website AMC Mail (${state.domains.length} domain aktif).`;
    } else {
      const doms = (sub.customDomains || []).map((d) => d.domain).join(', ') || 'Aktif / dalam konfigurasi';
      els.pricingActivePlanQuota.textContent = `Unlimited pembuatan email · Semua domain website + Custom Domain eksklusif: ${doms}.`;
    }

    if (els.pricingAccountActions) {
      els.pricingAccountActions.innerHTML = `
        <button type="button" class="btn btn-soft btn-sm" id="btn-pricing-go-inbox">Buat Email Sekarang</button>
        <button type="button" class="btn btn-sm" id="btn-pricing-open-profile">Profil Akun</button>
      `;
    }
    if (els.btnChoosePlanFree) {
      els.btnChoosePlanFree.textContent = plan === 'free' ? 'Paket Aktif Saat Ini' : 'Sudah Berlangganan';
      els.btnChoosePlanFree.disabled = true;
    }
  } else {
    els.pricingActivePlanPill.className = 'plan-pill is-free';
    els.pricingActivePlanPill.textContent = 'BELUM MASUK';
    els.pricingActivePlanExp.textContent = 'Gratis 10 email/bulan setelah daftar';
    els.pricingActivePlanQuota.textContent =
      'Masuk atau daftar akun publik untuk mulai membuat email gratis atau memesan paket Premium (49k) & Ultra Custom Domain (499k).';
    if (els.pricingAccountActions) {
      els.pricingAccountActions.innerHTML =
        '<button type="button" class="btn btn-primary btn-sm" id="btn-pricing-login">Masuk / Daftar Gratis</button>';
    }
    if (els.btnChoosePlanFree) {
      els.btnChoosePlanFree.textContent = 'Daftar Akun Gratis';
      els.btnChoosePlanFree.disabled = false;
    }
  }

  renderPaymentPanel();
  renderUserOrdersList();
}

async function submitSubscriptionOrder(e) {
  if (e) e.preventDefault();
  if (els.orderFormError) els.orderFormError.classList.add('hidden');

  if (!state.userAuthenticated) {
    openUserAuthModal({
      tab: 'register',
      postAuthAction: () => submitSubscriptionOrder(null),
    });
    showToast('Daftar atau masuk akun terlebih dahulu agar paket langsung aktif di akun Anda.');
    return;
  }

  const planCode = state.selectedOrderPlan === 'ultra' ? 'ultra' : 'premium';
  const customDomain = String(els.inputOrderCustomDomain?.value || '').trim().toLowerCase();
  const modeChecked = document.querySelector('input[name="order-domain-mode"]:checked');
  const customDomainMode = modeChecked ? modeChecked.value : 'buy_and_setup';
  const whatsapp = String(els.inputOrderWhatsapp?.value || '').trim();
  const notes = String(els.inputOrderNotes?.value || '').trim();

  if (planCode === 'ultra' && !customDomain) {
    if (els.orderFormError) {
      els.orderFormError.textContent = 'Masukkan nama Custom Domain yang diinginkan (mis. bisnisku.com atau toko.co.id).';
      els.orderFormError.classList.remove('hidden');
    }
    els.inputOrderCustomDomain?.focus();
    return;
  }

  if (els.btnSubmitOrder) {
    els.btnSubmitOrder.disabled = true;
    els.btnSubmitOrder.textContent = 'Membuat Invoice...';
  }

  try {
    const res = await apiFetch('/api/user/orders', {
      method: 'POST',
      user: true,
      body: JSON.stringify({ planCode, customDomain, customDomainMode, whatsapp, notes }),
    });
    state.activeOrder = res.order;
    state.userOrders = res.orders || [];
    if (res.qrisConfig) state.qrisConfig = res.qrisConfig;
    renderPricingPage();
    spawnSkySparkles(els.btnSubmitOrder, 6, 'sky');
    showToast(`Invoice ${res.order.invoiceCode} dibuat! Silakan scan QRIS untuk menyelesaikan pembayaran.`, 'success');
    $('checkout-payment-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    if (els.orderFormError) {
      els.orderFormError.textContent = err.message;
      els.orderFormError.classList.remove('hidden');
    }
    showToast(err.message, 'error');
  } finally {
    if (els.btnSubmitOrder) {
      els.btnSubmitOrder.disabled = false;
      els.btnSubmitOrder.textContent = 'Buat Invoice & Tampilkan QRIS';
    }
  }
}

async function confirmActiveOrderPaid() {
  if (!state.activeOrder || !state.userAuthenticated) return;
  const note = String(els.inputPaymentNote?.value || '').trim();
  const wa = String(els.inputOrderWhatsapp?.value || '').trim();

  if (els.btnConfirmOrderPaid) {
    els.btnConfirmOrderPaid.disabled = true;
    els.btnConfirmOrderPaid.textContent = 'Mengirim Konfirmasi...';
  }

  try {
    const res = await apiFetch(`/api/user/orders/${encodeURIComponent(state.activeOrder.id)}/confirm`, {
      method: 'POST',
      user: true,
      body: JSON.stringify({ paymentNote: note, whatsapp: wa }),
    });
    state.activeOrder = res.order;
    state.userOrders = res.orders || state.userOrders;
    renderPricingPage();
    spawnSkySparkles(els.btnConfirmOrderPaid, 6, 'mint');
    showToast('Konfirmasi pembayaran terkirim! Admin AMC segera memverifikasi & mengaktifkan paket Anda.', 'success');
  } catch (err) {
    showToast(`Gagal mengirim konfirmasi: ${err.message}`, 'error');
  } finally {
    if (els.btnConfirmOrderPaid) {
      els.btnConfirmOrderPaid.disabled = false;
      els.btnConfirmOrderPaid.textContent = 'Perbarui Catatan Pembayaran';
    }
  }
}

async function cancelUserOrder(orderId) {
  const ok = await amcConfirm({
    title: 'Batalkan Pesanan?',
    message: 'Invoice pesanan ini akan dibatalkan. Anda dapat membuat pesanan baru kapan saja.',
    confirmText: 'Ya, Batalkan',
    cancelText: 'Kembali',
  });
  if (!ok) return;
  try {
    const res = await apiFetch(`/api/user/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      user: true,
    });
    state.userOrders = res.orders || [];
    if (state.activeOrder && state.activeOrder.id === orderId) state.activeOrder = null;
    renderPricingPage();
    showToast('Pesanan dibatalkan.');
  } catch (err) {
    showToast(`Gagal membatalkan pesanan: ${err.message}`, 'error');
  }
}

/* =========================================================
 * 2FA QR CODE SCANNER (CAMERA + IMAGE UPLOAD/PASTE + GOOGLE AUTH EXPORT)
 * ========================================================= */
let jsQrLoadPromise = null;
function loadJsQrLibrary() {
  if (typeof window.jsQR === 'function') return Promise.resolve(window.jsQR);
  if (jsQrLoadPromise) return jsQrLoadPromise;
  jsQrLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/js/vendor/jsqr.min.js';
    s.async = true;
    s.onload = () => {
      if (typeof window.jsQR === 'function') resolve(window.jsQR);
      else reject(new Error('Library pemindai QR gagal dimuat.'));
    };
    s.onerror = () => reject(new Error('Gagal memuat library pemindai QR lokal.'));
    document.head.appendChild(s);
  });
  return jsQrLoadPromise;
}

function bytesToBase32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

// Lightweight Protobuf decoder for Google Authenticator `otpauth-migration://offline?data=...` exports.
function decodeGoogleAuthMigration(uri) {
  try {
    const url = new URL(uri);
    const dataParam = url.searchParams.get('data');
    if (!dataParam) return [];
    const normalized = dataParam.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '==='.slice((normalized.length + 3) % 4);
    const bin = atob(padded);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);

    const readVarint = (arr, pos) => {
      let val = 0;
      let shift = 0;
      while (pos < arr.length) {
        const b = arr[pos++];
        val |= (b & 0x7f) << shift;
        if (!(b & 0x80)) break;
        shift += 7;
      }
      return { val, pos };
    };

    const decoder = new TextDecoder();
    const parseOtpParam = (slice) => {
      let p = 0;
      let secretBytes = null;
      let name = '';
      let issuer = '';
      let algorithm = 'SHA-1';
      let digits = 6;
      while (p < slice.length) {
        const keyInfo = readVarint(slice, p);
        p = keyInfo.pos;
        const field = keyInfo.val >>> 3;
        const wire = keyInfo.val & 7;
        if (wire === 2) {
          const lenInfo = readVarint(slice, p);
          p = lenInfo.pos;
          const chunk = slice.subarray(p, p + lenInfo.val);
          p += lenInfo.val;
          if (field === 1) secretBytes = chunk;
          else if (field === 2) name = decoder.decode(chunk);
          else if (field === 3) issuer = decoder.decode(chunk);
        } else if (wire === 0) {
          const vInfo = readVarint(slice, p);
          p = vInfo.pos;
          if (field === 4) {
            if (vInfo.val === 2) algorithm = 'SHA-256';
            else if (vInfo.val === 3) algorithm = 'SHA-512';
          } else if (field === 5) {
            digits = vInfo.val === 2 ? 8 : 6;
          }
        } else {
          break;
        }
      }
      if (!secretBytes || secretBytes.length === 0) return null;
      const secret = bytesToBase32(secretBytes);
      const label = issuer && name && !name.toLowerCase().startsWith(issuer.toLowerCase())
        ? `${issuer} (${name})`
        : name || issuer || 'Akun 2FA';
      return { label, secret, digits, period: 30, algorithm };
    };

    const accounts = [];
    let pos = 0;
    while (pos < buf.length) {
      const keyInfo = readVarint(buf, pos);
      pos = keyInfo.pos;
      const field = keyInfo.val >>> 3;
      const wire = keyInfo.val & 7;
      if (wire === 2) {
        const lenInfo = readVarint(buf, pos);
        pos = lenInfo.pos;
        const chunk = buf.subarray(pos, pos + lenInfo.val);
        pos += lenInfo.val;
        if (field === 1) {
          const acct = parseOtpParam(chunk);
          if (acct) accounts.push(acct);
        }
      } else if (wire === 0) {
        pos = readVarint(buf, pos).pos;
      } else {
        break;
      }
    }
    return accounts;
  } catch {
    return [];
  }
}

let qrOffscreenCanvas = null;
async function decodeQrFromVideoOrImage(source, width, height) {
  if (!width || !height) return null;

  if ('BarcodeDetector' in window) {
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(source);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return String(codes[0].rawValue).trim();
      }
    } catch {}
  }

  try {
    const jsQR = await loadJsQrLibrary();
    if (!qrOffscreenCanvas) qrOffscreenCanvas = document.createElement('canvas');
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    qrOffscreenCanvas.width = w;
    qrOffscreenCanvas.height = h;
    const ctx = qrOffscreenCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const found = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (found && found.data) return String(found.data).trim();
  } catch {}

  return null;
}

function stopQrCamera() {
  if (state.qrScanRaf) {
    cancelAnimationFrame(state.qrScanRaf);
    state.qrScanRaf = null;
  }
  if (state.qrStream) {
    try {
      state.qrStream.getTracks().forEach((t) => t.stop());
    } catch {}
    state.qrStream = null;
  }
  if (els.qrCameraVideo) {
    els.qrCameraVideo.srcObject = null;
  }
}

function setQrModalTab(tab) {
  const next = tab === 'image' ? 'image' : 'camera';
  state.qrModalTab = next;
  if (els.tabQrCamera) {
    els.tabQrCamera.classList.toggle('is-active', next === 'camera');
    els.tabQrCamera.setAttribute('aria-selected', String(next === 'camera'));
  }
  if (els.tabQrImage) {
    els.tabQrImage.classList.toggle('is-active', next === 'image');
    els.tabQrImage.setAttribute('aria-selected', String(next === 'image'));
  }
  if (els.qrPanelCamera) els.qrPanelCamera.classList.toggle('hidden', next !== 'camera');
  if (els.qrPanelImage) els.qrPanelImage.classList.toggle('hidden', next !== 'image');
  if (els.qrScanError) els.qrScanError.classList.add('hidden');

  if (next === 'camera') {
    startQrCamera();
  } else {
    stopQrCamera();
  }
}

async function startQrCamera() {
  stopQrCamera();
  if (!els.qrCameraVideo || !els.qrCameraOverlay) return;

  els.qrCameraOverlay.classList.remove('hidden');
  els.qrCameraOverlayMsg.textContent = 'Meminta akses kamera...';
  if (els.qrCameraStatus) els.qrCameraStatus.textContent = 'Menyiapkan kamera...';

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    els.qrCameraOverlayMsg.textContent = 'Kamera tidak didukung di browser ini. Silakan gunakan tab Upload / Tempel Gambar.';
    if (els.qrCameraStatus) els.qrCameraStatus.textContent = 'Kamera tidak tersedia';
    return;
  }

  try {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: state.qrFacingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }

    if (els.twofaQrModal.classList.contains('hidden') || state.qrModalTab !== 'camera') {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    state.qrStream = stream;
    els.qrCameraVideo.srcObject = stream;
    await els.qrCameraVideo.play();
    els.qrCameraOverlay.classList.add('hidden');
    if (els.qrCameraStatus) els.qrCameraStatus.textContent = 'Arahkan kamera ke QR Code 2FA...';

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      if (els.btnQrSwitchCamera) els.btnQrSwitchCamera.classList.toggle('hidden', cams.length < 2);
    } catch {}

    if (!('BarcodeDetector' in window)) {
      loadJsQrLibrary().catch(() => {});
    }

    let lastScanTs = 0;
    const scanLoop = async (ts) => {
      if (!state.qrStream || state.qrModalTab !== 'camera' || els.twofaQrModal.classList.contains('hidden')) return;
      if (ts - lastScanTs >= 240 && !state.qrBusy && els.qrCameraVideo.readyState >= 2) {
        lastScanTs = ts;
        state.qrBusy = true;
        try {
          const decoded = await decodeQrFromVideoOrImage(
            els.qrCameraVideo,
            els.qrCameraVideo.videoWidth,
            els.qrCameraVideo.videoHeight
          );
          if (decoded) {
            const ok = await handleQrDecodedText(decoded);
            if (ok) {
              state.qrBusy = false;
              return;
            }
          }
        } finally {
          state.qrBusy = false;
        }
      }
      state.qrScanRaf = requestAnimationFrame(scanLoop);
    };
    state.qrScanRaf = requestAnimationFrame(scanLoop);
  } catch (err) {
    const msg =
      err?.name === 'NotAllowedError'
        ? 'Izin kamera ditolak. Izinkan akses kamera di browser atau gunakan Upload / Tempel Gambar.'
        : 'Kamera tidak ditemukan pada perangkat ini. Gunakan tab Upload / Tempel Gambar QR.';
    els.qrCameraOverlayMsg.textContent = msg;
    els.qrCameraOverlay.classList.remove('hidden');
    if (els.qrCameraStatus) els.qrCameraStatus.textContent = 'Kamera tidak aktif';
  }
}

async function handleQrDecodedText(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return false;
  if (els.qrScanError) els.qrScanError.classList.add('hidden');

  if (/^otpauth-migration:\/\//i.test(clean)) {
    const accounts = decodeGoogleAuthMigration(clean);
    if (!accounts.length) {
      if (els.qrScanError) {
        els.qrScanError.textContent = 'QR Google Authenticator Export tidak dapat dibaca atau tidak berisi akun TOTP.';
        els.qrScanError.classList.remove('hidden');
      }
      return false;
    }
    stopQrCamera();
    if (accounts.length === 1) {
      const a = accounts[0];
      els.input2faLabel.value = a.label;
      els.input2faSecret.value = a.secret;
      closeTwoFaQrModal();
      await activateTwoFaEntry(a);
      showToast(`QR Google Authenticator "${a.label}" berhasil dipindai!`, 'success');
      return true;
    }
    state.qrMigrationAccounts = accounts;
    if (els.qrMigrationResult && els.qrMigrationList && els.qrMigrationTitle) {
      els.qrMigrationTitle.textContent = `Ditemukan ${accounts.length} akun 2FA dari Google Authenticator`;
      els.qrMigrationList.innerHTML = accounts
        .map(
          (a, i) => `
            <div class="qr-migration-item">
              <span><strong>${escapeHtml(a.label)}</strong> · <code class="mono">${escapeHtml(maskSecretHint(a.secret))}</code></span>
              <button type="button" class="btn btn-soft btn-sm" data-qr-pick-idx="${i}">Pakai</button>
            </div>
          `
        )
        .join('');
      els.qrMigrationResult.classList.remove('hidden');
    }
    return true;
  }

  const parsed = parseClientTotpInput(clean, els.input2faLabel?.value || '');
  if (!parsed.valid) {
    if (els.qrScanError) {
      els.qrScanError.textContent = `QR terbaca, tetapi bukan kode setup 2FA (otpauth:// atau Base32): ${parsed.error}`;
      els.qrScanError.classList.remove('hidden');
    }
    return false;
  }

  stopQrCamera();
  els.input2faLabel.value = parsed.label || els.input2faLabel.value || '';
  els.input2faSecret.value = parsed.secret;
  els.twofaError?.classList.add('hidden');
  closeTwoFaQrModal();
  await activateTwoFaEntry(parsed);
  spawnSkySparkles(els.btn2faScanQr, 6, 'sky');
  showToast(`QR 2FA "${parsed.label || 'Akun 2FA'}" berhasil dipindai! Klik Simpan jika ingin menyimpannya.`, 'success');
  return true;
}

async function handleQrImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    if (els.qrScanError) {
      els.qrScanError.textContent = 'File harus berupa gambar (PNG, JPG, WebP, dll.).';
      els.qrScanError.classList.remove('hidden');
    }
    return;
  }
  if (els.qrScanError) els.qrScanError.classList.add('hidden');
  if (els.qrMigrationResult) els.qrMigrationResult.classList.add('hidden');

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
      img.src = url;
    });
    if (els.qrUploadPreviewImg && els.qrUploadPreview) {
      els.qrUploadPreviewImg.src = url;
      els.qrUploadPreview.classList.remove('hidden');
    }
    const decoded = await decodeQrFromVideoOrImage(img, img.naturalWidth, img.naturalHeight);
    if (!decoded) {
      if (els.qrScanError) {
        els.qrScanError.textContent = 'Tidak ditemukan QR Code yang jelas pada gambar tersebut. Pastikan QR tidak terpotong atau buram.';
        els.qrScanError.classList.remove('hidden');
      }
      return;
    }
    await handleQrDecodedText(decoded);
  } catch (err) {
    if (els.qrScanError) {
      els.qrScanError.textContent = err.message || 'Gagal membaca gambar QR.';
      els.qrScanError.classList.remove('hidden');
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
}

async function importAllQrMigrationAccounts() {
  const list = state.qrMigrationAccounts || [];
  if (!list.length) return;
  const saveToCloud = state.userAuthenticated && state.twoFaSaveScope !== 'local';
  try {
    if (saveToCloud) {
      await migrateLocalKeysToCloud(list, { silentToast: true });
      showToast(`${list.length} akun 2FA berhasil diimpor ke Semua Perangkat!`, 'success');
    } else {
      for (const a of list) {
        const clean = cleanBase32Client(a.secret);
        if (!state.twoFaSaved.some((k) => cleanBase32Client(k.secret) === clean)) {
          state.twoFaSaved.unshift({
            id: `2fa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            label: a.label,
            secret: a.secret,
            digits: a.digits || 6,
            period: a.period || 30,
            algorithm: a.algorithm || 'SHA-1',
            createdAt: Date.now(),
          });
        }
      }
      persistSavedTwoFa();
      await renderSavedTwoFaList();
      showToast(`${list.length} akun 2FA berhasil disimpan ke perangkat ini!`, 'success');
    }
    await activateTwoFaEntry(list[0]);
    closeTwoFaQrModal();
  } catch (err) {
    showToast(`Gagal mengimpor akun 2FA: ${err.message}`, 'error');
  }
}

function openTwoFaQrModal(initialTab = 'camera') {
  if (!els.twofaQrModal) return;
  state.lastFocusedBeforeModal = document.activeElement;
  state.qrMigrationAccounts = [];
  if (els.qrMigrationResult) els.qrMigrationResult.classList.add('hidden');
  if (els.qrUploadPreview) els.qrUploadPreview.classList.add('hidden');
  if (els.qrScanError) els.qrScanError.classList.add('hidden');
  els.twofaQrModal.classList.remove('hidden');
  setQrModalTab(initialTab);
}

function closeTwoFaQrModal() {
  stopQrCamera();
  if (els.twofaQrModal) els.twofaQrModal.classList.add('hidden');
  if (els.inputQrFile) els.inputQrFile.value = '';
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

/* =========================================================
 * ADMIN SUBSCRIPTIONS, ORDER APPROVAL, USER PLANS & QRIS CONFIG
 * ========================================================= */
async function loadAdminSubscriptions({ silent = false } = {}) {
  if (!state.adminAuthenticated) return;
  try {
    const res = await apiFetch('/api/admin/subscriptions', { admin: true });
    state.adminOrders = res.orders || [];
    state.adminUsers = res.users || [];
    state.adminSubStats = res.stats || null;
    if (res.qrisConfig) {
      state.qrisConfig = res.qrisConfig;
      state.adminQrisDraft = { ...res.qrisConfig };
    }
    renderAdminSubscriptions();
  } catch (err) {
    if (err.status === 401) handleAdminSessionExpired();
    else if (!silent) showToast(`Gagal memuat data langganan: ${err.message}`, 'error');
  }
}

function syncAdminQrisFormUI() {
  const d = state.adminQrisDraft || state.qrisConfig;
  if (!d) return;
  if (els.adminQrisPremiumPreview) els.adminQrisPremiumPreview.src = d.premiumQrisUrl || '/assets/qris-amc.png';
  if (els.adminQrisUltraPreview) els.adminQrisUltraPreview.src = d.ultraQrisUrl || '/assets/qris-amc.png';
  if (els.checkQrisPremiumExact) els.checkQrisPremiumExact.checked = Boolean(d.premiumQrisIsExact);
  if (els.checkQrisUltraExact) els.checkQrisUltraExact.checked = Boolean(d.ultraQrisIsExact);
  if (els.inputAdminWaCs) els.inputAdminWaCs.value = d.waCs || '6285117120101';

  if (els.adminQrisPremiumBadge) {
    const isCustom = d.premiumQrisUrl && d.premiumQrisUrl !== '/assets/qris-amc.png';
    els.adminQrisPremiumBadge.textContent = isCustom
      ? d.premiumQrisIsExact
        ? 'QRIS Khusus 49k (Otomatis)'
        : 'QRIS Khusus Terpasang'
      : 'QRIS Default AMC';
    els.adminQrisPremiumBadge.className = `badge ${isCustom ? 'badge-otp' : 'badge-brand'}`;
  }
  if (els.adminQrisUltraBadge) {
    const isCustom = d.ultraQrisUrl && d.ultraQrisUrl !== '/assets/qris-amc.png';
    els.adminQrisUltraBadge.textContent = isCustom
      ? d.ultraQrisIsExact
        ? 'QRIS Khusus 499k (Otomatis)'
        : 'QRIS Khusus Terpasang'
      : 'QRIS Default AMC';
    els.adminQrisUltraBadge.className = `badge ${isCustom ? 'badge-otp' : 'badge-brand'}`;
  }
}

function renderAdminSubscriptions() {
  const st = state.adminSubStats || {};
  if (els.adminStatPendingOrders) els.adminStatPendingOrders.textContent = String(st.pendingOrders || 0);
  if (els.adminStatTotalUsers) els.adminStatTotalUsers.textContent = String(st.totalUsers || 0);
  if (els.adminStatPremiumUsers) els.adminStatPremiumUsers.textContent = String(st.premiumUsers || 0);
  if (els.adminStatUltraUsers) els.adminStatUltraUsers.textContent = String(st.ultraUsers || 0);
  if (els.adminSideOrders) els.adminSideOrders.textContent = String(st.pendingOrders || 0);

  if (els.adminOrdersTbody) {
    if (!state.adminOrders.length) {
      els.adminOrdersTbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Belum ada pesanan langganan masuk.</td></tr>';
    } else {
      els.adminOrdersTbody.innerHTML = state.adminOrders
        .map((o) => {
          const meta = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.pending;
          const canAct = o.status === 'pending' || o.status === 'waiting_confirmation';
          const modeTxt = o.customDomainMode === 'own_domain' ? 'Domain Sendiri' : 'Bantu Beli & Setup';
          return `
            <tr>
              <td>
                <strong class="mono">${escapeHtml(o.invoiceCode)}</strong>
                <div class="field-hint" style="margin:2px 0 0;">${formatRelativeTime(o.createdAt)}</div>
              </td>
              <td>
                <strong class="mono">@${escapeHtml(o.username)}</strong>
                ${o.whatsapp ? `<div class="field-hint" style="margin:2px 0 0;">WA: ${escapeHtml(o.whatsapp)}</div>` : ''}
              </td>
              <td>
                <span class="plan-pill is-${o.planCode}">${escapeHtml(o.planCode === 'ultra' ? 'ULTRA' : 'PREMIUM')}</span>
                <div class="mono" style="font-weight:800;margin-top:3px;">${formatRupiah(o.amountIdr)}</div>
              </td>
              <td style="min-width:190px;">
                ${
                  o.customDomain
                    ? `<div class="mono" style="font-weight:800;">${escapeHtml(o.customDomain)}</div><div class="field-hint" style="margin:2px 0 0;">${modeTxt}</div>`
                    : '<span style="color:var(--text-muted);">Semua domain web</span>'
                }
                ${o.paymentNote ? `<div class="field-hint" style="margin:3px 0 0;color:var(--otp-text);">Bayar: ${escapeHtml(o.paymentNote)}</div>` : ''}
                ${o.notes ? `<div class="field-hint" style="margin:2px 0 0;">Note: ${escapeHtml(o.notes)}</div>` : ''}
              </td>
              <td><span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span></td>
              <td style="text-align:right;white-space:nowrap;">
                <div class="table-actions">
                  ${
                    canAct
                      ? `<button type="button" class="btn btn-primary btn-sm" data-admin-order-approve="${escapeHtml(o.id)}" data-admin-order-domain="${escapeHtml(o.customDomain || '')}" data-admin-order-plan="${escapeHtml(o.planCode)}" data-admin-order-user="${escapeHtml(o.username)}">Approve &amp; Aktifkan</button>
                         <button type="button" class="btn btn-sm btn-danger-outline" data-admin-order-reject="${escapeHtml(o.id)}">Tolak</button>`
                      : '<span style="font-size:0.76rem;color:var(--text-muted);">Selesai</span>'
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }
  }

  if (els.adminUsersTbody) {
    if (!state.adminUsers.length) {
      els.adminUsersTbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Belum ada akun publik terdaftar.</td></tr>';
    } else {
      els.adminUsersTbody.innerHTML = state.adminUsers
        .map((u) => {
          const plan = u.plan || 'free';
          const quotaTxt = plan === 'free' ? `${u.monthlyUsed || 0} / 10 bln ini` : `${u.monthlyUsed || 0} (Unlimited)`;
          const domsTxt = u.customDomains?.length
            ? u.customDomains.map((d) => `<code class="mono">${escapeHtml(d)}</code>`).join(', ')
            : '<span style="color:var(--text-muted);">-</span>';
          return `
            <tr>
              <td>
                <strong>${escapeHtml(u.displayName || u.username)}</strong>
                <div class="field-hint mono" style="margin:2px 0 0;">@${escapeHtml(u.username)} · ${u.mailboxCount || 0} email</div>
              </td>
              <td>
                <span class="plan-pill is-${plan}">${plan === 'ultra' ? 'ULTRA' : plan === 'premium' ? 'PREMIUM' : 'FREE'}</span>
                ${u.planExpiresAt ? `<div class="field-hint" style="margin:2px 0 0;">s/d ${formatExpiryDateId(u.planExpiresAt)}</div>` : ''}
              </td>
              <td class="mono">${quotaTxt}</td>
              <td>${domsTxt}</td>
              <td style="text-align:right;white-space:nowrap;">
                <button type="button" class="btn btn-soft btn-sm" data-admin-edit-user-plan="${escapeHtml(u.id)}">Ubah Paket</button>
              </td>
            </tr>
          `;
        })
        .join('');
    }
  }

  syncAdminQrisFormUI();
}

async function handleApproveAdminOrder(btn) {
  const orderId = btn.dataset.adminOrderApprove;
  const planCode = btn.dataset.adminOrderPlan;
  const username = btn.dataset.adminOrderUser;
  const requestedDomain = btn.dataset.adminOrderDomain || '';

  const ok = await amcConfirm({
    title: 'Approve & Aktifkan Paket?',
    message:
      planCode === 'ultra'
        ? `Akun @${username} akan langsung di-upgrade ke Ultra Custom Domain (1 tahun) dan domain "${requestedDomain}" akan langsung terdaftar aktif & eksklusif untuk akun ini.`
        : `Akun @${username} akan langsung di-upgrade ke AMC Mail Premium (30 hari, unlimited email & semua domain).`,
    confirmText: 'Ya, Aktifkan Paket',
    cancelText: 'Batal',
    danger: false,
  });
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST',
      admin: true,
      body: JSON.stringify({ customDomain: requestedDomain }),
    });
    state.adminOrders = res.orders || [];
    state.adminUsers = res.users || [];
    state.adminSubStats = res.stats || null;
    renderAdminSubscriptions();
    await Promise.all([loadAdminDomains(), refreshPublicDomains()]);
    showToast(
      `Pesanan disetujui! Paket @${username} aktif${res.assignedDomain ? ` + domain ${res.assignedDomain}` : ''}.`,
      'success'
    );
  } catch (err) {
    showToast(`Gagal approve pesanan: ${err.message}`, 'error');
  }
}

async function handleRejectAdminOrder(orderId) {
  const ok = await amcConfirm({
    title: 'Tolak Pesanan Ini?',
    message: 'Status pesanan akan diubah menjadi Ditolak.',
    confirmText: 'Tolak Pesanan',
    cancelText: 'Batal',
  });
  if (!ok) return;
  try {
    const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/reject`, {
      method: 'POST',
      admin: true,
      body: JSON.stringify({ adminNote: 'Pembayaran belum ditemukan / dibatalkan Admin.' }),
    });
    state.adminOrders = res.orders || [];
    state.adminUsers = res.users || [];
    state.adminSubStats = res.stats || null;
    renderAdminSubscriptions();
    showToast('Pesanan ditolak.');
  } catch (err) {
    showToast(`Gagal menolak pesanan: ${err.message}`, 'error');
  }
}

function openAdminUserPlanModal(userId) {
  const user = (state.adminUsers || []).find((u) => u.id === userId);
  if (!user || !els.adminUserPlanModal) return;
  state.lastFocusedBeforeModal = document.activeElement;
  els.inputAdminPlanUserid.value = user.id;
  els.adminPlanUserCaption.textContent = `Atur paket langganan untuk @${user.username} (${user.displayName || user.username}).`;
  els.selectAdminUserPlan.value = user.plan || 'free';
  els.inputAdminPlanDays.value = user.plan === 'ultra' ? '365' : '30';
  els.inputAdminPlanDomain.value = (user.customDomains || [])[0] || '';
  els.adminUserPlanError.classList.add('hidden');
  syncAdminUserPlanModalFields();
  els.adminUserPlanModal.classList.remove('hidden');
}

function closeAdminUserPlanModal() {
  if (els.adminUserPlanModal) els.adminUserPlanModal.classList.add('hidden');
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

function syncAdminUserPlanModalFields() {
  const p = els.selectAdminUserPlan?.value || 'free';
  if (els.fieldAdminPlanDays) els.fieldAdminPlanDays.classList.toggle('hidden', p === 'free');
  if (els.fieldAdminPlanDomain) els.fieldAdminPlanDomain.classList.toggle('hidden', p !== 'ultra');
  if (els.inputAdminPlanDays) {
    if (p === 'ultra' && Number(els.inputAdminPlanDays.value) < 60) els.inputAdminPlanDays.value = '365';
    else if (p === 'premium' && Number(els.inputAdminPlanDays.value) > 90) els.inputAdminPlanDays.value = '30';
  }
}

async function submitAdminUserPlan(e) {
  e.preventDefault();
  const userId = els.inputAdminPlanUserid.value;
  const plan = els.selectAdminUserPlan.value;
  const durationDays = Number(els.inputAdminPlanDays.value || (plan === 'ultra' ? 365 : 30));
  const customDomain = String(els.inputAdminPlanDomain.value || '').trim().toLowerCase();
  els.adminUserPlanError.classList.add('hidden');

  try {
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
      method: 'PATCH',
      admin: true,
      body: JSON.stringify({ plan, durationDays, customDomain }),
    });
    state.adminOrders = res.orders || [];
    state.adminUsers = res.users || [];
    state.adminSubStats = res.stats || null;
    closeAdminUserPlanModal();
    renderAdminSubscriptions();
    await Promise.all([loadAdminDomains(), refreshPublicDomains()]);
    showToast('Paket pengguna berhasil diperbarui!', 'success');
  } catch (err) {
    els.adminUserPlanError.textContent = err.message;
    els.adminUserPlanError.classList.remove('hidden');
  }
}

async function compressQrisImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('File gambar QRIS tidak valid.'));
      img.src = url;
    });
    const maxDim = 760;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL('image/webp', 0.88);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 600000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function submitAdminQrisForm(e) {
  e.preventDefault();
  if (els.btnAdminSaveQris) {
    els.btnAdminSaveQris.disabled = true;
    els.btnAdminSaveQris.textContent = 'Menyimpan...';
  }
  try {
    const payload = {
      premiumQrisUrl: state.adminQrisDraft.premiumQrisUrl || '/assets/qris-amc.png',
      premiumQrisIsExact: Boolean(els.checkQrisPremiumExact?.checked),
      ultraQrisUrl: state.adminQrisDraft.ultraQrisUrl || '/assets/qris-amc.png',
      ultraQrisIsExact: Boolean(els.checkQrisUltraExact?.checked),
      waCs: String(els.inputAdminWaCs?.value || '6285117120101').trim(),
    };
    const res = await apiFetch('/api/admin/qris-config', {
      method: 'PATCH',
      admin: true,
      body: JSON.stringify(payload),
    });
    state.qrisConfig = res.qrisConfig;
    state.adminQrisDraft = { ...res.qrisConfig };
    syncAdminQrisFormUI();
    renderPaymentPanel();
    showToast('Pengaturan QRIS otomatis & WhatsApp CS disimpan!', 'success');
  } catch (err) {
    showToast(`Gagal menyimpan QRIS: ${err.message}`, 'error');
  } finally {
    if (els.btnAdminSaveQris) {
      els.btnAdminSaveQris.disabled = false;
      els.btnAdminSaveQris.textContent = 'Simpan Pengaturan QRIS';
    }
  }
}

async function loadAdminMailboxes() {
  try {
    const params = new URLSearchParams({
      domain: els.adminMailboxFilterDomain.value || 'all',
    });
    if (els.adminMailboxFilterSearch.value.trim()) {
      params.set('q', els.adminMailboxFilterSearch.value.trim());
    }
    const res = await apiFetch(`/api/admin/mailboxes?${params.toString()}`, { admin: true });
    state.adminMailboxes = res.mailboxes || [];
    state.adminMailboxAddressSet = new Set(state.adminMailboxes.map((m) => m.address));
    renderAdminMailboxesTable();
    if (state.adminSelectedDetail) {
      renderAdminCatchallReader();
    }
  } catch (err) {
    if (err.status === 401) handleAdminSessionExpired();
    else showToast(`Gagal memuat daftar email: ${err.message}`, 'error');
  }
}

function renderAdminSimRecipients() {
  const sel = els.inputAdminSimTo;
  if (!sel || sel.tagName !== 'SELECT') return;
  const prev = sel.value;
  const active = state.adminMailboxes.filter((m) => m.status === 'active');
  if (!active.length) {
    sel.innerHTML = '<option value="">Belum ada email aktif</option>';
  } else {
    sel.innerHTML = active
      .map((m) => `<option value="${escapeHtml(m.address)}">${escapeHtml(m.address)}</option>`)
      .join('');
    if (prev && active.some((m) => m.address === prev)) sel.value = prev;
  }
  sel.disabled = !active.length;
  syncCustomDropdowns(sel.parentElement);
}

function renderAdminMailboxesTable() {
  renderAdminSimRecipients();
  renderComposeFromMailboxes();
  if (state.adminMailboxes.length === 0) {
    els.adminMailboxesTbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted);">Belum ada alamat email terdaftar. Buat alamat email baru di formulir atas.</td></tr>';
    return;
  }

  els.adminMailboxesTbody.innerHTML = state.adminMailboxes
    .map((mb) => {
      return `
        <tr>
          <td style="min-width:168px;">
            <div class="mono" style="font-weight:700;white-space:nowrap;">${escapeHtml(mb.address)}</div>
            <div style="font-size:0.74rem;color:var(--text-muted);white-space:nowrap;">Dibuat ${escapeHtml(formatRelativeTime(mb.createdAt))}</div>
          </td>
          <td>
            <select class="select-input table-control" style="min-width:96px;" data-dd-kind="status" data-dd-title="Status Email" data-mailbox-status-id="${mb.id}">
              <option value="active" ${mb.status === 'active' ? 'selected' : ''}>Aktif</option>
              <option value="disabled" ${mb.status === 'disabled' ? 'selected' : ''}>Nonaktif</option>
            </select>
          </td>
          <td class="mono" style="white-space:nowrap;">
            ${mb.totalEmails} pesan
          </td>
          <td>
            <input type="text" class="text-input table-control" style="min-width:136px;max-width:210px;" value="${escapeHtml(mb.label)}" placeholder="Keterangan..." data-mailbox-label-id="${mb.id}">
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <div class="table-actions">
              <button type="button" class="btn btn-sm btn-primary" data-mailbox-open="${escapeHtml(mb.address)}">Buka Inbox</button>
              ${
                mb.status === 'active'
                  ? `<button type="button" class="btn btn-sm btn-soft" data-mailbox-compose="${escapeHtml(mb.address)}">Kirim</button>`
                  : ''
              }
              <button type="button" class="btn btn-sm btn-copy-anim" data-mailbox-copy-addr="${escapeHtml(mb.address)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Salin</span></button>
              <button type="button" class="btn btn-sm btn-soft btn-copy-anim" data-mailbox-copy-link="${escapeHtml(mb.address)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Salin Link</span></button>
              <button type="button" class="btn btn-sm btn-danger-outline" data-mailbox-delete="${mb.id}" data-mailbox-addr="${escapeHtml(mb.address)}">${TRASH_SVG}<span>Hapus</span></button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  syncCustomDropdowns(els.adminMailboxesTbody);
}

async function loadAdminDomains() {
  try {
    const res = await apiFetch('/api/admin/domains', { admin: true });
    state.adminDomains = res.domains || [];
    renderAdminDomainsTable();
    syncAdminDomainDropdowns();
  } catch (err) {
    if (err.status === 401) handleAdminSessionExpired();
    else showToast(`Gagal memuat domain Admin: ${err.message}`, 'error');
  }
}

function syncAdminDomainDropdowns() {
  const prevMonitor = els.adminFilterDomain.value;
  const prevMbFilter = els.adminMailboxFilterDomain.value;
  const prevSentFilter = els.adminSentFilterDomain?.value || 'all';
  const prevQuick = els.selectQuickDomain.value;
  const prevBulk = els.selectNewMailboxDomain.value;
  const prevComposeDom = els.selectComposeFromDomain?.value || '';

  const optsHtml =
    '<option value="all">Semua Domain</option>' +
    state.adminDomains.map((d) => `<option value="${escapeHtml(d.domain)}">${escapeHtml(d.domain)} (${escapeHtml(d.status)})</option>`).join('');

  els.adminFilterDomain.innerHTML = optsHtml;
  els.adminMailboxFilterDomain.innerHTML = optsHtml;
  if (els.adminSentFilterDomain) els.adminSentFilterDomain.innerHTML = optsHtml;

  if (prevMonitor && els.adminFilterDomain.querySelector(`option[value="${CSS.escape(prevMonitor)}"]`)) {
    els.adminFilterDomain.value = prevMonitor;
  }
  if (prevMbFilter && els.adminMailboxFilterDomain.querySelector(`option[value="${CSS.escape(prevMbFilter)}"]`)) {
    els.adminMailboxFilterDomain.value = prevMbFilter;
  }
  if (els.adminSentFilterDomain && prevSentFilter && els.adminSentFilterDomain.querySelector(`option[value="${CSS.escape(prevSentFilter)}"]`)) {
    els.adminSentFilterDomain.value = prevSentFilter;
  }

  const usableDomains = state.adminDomains.filter((d) => d.status !== 'disabled');
  const creatorOpts = usableDomains
    .map((d) => `<option value="${escapeHtml(d.domain)}">${escapeHtml(d.domain)}${d.isDefault ? ' (Default)' : ''}</option>`)
    .join('');

  els.selectQuickDomain.innerHTML = creatorOpts;
  els.selectNewMailboxDomain.innerHTML = creatorOpts;
  if (els.selectComposeFromDomain) els.selectComposeFromDomain.innerHTML = creatorOpts;

  if (prevQuick && usableDomains.some((d) => d.domain === prevQuick)) {
    els.selectQuickDomain.value = prevQuick;
  }
  if (prevBulk && usableDomains.some((d) => d.domain === prevBulk)) {
    els.selectNewMailboxDomain.value = prevBulk;
  }
  if (els.selectComposeFromDomain && prevComposeDom && usableDomains.some((d) => d.domain === prevComposeDom)) {
    els.selectComposeFromDomain.value = prevComposeDom;
  }

  syncCustomDropdown(els.adminFilterDomain);
  syncCustomDropdown(els.adminMailboxFilterDomain);
  if (els.adminSentFilterDomain) syncCustomDropdown(els.adminSentFilterDomain);
  syncCustomDropdown(els.selectQuickDomain);
  syncCustomDropdown(els.selectNewMailboxDomain);
  if (els.selectComposeFromDomain) syncCustomDropdown(els.selectComposeFromDomain);
}

function renderAdminDomainsTable() {
  els.adminDomainsTbody.innerHTML = state.adminDomains
    .map((d) => {
      const mxBadge = d.mxVerified
        ? '<span class="badge badge-otp">Terkoneksi</span>'
        : '<span class="badge badge-neutral">Menunggu MX</span>';
      const defaultBadge = d.isDefault ? '<span class="badge badge-brand">Default</span>' : '';
      const tierCell =
        d.tier === 'custom'
          ? `<div style="display:flex;flex-direction:column;gap:3px;">
               <span class="plan-pill is-custom">CUSTOM</span>
               ${d.ownerUsername ? `<span class="field-hint mono" style="margin:0;">@${escapeHtml(d.ownerUsername)}</span>` : ''}
             </div>`
          : `<select class="select-input table-control" style="min-width:126px;" data-dd-kind="type" data-dd-title="Paket Domain" data-domain-tier-id="${d.id}">
               <option value="free" ${d.tier === 'free' ? 'selected' : ''}>Gratis (Free)</option>
               <option value="premium" ${d.tier !== 'free' ? 'selected' : ''}>Premium+</option>
             </select>`;

      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong class="mono">${escapeHtml(d.domain)}</strong>
              ${defaultBadge}
              ${mxBadge}
            </div>
          </td>
          <td>${tierCell}</td>
          <td>
            <select class="select-input table-control" style="min-width:120px;" data-dd-kind="status" data-dd-title="Status Domain" data-domain-status-id="${d.id}">
              <option value="active" ${d.status === 'active' ? 'selected' : ''}>Aktif</option>
              <option value="pending" ${d.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="disabled" ${d.status === 'disabled' ? 'selected' : ''}>Nonaktif</option>
            </select>
          </td>
          <td class="mono" style="white-space:nowrap;">
            ${d.totalEmails} pesan
          </td>
          <td style="min-width:210px;">
            <input type="text" class="text-input table-control" style="width:100%;min-width:170px;" value="${escapeHtml(d.notes)}" placeholder="Catatan..." data-domain-notes-id="${d.id}">
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <div class="table-actions">
              ${
                d.isDefault || d.status !== 'active'
                  ? ''
                  : `<button type="button" class="btn btn-sm btn-soft" data-domain-default="${d.id}">Jadikan Default</button>`
              }
              <button type="button" class="btn btn-sm btn-danger-outline" data-domain-delete="${d.id}" data-domain-name="${escapeHtml(d.domain)}">${TRASH_SVG}<span>Hapus</span></button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  syncCustomDropdowns(els.adminDomainsTbody);
}

/* =========================================================
 * ADMIN OUTBOUND EMAIL SENDING, PROVIDER CONFIG & SENT HISTORY
 * ========================================================= */
const PROVIDER_LABELS = {
  cloudflare: 'Cloudflare Email Service',
  brevo: 'Brevo API',
  resend: 'Resend API',
  smtp: 'SMTP Kustom',
  none: 'Belum Dikonfigurasi',
};

function formatProviderLabel(code) {
  return PROVIDER_LABELS[String(code || '').toLowerCase()] || String(code || 'Outbound');
}

function syncOutboundUiBadges() {
  const cfg = state.outboundConfig;
  if (!cfg) return;
  const eff = cfg.effectiveProvider || 'none';
  const ready = eff !== 'none';
  const label = ready ? `Aktif: ${formatProviderLabel(eff)}` : 'Provider belum diatur';

  if (els.composeProviderPill) {
    els.composeProviderPill.textContent = label;
    els.composeProviderPill.className = `badge ${ready ? 'badge-otp' : 'badge-neutral'}`;
  }
  if (els.outboundStatusBadge) {
    els.outboundStatusBadge.textContent = label;
    els.outboundStatusBadge.className = `badge ${ready ? 'badge-otp' : 'badge-neutral'}`;
  }
  if (els.outboundCfBindingBadge) {
    els.outboundCfBindingBadge.textContent = cfg.hasCloudflareBinding ? 'Binding EMAIL Aktif' : 'Binding Tidak Terdeteksi';
    els.outboundCfBindingBadge.className = `badge ${cfg.hasCloudflareBinding ? 'badge-otp' : 'badge-neutral'}`;
  }
}

function syncOutboundProviderPanels() {
  const selected = els.selectOutboundProvider?.value || 'auto';
  const showAll = selected === 'auto';
  if (els.outboundPanelCloudflare) {
    els.outboundPanelCloudflare.classList.toggle('hidden', !showAll && selected !== 'cloudflare');
  }
  if (els.outboundPanelBrevo) {
    els.outboundPanelBrevo.classList.toggle('hidden', !showAll && selected !== 'brevo');
  }
  if (els.outboundPanelResend) {
    els.outboundPanelResend.classList.toggle('hidden', !showAll && selected !== 'resend');
  }
  if (els.outboundPanelSmtp) {
    els.outboundPanelSmtp.classList.toggle('hidden', !showAll && selected !== 'smtp');
  }
}

function applyOutboundConfig(cfg) {
  if (!cfg) return;
  state.outboundConfig = cfg;

  if (els.selectOutboundProvider) {
    els.selectOutboundProvider.value = cfg.provider || 'auto';
    syncCustomDropdown(els.selectOutboundProvider);
  }
  if (els.inputOutboundFromName) {
    els.inputOutboundFromName.value = cfg.defaultFromName || '';
  }
  if (els.inputComposeFromName && !els.inputComposeFromName.value) {
    els.inputComposeFromName.value = cfg.defaultFromName || '';
  }
  if (els.inputComposeFromNameCustom && !els.inputComposeFromNameCustom.value) {
    els.inputComposeFromNameCustom.value = cfg.defaultFromName || '';
  }

  if (els.outboundBrevoStatus) {
    if (cfg.hasBrevoKey) {
      const src = cfg.brevoKeySource === 'env' ? 'Worker Secret' : 'Tersimpan';
      els.outboundBrevoStatus.textContent = `${src}: ${cfg.brevoKeyPreview || '••••••••'}`;
      els.outboundBrevoStatus.classList.add('is-set');
    } else {
      els.outboundBrevoStatus.textContent = 'Belum diisi';
      els.outboundBrevoStatus.classList.remove('is-set');
    }
  }
  if (els.btnClearBrevoKey) {
    els.btnClearBrevoKey.classList.toggle('hidden', cfg.brevoKeySource !== 'settings');
  }

  if (els.outboundResendStatus) {
    if (cfg.hasResendKey) {
      const src = cfg.resendKeySource === 'env' ? 'Worker Secret' : 'Tersimpan';
      els.outboundResendStatus.textContent = `${src}: ${cfg.resendKeyPreview || '••••••••'}`;
      els.outboundResendStatus.classList.add('is-set');
    } else {
      els.outboundResendStatus.textContent = 'Belum diisi';
      els.outboundResendStatus.classList.remove('is-set');
    }
  }
  if (els.btnClearResendKey) {
    els.btnClearResendKey.classList.toggle('hidden', cfg.resendKeySource !== 'settings');
  }

  if (els.inputOutboundSmtpHost) els.inputOutboundSmtpHost.value = cfg.smtpHost || '';
  if (els.inputOutboundSmtpPort) els.inputOutboundSmtpPort.value = String(cfg.smtpPort || 465);
  if (els.inputOutboundSmtpUser) els.inputOutboundSmtpUser.value = cfg.smtpUser || '';
  if (els.selectOutboundSmtpSecure) {
    els.selectOutboundSmtpSecure.value = cfg.smtpSecure || 'auto';
    syncCustomDropdown(els.selectOutboundSmtpSecure);
  }
  if (els.outboundSmtpStatus) {
    if (cfg.hasSmtpPass) {
      els.outboundSmtpStatus.textContent = cfg.smtpPassSource === 'env' ? 'Tersimpan (Worker Secret)' : 'Password tersimpan';
      els.outboundSmtpStatus.classList.add('is-set');
    } else {
      els.outboundSmtpStatus.textContent = 'Belum diisi';
      els.outboundSmtpStatus.classList.remove('is-set');
    }
  }
  if (els.btnClearSmtpPass) {
    els.btnClearSmtpPass.classList.toggle('hidden', cfg.smtpPassSource !== 'settings');
  }

  syncOutboundUiBadges();
  syncOutboundProviderPanels();
}

function renderComposeFromMailboxes() {
  const sel = els.selectComposeFromMailbox;
  if (!sel) return;
  const prev = sel.value;
  const active = state.adminMailboxes.filter((m) => m.status === 'active');
  if (active.length === 0) {
    sel.innerHTML = '<option value="">Belum ada email aktif — gunakan Username @ Domain</option>';
    sel.disabled = true;
    if (state.composeFromMode === 'mailbox') {
      setComposeFromMode('custom');
    }
  } else {
    sel.innerHTML = active
      .map((m) => `<option value="${escapeHtml(m.address)}">${escapeHtml(m.address)}</option>`)
      .join('');
    sel.disabled = false;
    if (prev && active.some((m) => m.address === prev)) {
      sel.value = prev;
    }
  }
  syncCustomDropdown(sel);
}

function setComposeFromMode(mode) {
  const next = mode === 'custom' ? 'custom' : 'mailbox';
  state.composeFromMode = next;
  document.querySelectorAll('[data-compose-from-mode]').forEach((btn) => {
    const active = btn.dataset.composeFromMode === next;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  if (els.composeFromMailboxWrap) els.composeFromMailboxWrap.classList.toggle('hidden', next !== 'mailbox');
  if (els.composeFromCustomWrap) els.composeFromCustomWrap.classList.toggle('hidden', next !== 'custom');
}

function setComposeBodyMode(mode) {
  const next = mode === 'html' ? 'html' : 'text';
  state.composeBodyMode = next;
  document.querySelectorAll('[data-compose-body-mode]').forEach((btn) => {
    const active = btn.dataset.composeBodyMode === next;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  if (els.btnComposePreviewHtml) {
    els.btnComposePreviewHtml.classList.toggle('hidden', next !== 'html');
  }
  if (els.inputComposeBody) {
    els.inputComposeBody.placeholder =
      next === 'html'
        ? '<h1>Halo!</h1>\n<p>Tulis kode HTML email Anda di sini...</p>'
        : 'Tulis isi pesan email Anda di sini...';
  }
  if (next !== 'html' && els.composeHtmlPreviewWrap) {
    els.composeHtmlPreviewWrap.classList.add('hidden');
  }
}

function updateComposeHtmlPreview() {
  if (!els.composeHtmlPreviewFrame || !els.inputComposeBody) return;
  const { srcdoc } = sanitizeEmailHtml(els.inputComposeBody.value || '<p>(Kosong)</p>', {
    allowExternalImages: true,
  });
  els.composeHtmlPreviewFrame.setAttribute('srcdoc', srcdoc);
}

function renderComposeAttachments() {
  const list = state.composeAttachments || [];
  if (!els.composeAttachmentsList) return;
  if (list.length === 0) {
    els.composeAttachmentsList.classList.add('hidden');
    els.composeAttachmentsList.innerHTML = '';
    if (els.composeAttHint) els.composeAttHint.textContent = 'Opsional · Maksimal 10 file, total 5 MB';
    return;
  }

  const totalBytes = list.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0);
  if (els.composeAttHint) {
    els.composeAttHint.textContent = `${list.length} file dipilih (${formatBytes(totalBytes)} / 5 MB)`;
  }
  els.composeAttachmentsList.classList.remove('hidden');
  els.composeAttachmentsList.innerHTML = list
    .map(
      (att, idx) => `
      <span class="compose-att-chip">
        <span class="compose-att-name" title="${escapeHtml(att.filename)}">${escapeHtml(att.filename)}</span>
        <span class="compose-att-size">${escapeHtml(formatBytes(att.sizeBytes))}</span>
        <button type="button" class="compose-att-remove" data-remove-att-idx="${idx}" aria-label="Hapus lampiran ${escapeHtml(att.filename)}">&times;</button>
      </span>`
    )
    .join('');
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(';base64,');
      resolve(idx >= 0 ? res.slice(idx + 8) : res);
    };
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function handleComposeFileSelection(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  let currentTotal = state.composeAttachments.reduce((s, a) => s + Number(a.sizeBytes || 0), 0);
  for (const file of files) {
    if (state.composeAttachments.length >= 10) {
      showToast('Maksimal 10 file lampiran per email.', 'error');
      break;
    }
    if (currentTotal + file.size > 5 * 1024 * 1024) {
      showToast(`File "${file.name}" melebihi total batas lampiran 5 MB.`, 'error');
      continue;
    }
    try {
      const contentBase64 = await readFileAsBase64(file);
      state.composeAttachments.push({
        filename: file.name || 'lampiran',
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        contentBase64,
      });
      currentTotal += file.size;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
  if (els.inputComposeFiles) els.inputComposeFiles.value = '';
  renderComposeAttachments();
}

function showComposeFeedback(variant, message, { showSettingsBtn = false } = {}) {
  if (!els.composeFeedback) return;
  if (!message) {
    els.composeFeedback.classList.add('hidden');
    els.composeFeedback.innerHTML = '';
    return;
  }
  els.composeFeedback.className = `compose-feedback ${variant === 'success' ? 'is-success' : 'is-error'}`;
  els.composeFeedback.innerHTML = `
    <span style="flex:1;min-width:200px;">${escapeHtml(message)}</span>
    ${showSettingsBtn ? '<button type="button" class="btn btn-sm btn-soft" data-admin-view="settings">Buka Pengaturan Kirim</button>' : ''}
  `;
  els.composeFeedback.classList.remove('hidden');
}

function clearComposeReplyContext() {
  state.composeReplyContext = null;
  if (els.composeReplyBanner) els.composeReplyBanner.classList.add('hidden');
}

function resetComposeForm({ keepSender = true } = {}) {
  if (!keepSender) {
    if (els.inputComposeFromUser) els.inputComposeFromUser.value = '';
  }
  if (els.inputComposeTo) els.inputComposeTo.value = '';
  if (els.inputComposeCc) els.inputComposeCc.value = '';
  if (els.inputComposeBcc) els.inputComposeBcc.value = '';
  if (els.inputComposeReplyto) els.inputComposeReplyto.value = '';
  if (els.inputComposeSubject) els.inputComposeSubject.value = '';
  if (els.inputComposeBody) els.inputComposeBody.value = '';
  if (els.checkComposeRegisterMb) els.checkComposeRegisterMb.checked = false;
  state.composeAttachments = [];
  renderComposeAttachments();
  clearComposeReplyContext();
  setComposeBodyMode('text');
  showComposeFeedback('', '');
  if (els.composeExtraFields) els.composeExtraFields.classList.add('hidden');
  if (els.btnComposeToggleExtra) els.btnComposeToggleExtra.setAttribute('aria-expanded', 'false');
}

function openComposeWithPrefill(opts = {}) {
  if (!state.adminAuthenticated) return;
  resetComposeForm({ keepSender: true });

  const fromAddr = String(opts.fromAddress || '').trim().toLowerCase();
  if (fromAddr && fromAddr.includes('@')) {
    const activeMatch = state.adminMailboxes.some((m) => m.address === fromAddr && m.status === 'active');
    if (activeMatch && els.selectComposeFromMailbox) {
      setComposeFromMode('mailbox');
      els.selectComposeFromMailbox.value = fromAddr;
      syncCustomDropdown(els.selectComposeFromMailbox);
    } else {
      const [u, d] = fromAddr.split('@');
      setComposeFromMode('custom');
      if (els.inputComposeFromUser) els.inputComposeFromUser.value = u || '';
      if (els.selectComposeFromDomain && d && els.selectComposeFromDomain.querySelector(`option[value="${CSS.escape(d)}"]`)) {
        els.selectComposeFromDomain.value = d;
        syncCustomDropdown(els.selectComposeFromDomain);
      }
    }
  }

  if (opts.fromName !== undefined) {
    if (els.inputComposeFromName) els.inputComposeFromName.value = opts.fromName;
    if (els.inputComposeFromNameCustom) els.inputComposeFromNameCustom.value = opts.fromName;
  }
  if (opts.to && els.inputComposeTo) els.inputComposeTo.value = Array.isArray(opts.to) ? opts.to.join(', ') : opts.to;
  if (opts.cc || opts.bcc || opts.replyTo) {
    if (els.composeExtraFields) els.composeExtraFields.classList.remove('hidden');
    if (els.btnComposeToggleExtra) els.btnComposeToggleExtra.setAttribute('aria-expanded', 'true');
    if (opts.cc && els.inputComposeCc) els.inputComposeCc.value = Array.isArray(opts.cc) ? opts.cc.join(', ') : opts.cc;
    if (opts.bcc && els.inputComposeBcc) els.inputComposeBcc.value = Array.isArray(opts.bcc) ? opts.bcc.join(', ') : opts.bcc;
    if (opts.replyTo && els.inputComposeReplyto) els.inputComposeReplyto.value = opts.replyTo;
  }
  if (opts.subject && els.inputComposeSubject) els.inputComposeSubject.value = opts.subject;
  if (opts.bodyMode === 'html') {
    setComposeBodyMode('html');
    if (els.inputComposeBody) els.inputComposeBody.value = opts.htmlBody || opts.textBody || '';
  } else {
    setComposeBodyMode('text');
    if (els.inputComposeBody) els.inputComposeBody.value = opts.textBody || '';
  }

  if (opts.replyContext) {
    state.composeReplyContext = opts.replyContext;
    if (els.composeReplyBanner && els.composeReplyInfo) {
      els.composeReplyInfo.textContent = `Membalas ke ${opts.to} · Subjek: ${opts.subject}`;
      els.composeReplyBanner.classList.remove('hidden');
    }
  }

  switchAdminView('compose');
  setTimeout(() => {
    if (opts.to && opts.subject && els.inputComposeBody) {
      els.inputComposeBody.focus();
      els.inputComposeBody.setSelectionRange(0, 0);
    } else if (els.inputComposeTo) {
      els.inputComposeTo.focus();
    }
  }, 60);
}

function openReplyToIncomingEmail(detail) {
  if (!detail) return;
  const senderAddr = (detail.fromAddress || detail.sender || '').trim();
  const replyToHeader = (detail.headers || []).find((h) => String(h.key || '').toLowerCase() === 'reply-to')?.value || '';
  const msgIdHeader = (detail.headers || []).find((h) => String(h.key || '').toLowerCase() === 'message-id')?.value || '';
  const refsHeader = (detail.headers || []).find((h) => String(h.key || '').toLowerCase() === 'references')?.value || '';

  const targetAddr = (replyToHeader.match(/<([^<>]+)>/)?.[1] || replyToHeader || senderAddr).trim();
  const rawSubj = String(detail.subject || '(Tanpa Subjek)').trim();
  const replySubject = /^re:/i.test(rawSubj) ? rawSubj : `Re: ${rawSubj}`;
  const quoted = String(detail.textBody || detail.snippet || '')
    .trim()
    .split('\n')
    .slice(0, 12)
    .map((line) => `> ${line}`)
    .join('\n');

  const bodyPrefill = `\n\n--- Pada ${formatFullDateTime(detail.receivedAt)}, ${senderAddr || 'Pengirim'} menulis: ---\n${quoted}`;

  openComposeWithPrefill({
    fromAddress: detail.recipient,
    to: targetAddr,
    subject: replySubject,
    bodyMode: 'text',
    textBody: bodyPrefill,
    replyContext: {
      inReplyTo: msgIdHeader.trim(),
      references: [refsHeader.trim(), msgIdHeader.trim()].filter(Boolean).join(' '),
      originalFrom: senderAddr,
      originalSubject: rawSubj,
    },
  });
}

async function loadAdminSentEmails({ silent = false } = {}) {
  try {
    const params = new URLSearchParams({
      domain: els.adminSentFilterDomain?.value || 'all',
      status: els.adminSentFilterStatus?.value || 'all',
      limit: '60',
    });
    if (els.adminSentFilterSearch?.value.trim()) {
      params.set('q', els.adminSentFilterSearch.value.trim());
    }
    const res = await apiFetch(`/api/admin/sent?${params.toString()}`, { admin: true });
    state.adminSentEmails = res.messages || [];
    renderAdminSentTable();
  } catch (err) {
    if (err.status === 401) handleAdminSessionExpired();
    else if (!silent) showToast(`Gagal memuat riwayat terkirim: ${err.message}`, 'error');
  }
}

function renderAdminSentTable() {
  if (!els.adminSentTbody) return;
  if (state.adminSentEmails.length === 0) {
    els.adminSentTbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted);">Belum ada riwayat email keluar. Tulis pesan pada formulir di atas untuk mengirim email pertama.</td></tr>';
    return;
  }

  els.adminSentTbody.innerHTML = state.adminSentEmails
    .map((item) => {
      const toDisplay = (item.to || []).join(', ');
      const statusBadge =
        item.status === 'sent'
          ? '<span class="badge badge-otp">Terkirim</span>'
          : '<span class="badge badge-hard">Gagal</span>';
      const provBadge = `<span class="badge badge-neutral">${escapeHtml(formatProviderLabel(item.provider))}</span>`;
      const attBadge =
        item.attachments && item.attachments.length > 0
          ? `<span class="badge badge-neutral">${item.attachments.length} lampiran</span>`
          : '';
      return `
        <tr>
          <td>
            <div class="sent-addr-stack">
              <span class="sent-from-line mono">Dari: ${escapeHtml(item.fromAddress)}</span>
              <span class="sent-to-line mono">Ke: ${escapeHtml(toDisplay || '-')}</span>
            </div>
          </td>
          <td>
            <div class="sent-subj-line">${escapeHtml(item.subject || '(Tanpa Subjek)')}</div>
            <div class="sent-snippet-line">${escapeHtml(item.snippet || '')}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px;">
              ${provBadge}
              ${attBadge}
            </div>
            ${item.status === 'failed' && item.errorMessage ? `<div class="sent-err-hint">${escapeHtml(item.errorMessage)}</div>` : ''}
          </td>
          <td>${statusBadge}</td>
          <td style="white-space:nowrap;font-size:0.78rem;color:var(--text-muted);">
            ${escapeHtml(formatRelativeTime(item.sentAt))}
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <div class="table-actions">
              <button type="button" class="btn btn-sm btn-primary" data-sent-view="${escapeHtml(item.id)}">Lihat</button>
              <button type="button" class="btn btn-sm btn-soft" data-sent-reuse="${escapeHtml(item.id)}">Kirim Ulang</button>
              <button type="button" class="btn btn-sm btn-danger-outline" data-sent-delete="${escapeHtml(item.id)}">${TRASH_SVG}<span>Hapus</span></button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function openSentDetailModal(sentId) {
  if (!els.sentDetailModal || !els.sentDetailBody) return;
  state.lastFocusedBeforeModal = document.activeElement;
  els.sentDetailModal.classList.remove('hidden');
  els.sentDetailBody.innerHTML = '<div class="state-panel"><h3>Memuat detail email...</h3></div>';

  try {
    const res = await apiFetch(`/api/admin/sent/${encodeURIComponent(sentId)}`, { admin: true });
    const item = res.email;
    if (els.sentDetailTitle) els.sentDetailTitle.textContent = item.subject || 'Detail Email Terkirim';

    const statusBadge =
      item.status === 'sent'
        ? '<span class="badge badge-otp">Terkirim</span>'
        : '<span class="badge badge-hard">Gagal</span>';

    const attList =
      item.attachments && item.attachments.length > 0
        ? `<div class="attachments-strip" style="margin-top:12px;">
             <div class="attachments-title">Lampiran (${item.attachments.length})</div>
             <div class="attachments-list">
               ${item.attachments
                 .map(
                   (a) =>
                     `<span class="attachment-pill"><span>${escapeHtml(a.filename)}</span><span class="attachment-size">${escapeHtml(formatBytes(a.sizeBytes))}</span></span>`
                 )
                 .join('')}
             </div>
           </div>`
        : '';

    let bodyMarkup = '';
    if (item.htmlBody) {
      const { srcdoc } = sanitizeEmailHtml(item.htmlBody, { allowExternalImages: true });
      bodyMarkup = `<iframe class="html-frame" style="min-height:240px;height:300px;" sandbox="allow-popups allow-popups-to-escape-sandbox" title="Isi email terkirim" srcdoc="${escapeHtml(srcdoc)}"></iframe>`;
    } else {
      bodyMarkup = `<pre class="plain-pre">${escapeHtml(item.textBody || '(Kosong)')}</pre>`;
    }

    els.sentDetailBody.innerHTML = `
      <div class="sent-detail-meta">
        <div class="meta-item">
          <span class="meta-label">Dari</span>
          <span class="meta-value mono">${escapeHtml(item.fromName ? `${item.fromName} <${item.fromAddress}>` : item.fromAddress)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Status &amp; Provider</span>
          <span class="meta-value" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            ${statusBadge}
            <span class="badge badge-brand">${escapeHtml(formatProviderLabel(item.provider))}</span>
          </span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Kepada (To)</span>
          <span class="meta-value mono">${escapeHtml((item.to || []).join(', ') || '-')}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Waktu Kirim</span>
          <span class="meta-value">${escapeHtml(formatFullDateTime(item.sentAt))}</span>
        </div>
        ${
          item.cc && item.cc.length
            ? `<div class="meta-item"><span class="meta-label">CC</span><span class="meta-value mono">${escapeHtml(item.cc.join(', '))}</span></div>`
            : ''
        }
        ${
          item.bcc && item.bcc.length
            ? `<div class="meta-item"><span class="meta-label">BCC</span><span class="meta-value mono">${escapeHtml(item.bcc.join(', '))}</span></div>`
            : ''
        }
        ${
          item.replyTo
            ? `<div class="meta-item"><span class="meta-label">Reply-To</span><span class="meta-value mono">${escapeHtml(item.replyTo)}</span></div>`
            : ''
        }
        ${
          item.providerMessageId
            ? `<div class="meta-item"><span class="meta-label">Message ID</span><span class="meta-value mono" style="font-size:0.76rem;overflow-wrap:anywhere;">${escapeHtml(item.providerMessageId)}</span></div>`
            : ''
        }
      </div>
      ${item.status === 'failed' && item.errorMessage ? `<div class="sent-detail-error"><strong>Alasan Gagal:</strong> ${escapeHtml(item.errorMessage)}</div>` : ''}
      ${bodyMarkup}
      ${attList}
      <div class="sent-detail-actions">
        <button type="button" class="btn btn-soft btn-sm" data-modal-sent-reuse="${escapeHtml(item.id)}">Muat ke Formulir Kirim</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-modal-sent-delete="${escapeHtml(item.id)}">${TRASH_SVG}<span>Hapus Riwayat</span></button>
      </div>
    `;
  } catch (err) {
    els.sentDetailBody.innerHTML = `<div class="state-panel"><h3 class="state-error-title">Gagal Memuat Detail</h3><p>${escapeHtml(err.message)}</p></div>`;
  }
}

function closeSentDetailModal() {
  if (!els.sentDetailModal) return;
  els.sentDetailModal.classList.add('hidden');
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

async function refreshPublicDomains() {
  const domRes = await apiFetch('/api/domains', { withOptionalUser: true, withOptionalAdmin: true });
  state.domains = domRes.domains || [];
  state.defaultDomain = domRes.defaultDomain;
  state.retentionHours = domRes.retentionHours;
  state.blockedUsernames = domRes.blockedUsernames || [];
  state.freeDomains = domRes.freeDomains || [];
  renderDomainControls();
  renderUserMailboxStrip();
  renderPricingPage();
}

function handleAdminSessionExpired() {
  state.adminToken = '';
  state.adminAuthenticated = false;
  try { sessionStorage.removeItem(STORAGE_KEYS.adminToken); } catch {}
  syncModeShell();
  openAdminLoginModal();
  showToast('Sesi Admin berakhir. Silakan masuk kembali.', 'error');
}

function logoutAdmin() {
  state.adminToken = '';
  state.adminAuthenticated = false;
  state.adminSelectedId = null;
  state.adminSelectedDetail = null;
  try { sessionStorage.removeItem(STORAGE_KEYS.adminToken); } catch {}
  syncModeShell();
  if (getActiveAddress()) fetchInbox({ silent: false });
  showToast('Anda keluar dari Workspace Admin.');
}

async function copyActiveEmailAction(e) {
  const full = getActiveAddress();
  if (!full) return;
  const triggerBtn = e?.currentTarget || els.btnCopyEmail;
  await copyText(full, `Disalin: ${full}`, triggerBtn);
}

async function handleCreateMailboxes(rawEntries, defaultDomain, label) {
  const res = await apiFetch('/api/admin/mailboxes', {
    method: 'POST',
    admin: true,
    body: JSON.stringify({
      addresses: rawEntries,
      defaultDomain,
      label,
    }),
  });
  state.adminMailboxes = res.mailboxes || [];
  state.adminMailboxAddressSet = new Set(state.adminMailboxes.map((m) => m.address));
  renderAdminMailboxesTable();
  await loadAdminStatsAndMessages();

  const parts = [];
  if (res.added?.length) parts.push(`${res.added.length} email dibuat`);
  if (res.skipped?.length) parts.push(`${res.skipped.length} sudah terdaftar`);
  if (res.invalid?.length) parts.push(`${res.invalid.length} tidak valid`);
  showToast(parts.join(', ') || 'Selesai memproses email.', res.added?.length ? 'success' : 'default');
  return res;
}

function bindEvents() {
  els.btnThemeToggle.addEventListener('click', toggleTheme);
  els.btnSidebarTheme.addEventListener('click', toggleTheme);
  els.btnSidebarCopy.addEventListener('click', copyActiveEmailAction);
  els.btnOpenAdmin.addEventListener('click', openAdminLoginModal);
  els.btnSidebarLogout.addEventListener('click', logoutAdmin);
  els.btnMobileLogout.addEventListener('click', logoutAdmin);

  // Global Sleepy-Blob tactile jelly ripple & button pop delegation
  document.addEventListener(
    'pointerdown',
    (e) => {
      const btn = e.target.closest('button:not(:disabled), .btn:not([aria-disabled="true"]), .header-order-link, .public-tool-link');
      if (!btn) return;
      if (btn.tagName === 'BUTTON') {
        lastClickedButton = btn;
      }
      if (
        prefersReducedMotion() ||
        btn.classList.contains('blob-toggle') ||
        btn.classList.contains('sidebar-theme-row') ||
        btn.classList.contains('message-open-btn') ||
        btn.classList.contains('amc-dd-option')
      ) {
        return;
      }
      if (
        btn.classList.contains('btn') ||
        btn.classList.contains('owner-login-icon') ||
        btn.classList.contains('header-order-link') ||
        btn.classList.contains('domain-card-btn') ||
        btn.classList.contains('ms-format-chip')
      ) {
        const rect = btn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ripple = document.createElement('span');
          ripple.className = 'amc-jelly-ripple';
          const size = Math.max(rect.width, rect.height) * 1.35;
          const rx = e.clientX ? e.clientX - rect.left : rect.width / 2;
          const ry = e.clientY ? e.clientY - rect.top : rect.height / 2;
          ripple.style.width = `${Math.round(size)}px`;
          ripple.style.height = `${Math.round(size)}px`;
          ripple.style.left = `${Math.round(rx - size / 2)}px`;
          ripple.style.top = `${Math.round(ry - size / 2)}px`;
          btn.appendChild(ripple);
          setTimeout(() => ripple.remove(), 560);
        }
      }
    },
    { passive: true }
  );

  document.addEventListener('click', (e) => {
    const btn = e.target.closest(
      '.btn:not(:disabled), .owner-login-icon, .domain-card-btn, .ms-format-chip, .reader-tab, .sidebar-link, .mobile-nav-item'
    );
    if (
      btn &&
      !btn.classList.contains('btn-copy-anim') &&
      !btn.classList.contains('btn-refresh-anim') &&
      !btn.classList.contains('is-copied') &&
      !btn.classList.contains('is-refreshing')
    ) {
      triggerClassAnim(btn, 'is-jelly-pop', 460);
    }
  });

  if (els.checkAutoRegister) {
    els.checkAutoRegister.addEventListener('change', () => {
      const miniSwitch = els.checkAutoRegister.parentElement?.querySelector('.blob-mini-switch');
      if (miniSwitch) {
        triggerClassAnim(miniSwitch, 'is-rolling', 620);
        if (els.checkAutoRegister.checked) {
          spawnSkySparkles(miniSwitch, 4, 'sky');
        }
      }
    });
  }

  if (els.checkComposeRegisterMb) {
    els.checkComposeRegisterMb.addEventListener('change', () => {
      const miniSwitch = els.checkComposeRegisterMb.parentElement?.querySelector('.blob-mini-switch');
      if (miniSwitch) {
        triggerClassAnim(miniSwitch, 'is-rolling', 620);
        if (els.checkComposeRegisterMb.checked) {
          spawnSkySparkles(miniSwitch, 4, 'sky');
        }
      }
    });
  }

  window.addEventListener('resize', () => {
    syncPublicNavBlob({ animate: false });
  });

  els.btnSidebarQuickCreate.addEventListener('click', () => {
    switchAdminView('mailboxes', { focusQuickInput: true });
  });

  if (els.btnSidebarQuickCompose) {
    els.btnSidebarQuickCompose.addEventListener('click', () => {
      switchAdminView('compose');
      setTimeout(() => els.inputComposeTo?.focus(), 40);
    });
  }

  document.addEventListener('click', (e) => {
    const publicNav = e.target.closest('[data-public-nav]');
    if (publicNav && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setPublicTool(publicNav.dataset.publicNav, { pushHistory: true });
      return;
    }

    const viewTrigger = e.target.closest('[data-admin-view]');
    if (viewTrigger && state.adminAuthenticated) {
      const targetView = viewTrigger.dataset.adminView;
      switchAdminView(targetView);
    }
  });

  window.addEventListener('popstate', () => {
    state.publicTool = resolveToolFromLocation();
    if (state.adminAuthenticated) {
      if (state.publicTool === '2fa') state.adminView = 'tool-2fa';
      else if (state.publicTool === 'pricing') state.adminView = 'tool-pricing';
    }
    syncModeShell({ animateNav: true });
    const shareParam = new URLSearchParams(window.location.search).get('share') || '';
    if (state.publicTool === '2fa' && shareParam) {
      loadSharedTwoFaFromUrl(shareParam);
    }
  });

  els.inputUsername.addEventListener('input', () => {
    els.builderError.classList.add('hidden');
  });

  els.addressForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const parsed = parseAddressInput(els.inputUsername.value, els.selectDomain.value);
    if (!parsed.valid) {
      els.builderError.textContent = parsed.error;
      els.builderError.classList.remove('hidden');
      els.inputUsername.focus();
      return;
    }
    triggerClassAnim(els.btnOpenInbox, 'is-jelly-pop', 500);
    setActiveAddress(parsed.localPart, parsed.domain);
  });

  els.selectDomain.addEventListener('change', () => {
    renderDomainPills();
    els.builderError.classList.add('hidden');
  });

  els.btnCopyEmail.addEventListener('click', copyActiveEmailAction);

  els.btnRefreshInbox.addEventListener('click', () => {
    runRefreshWithAnim(els.btnRefreshInbox, () => fetchInbox({ silent: false }));
  });

  if (els.domainPills) {
    els.domainPills.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-domain]');
      if (!btn) return;
      const dom = btn.dataset.pickDomain;
      if (els.selectDomain.querySelector(`option[value="${CSS.escape(dom)}"]`)) {
        els.selectDomain.value = dom;
        syncCustomDropdown(els.selectDomain);
      }
      renderDomainPills();
      els.inputUsername.focus();
      showToast(`Domain @${dom} dipilih. Ketik username lalu klik Buka Inbox.`);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (activeDropdown) return;
    if (els.twofaQrModal && !els.twofaQrModal.classList.contains('hidden')) {
      closeTwoFaQrModal();
      return;
    }
    if (els.adminUserPlanModal && !els.adminUserPlanModal.classList.contains('hidden')) {
      closeAdminUserPlanModal();
      return;
    }
    if (!els.adminModal.classList.contains('hidden')) return;
    if (els.mailWorkspace.classList.contains('is-reading')) {
      els.mailWorkspace.classList.remove('is-reading');
    }
    if (els.adminCatchallWorkspace.classList.contains('is-reading')) {
      els.adminCatchallWorkspace.classList.remove('is-reading');
    }
  });

  let searchDebounce = null;
  els.inputInboxSearch.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      state.searchQuery = els.inputInboxSearch.value.trim();
      if (getActiveAddress()) fetchInbox({ silent: false });
    }, 220);
  });

  els.btnClearInbox.addEventListener('click', async () => {
    if (!state.adminAuthenticated) return;
    const addr = getActiveAddress();
    if (!addr || !state.counts.all) {
      showToast('Inbox sudah kosong.');
      return;
    }
    if (!(await amcConfirm({ title: 'Hapus semua pesan?', message: `Semua pesan di ${addr} akan dibuang permanen.`, confirmText: 'Ya, Buang Semua' }))) return;
    try {
      await apiFetch(`/api/inbox?address=${encodeURIComponent(addr)}`, { method: 'DELETE', admin: true });
      await animateRemoveMany(els.inboxList.querySelectorAll('[data-open-id]'));
      state.selectedId = null;
      state.selectedDetail = null;
      renderReaderEmpty();
      await fetchInbox({ silent: false });
      showToast('Semua pesan di inbox ini dihapus.');
    } catch (err) {
      showToast(`Gagal mengosongkan inbox: ${err.message}`, 'error');
    }
  });

  els.inboxList.addEventListener('click', (e) => {
    const otpBtn = e.target.closest('[data-quick-otp]');
    if (otpBtn) {
      e.stopPropagation();
      copyText(otpBtn.dataset.quickOtp, `Kode OTP ${otpBtn.dataset.quickOtp} disalin`, otpBtn);
      return;
    }
    const openBtn = e.target.closest('[data-open-id]');
    if (openBtn) {
      openMessage(openBtn.dataset.openId);
    }
  });

  els.adminCatchallList.addEventListener('click', (e) => {
    const otpBtn = e.target.closest('[data-quick-otp]');
    if (otpBtn) {
      e.stopPropagation();
      copyText(otpBtn.dataset.quickOtp, `Kode OTP ${otpBtn.dataset.quickOtp} disalin`, otpBtn);
      return;
    }
    const openBtn = e.target.closest('[data-admin-open-id]');
    if (openBtn) {
      openAdminCatchallMessage(openBtn.dataset.adminOpenId);
    }
  });

  const handleReaderClick = async (e) => {
    const backBtn = e.target.closest('[data-mobile-back]');
    if (backBtn) {
      if (backBtn.dataset.mobileBack === 'admin') {
        els.adminCatchallWorkspace.classList.remove('is-reading');
      } else {
        els.mailWorkspace.classList.remove('is-reading');
      }
      return;
    }

    const otpBtn = e.target.closest('[data-copy-otp]');
    if (otpBtn) {
      copyText(otpBtn.dataset.copyOtp, `Kode OTP ${otpBtn.dataset.copyOtp} disalin`, otpBtn);
      return;
    }

    const tabBtn = e.target.closest('[data-reader-tab]');
    if (tabBtn) {
      const chosenId = tabBtn.dataset.readerTab;
      let container = els.readerContent;
      if (tabBtn.dataset.tabMode === 'admin') {
        state.adminReaderTab = chosenId;
        renderAdminCatchallReader();
        container = els.adminCatchallReader;
      } else {
        state.readerTab = chosenId;
        renderPublicReader();
      }
      const newlyActive = container?.querySelector(`.reader-tab[data-reader-tab="${CSS.escape(chosenId)}"]`);
      if (newlyActive) triggerClassAnim(newlyActive, 'is-tab-pop', 460);
      return;
    }

    const imgBtn = e.target.closest('[data-toggle-images]');
    if (imgBtn) {
      if (imgBtn.dataset.toggleImages === 'admin') {
        state.adminAllowImages = !state.adminAllowImages;
        renderAdminCatchallReader();
      } else {
        state.allowExternalImages = !state.allowExternalImages;
        renderPublicReader();
      }
      return;
    }

    const copyRawBtn = e.target.closest('[data-copy-raw]');
    if (copyRawBtn) {
      const src =
        copyRawBtn.dataset.copyRaw === 'admin'
          ? state.adminSelectedDetail?.rawSource || ''
          : state.selectedDetail?.rawSource || '';
      copyText(src, 'Raw EML disalin ke clipboard', copyRawBtn);
      return;
    }

    const replyBtn = e.target.closest('[data-reply-email]');
    if (replyBtn && state.adminAuthenticated) {
      const mode = replyBtn.dataset.replyMode;
      const detail = mode === 'admin' ? state.adminSelectedDetail : state.selectedDetail;
      if (detail) {
        openReplyToIncomingEmail(detail);
      }
      return;
    }

    const regBtn = e.target.closest('[data-admin-register-addr]');
    if (regBtn && state.adminAuthenticated) {
      const addr = regBtn.dataset.adminRegisterAddr;
      try {
        await handleCreateMailboxes(addr, state.defaultDomain, 'Didaftarkan dari Catch-All');
        renderAdminCatchallReader();
      } catch (err) {
        showToast(`Gagal mendaftarkan alamat: ${err.message}`, 'error');
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-email]');
    if (delBtn && state.adminAuthenticated) {
      const id = delBtn.dataset.deleteEmail;
      const mode = delBtn.dataset.deleteMode;
      try {
        if (mode === 'admin') {
          await apiFetch(`/api/admin/messages/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true });
          await Promise.all([...findMsgCardEls(id)].map((n) => animateRemove(n)));
          state.adminSelectedId = null;
          state.adminSelectedDetail = null;
          els.adminCatchallWorkspace.classList.remove('is-reading');
          renderAdminCatchallReader();
          await Promise.all([loadAdminStatsAndMessages(), loadAdminMailboxes()]);
        } else {
          await apiFetch(`/api/emails/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true });
          await Promise.all([...findMsgCardEls(id)].map((n) => animateRemove(n)));
          state.selectedId = null;
          state.selectedDetail = null;
          els.mailWorkspace.classList.remove('is-reading');
          renderReaderEmpty();
          await fetchInbox({ silent: false });
        }
        showToast('Pesan dihapus.');
      } catch (err) {
        showToast(`Gagal menghapus pesan: ${err.message}`, 'error');
      }
    }
  };

  els.readerContent.addEventListener('click', handleReaderClick);
  els.adminCatchallReader.addEventListener('click', handleReaderClick);

  /* 2FA TOTP Authenticator Events */
  els.twofaForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parsed = parseClientTotpInput(els.input2faSecret.value, els.input2faLabel.value);
    if (!parsed.valid) {
      els.twofaError.textContent = parsed.error;
      els.twofaError.classList.remove('hidden');
      els.input2faSecret.focus();
      return;
    }
    if (!els.input2faLabel.value.trim() && parsed.label) {
      els.input2faLabel.value = parsed.label;
    }
    spawnSkySparkles(els.btn2faGenerate, 5, 'sky');
    await activateTwoFaEntry(parsed);
  });

  els.input2faSecret.addEventListener('input', async () => {
    els.twofaError.classList.add('hidden');
    const raw = els.input2faSecret.value.trim();
    if (!raw) return;
    const parsed = parseClientTotpInput(raw, els.input2faLabel.value);
    if (parsed.valid && (parsed.secret.length >= 16 || /^otpauth:\/\//i.test(raw))) {
      if (!els.input2faLabel.value.trim() && parsed.label) {
        els.input2faLabel.value = parsed.label;
      }
      await activateTwoFaEntry(parsed);
    }
  });

  els.input2faLabel.addEventListener('input', () => {
    if (state.twoFaActive) {
      state.twoFaActive.label = els.input2faLabel.value.trim() || 'Akun 2FA Aktif';
      els.twofaActiveTitle.textContent = state.twoFaActive.label;
    }
  });

  els.btn2faSample.addEventListener('click', async () => {
    els.input2faLabel.value = 'Contoh Akun AMC';
    els.input2faSecret.value = SAMPLE_2FA_KEY;
    const parsed = parseClientTotpInput(SAMPLE_2FA_KEY, 'Contoh Akun AMC');
    if (parsed.valid) {
      spawnSkySparkles(els.btn2faSample, 4, 'sky');
      await activateTwoFaEntry(parsed);
    }
  });

  els.btn2faClear.addEventListener('click', clearTwoFaActive);

  document.querySelectorAll('[data-save-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.twoFaSaveScope = btn.getAttribute('data-save-scope') === 'local' ? 'local' : 'cloud';
      syncTwoFaSaveScopeUI();
    });
  });

  els.btn2faSave.addEventListener('click', async () => {
    const parsed = parseClientTotpInput(els.input2faSecret.value, els.input2faLabel.value);
    if (!parsed.valid) {
      els.twofaError.textContent = parsed.error;
      els.twofaError.classList.remove('hidden');
      els.input2faSecret.focus();
      return;
    }
    const allCount = getAllTwoFaEntries().length;
    const label = parsed.label || els.input2faLabel.value.trim() || `Akun ${allCount + 1}`;
    const saveToCloud = state.userAuthenticated && state.twoFaSaveScope !== 'local';

    if (saveToCloud) {
      els.btn2faSave.disabled = true;
      try {
        const res = await apiFetch('/api/user/2fa', {
          method: 'POST',
          user: true,
          body: JSON.stringify({ label, secret: parsed.secret }),
        });
        state.twoFaCloud = Array.isArray(res.keys) ? res.keys : state.twoFaCloud;
        const cleanSec = cleanBase32Client(parsed.secret);
        state.twoFaSaved = state.twoFaSaved.filter((item) => cleanBase32Client(item.secret) !== cleanSec);
        persistSavedTwoFa();
        syncUserAuthUI();
        spawnSkySparkles(els.btn2faSave, 5, 'sky');
        await activateTwoFaEntry({ ...parsed, label });
        showToast(`Kunci 2FA "${label}" disimpan ke akun @${state.userProfile.username} (semua perangkat).`, 'success');
      } catch (err) {
        showToast(`Gagal menyimpan ke semua perangkat: ${err.message}`, 'error');
      } finally {
        els.btn2faSave.disabled = false;
      }
      return;
    }

    const existingIdx = state.twoFaSaved.findIndex((item) => cleanBase32Client(item.secret) === parsed.secret);
    if (existingIdx >= 0) {
      state.twoFaSaved[existingIdx].label = label;
    } else {
      state.twoFaSaved.unshift({
        id: `2fa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        secret: parsed.secret,
        digits: parsed.digits,
        period: parsed.period,
        algorithm: parsed.algorithm,
        createdAt: Date.now(),
      });
    }
    persistSavedTwoFa();
    syncUserAuthUI();
    spawnSkySparkles(els.btn2faSave, 5, 'sky');
    await activateTwoFaEntry({ ...parsed, label });
    showToast(`Kunci 2FA "${label}" disimpan di perangkat ini.`, 'success');
  });

  els.btnCopy2faCode.addEventListener('click', () => {
    if (!state.twoFaCurrentCode) return;
    copyText(state.twoFaCurrentCode, `Kode 2FA ${state.twoFaCurrentCode} disalin`, els.btnCopy2faCode);
  });

  els.btn2faCreateShare.addEventListener('click', handleCreateTwoFaShare);

  els.btnCopy2faShareUrl.addEventListener('click', () => {
    if (!els.input2faShareUrl.value) return;
    copyText(els.input2faShareUrl.value, 'Link privat 2FA disalin ke clipboard', els.btnCopy2faShareUrl);
  });

  els.btnCopyShared2fa.addEventListener('click', () => {
    if (!state.twoFaSharedView?.code) return;
    copyText(state.twoFaSharedView.code, `Kode 2FA ${state.twoFaSharedView.code} disalin`, els.btnCopyShared2fa);
  });

  els.btnExitShared2fa.addEventListener('click', () => {
    state.twoFaSharedView = null;
    els.twofaSharedCard.classList.add('hidden');
    if (window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete('share');
      window.history.replaceState({}, '', url.toString());
    }
  });

  if (els.twofaSyncBanner) {
    els.twofaSyncBanner.addEventListener('click', (e) => {
      if (e.target.closest('#btn-twofa-open-login')) {
        openUserAuthModal({ tab: 'login' });
      } else if (e.target.closest('#btn-twofa-open-account')) {
        openUserAuthModal();
      } else if (e.target.closest('#btn-twofa-sync-refresh')) {
        loadUserCloudTwoFa({ silent: false });
      }
    });
  }

  if (els.btnTwofaMigrateAll) {
    els.btnTwofaMigrateAll.addEventListener('click', async () => {
      const unmigrated = getUnmigratedLocalTwoFa();
      if (unmigrated.length === 0) return;
      els.btnTwofaMigrateAll.disabled = true;
      try {
        await migrateLocalKeysToCloud(unmigrated);
        spawnSkySparkles(els.btnTwofaMigrateAll, 6, 'sky');
      } catch (err) {
        showToast(`Gagal memindahkan kunci ke akun: ${err.message}`, 'error');
      } finally {
        els.btnTwofaMigrateAll.disabled = false;
      }
    });
  }

  if (els.twofaScopeFilters) {
    els.twofaScopeFilters.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-twofa-filter]');
      if (!btn) return;
      state.twoFaFilter = btn.getAttribute('data-twofa-filter') || 'all';
      syncUserAuthUI();
      await renderSavedTwoFaList();
    });
  }

  els.twofaSavedList.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-2fa-copy]');
    if (copyBtn) {
      const code = copyBtn.getAttribute('data-2fa-copy') || '';
      copyText(code, `Kode 2FA ${code} disalin`, copyBtn);
      return;
    }

    const useBtn = e.target.closest('[data-2fa-use]');
    if (useBtn) {
      const id = useBtn.getAttribute('data-2fa-use');
      const scope = useBtn.getAttribute('data-2fa-scope') || '';
      const found = findTwoFaEntryByIdAndScope(id, scope);
      if (found) {
        els.input2faLabel.value = found.label || '';
        els.input2faSecret.value = found.secret || '';
        await activateTwoFaEntry(found);
      }
      return;
    }

    const upgradeBtn = e.target.closest('[data-2fa-upgrade-cloud]');
    if (upgradeBtn) {
      const id = upgradeBtn.getAttribute('data-2fa-upgrade-cloud');
      upgradeBtn.disabled = true;
      try {
        await upgradeSingleLocalKeyToCloud(id);
      } finally {
        if (upgradeBtn.isConnected) upgradeBtn.disabled = false;
      }
      return;
    }

    const downgradeBtn = e.target.closest('[data-2fa-move-local]');
    if (downgradeBtn) {
      const id = downgradeBtn.getAttribute('data-2fa-move-local');
      downgradeBtn.disabled = true;
      try {
        await downgradeSingleCloudKeyToLocal(id);
      } finally {
        if (downgradeBtn.isConnected) downgradeBtn.disabled = false;
      }
      return;
    }

    const delBtn = e.target.closest('[data-2fa-delete]');
    if (delBtn) {
      const id = delBtn.getAttribute('data-2fa-delete');
      const scope = delBtn.getAttribute('data-2fa-scope') || 'local';
      if (scope === 'cloud') {
        const found = state.twoFaCloud.find((item) => item.id === id);
        const ok = await amcConfirm({
          title: 'Hapus Kunci 2FA dari Semua Perangkat?',
          message: `Kunci "${found?.label || 'Akun 2FA'}" akan dihapus dari akun @${state.userProfile?.username || ''} dan tidak dapat diakses lagi dari perangkat mana pun.`,
          confirmText: 'Ya, Hapus',
          cancelText: 'Batal',
          danger: true,
        });
        if (!ok) return;
        try {
          await animateRemove(delBtn.closest('.twofa-saved-item'));
          const res = await apiFetch(`/api/user/2fa/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            user: true,
          });
          state.twoFaCloud = Array.isArray(res.keys)
            ? res.keys
            : state.twoFaCloud.filter((item) => item.id !== id);
          syncUserAuthUI();
          await renderSavedTwoFaList();
          showToast('Kunci 2FA dihapus dari akun semua perangkat.');
        } catch (err) {
          showToast(`Gagal menghapus kunci 2FA: ${err.message}`, 'error');
        }
        return;
      }

      await animateRemove(delBtn.closest('.twofa-saved-item'));
      state.twoFaSaved = state.twoFaSaved.filter((item) => item.id !== id);
      persistSavedTwoFa();
      syncUserAuthUI();
      await renderSavedTwoFaList();
      showToast('Kunci 2FA dihapus dari perangkat ini.');
    }
  });

  /* Public User Auth & Profile Modal Events */
  if (els.btnOpenUserAuth) {
    els.btnOpenUserAuth.addEventListener('click', () => openUserAuthModal({ tab: 'login' }));
  }
  if (els.btnCloseUserAuth) {
    els.btnCloseUserAuth.addEventListener('click', closeUserAuthModal);
  }
  if (els.userAuthModal) {
    els.userAuthModal.addEventListener('click', (e) => {
      if (e.target === els.userAuthModal) closeUserAuthModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.userAuthModal && !els.userAuthModal.classList.contains('hidden')) {
      closeUserAuthModal();
    }
  });
  document.querySelectorAll('[data-user-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setUserAuthTab(btn.getAttribute('data-user-auth-tab')));
  });
  if (els.btnUserTogglePass && els.inputUserPassword) {
    els.btnUserTogglePass.addEventListener('click', () => {
      const show = els.inputUserPassword.type === 'password';
      els.inputUserPassword.type = show ? 'text' : 'password';
      if (els.inputUserPasswordConfirm) {
        els.inputUserPasswordConfirm.type = show ? 'text' : 'password';
      }
      els.btnUserTogglePass.classList.toggle('is-revealed', show);
      els.btnUserTogglePass.setAttribute('aria-pressed', String(show));
      els.btnUserTogglePass.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
    });
  }
  if (els.userAuthForm) {
    els.userAuthForm.addEventListener('submit', handleUserAuthSubmit);
  }
  if (els.btnUserLogout) {
    els.btnUserLogout.addEventListener('click', handleUserLogout);
  }
  if (els.btnProfileOpen2fa) {
    els.btnProfileOpen2fa.addEventListener('click', () => {
      closeUserAuthModal();
      setPublicTool('2fa', { pushUrl: true });
    });
  }
  if (els.btnProfileMigrateLocal) {
    els.btnProfileMigrateLocal.addEventListener('click', async () => {
      const unmigrated = getUnmigratedLocalTwoFa();
      if (unmigrated.length === 0) return;
      els.btnProfileMigrateLocal.disabled = true;
      try {
        await migrateLocalKeysToCloud(unmigrated);
      } catch (err) {
        showToast(`Gagal memindahkan kunci perangkat: ${err.message}`, 'error');
      } finally {
        els.btnProfileMigrateLocal.disabled = false;
      }
    });
  }

  els.twofaSharesList.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-share-copy]');
    if (copyBtn) {
      copyText(copyBtn.getAttribute('data-share-copy'), 'Link privat 2FA disalin', copyBtn);
      return;
    }
    const revBtn = e.target.closest('[data-share-revoke]');
    if (revBtn) {
      handleRevokeTwoFaShare(revBtn.getAttribute('data-share-revoke'));
    }
  });

  /* Profile Modal -> Pricing shortcut */
  if (els.btnProfileOpenPricing) {
    els.btnProfileOpenPricing.addEventListener('click', () => {
      closeUserAuthModal();
      setPublicTool('pricing', { pushHistory: true });
    });
  }

  /* Self-Service Public Mailbox Creation Events */
  if (els.btnInboxOpenRegister) {
    els.btnInboxOpenRegister.addEventListener('click', () => {
      openUserAuthModal({ tab: 'register' });
    });
  }
  if (els.btnInboxViewPlans) {
    els.btnInboxViewPlans.addEventListener('click', () => {
      setPublicTool('pricing', { pushHistory: true });
    });
  }
  if (els.btnInboxUpgradePlan) {
    els.btnInboxUpgradePlan.addEventListener('click', () => {
      setPublicTool('pricing', { pushHistory: true });
    });
  }
  if (els.btnUserRandomMb) {
    els.btnUserRandomMb.addEventListener('click', () => {
      if (els.inputUserNewMb) {
        els.inputUserNewMb.value = generateRandomUsername();
        els.inputUserNewMb.focus();
      }
      if (els.userCreateMbError) els.userCreateMbError.classList.add('hidden');
    });
  }
  if (els.inputUserNewMb) {
    els.inputUserNewMb.addEventListener('input', () => {
      if (els.userCreateMbError) els.userCreateMbError.classList.add('hidden');
    });
  }
  if (els.selectUserNewDomain) {
    els.selectUserNewDomain.addEventListener('change', () => {
      if (els.userCreateMbError) els.userCreateMbError.classList.add('hidden');
    });
  }
  if (els.userCreateMailForm) {
    els.userCreateMailForm.addEventListener('submit', handleCreateUserMailbox);
  }
  if (els.userMyMailboxesList) {
    els.userMyMailboxesList.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-user-mb-open]');
      if (openBtn) {
        const addr = openBtn.dataset.userMbOpen || '';
        const [u, d] = addr.split('@');
        if (u && d) {
          setActiveAddress(u, d);
          renderUserMyMailboxes();
          els.mailWorkspace?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      const delBtn = e.target.closest('[data-user-mb-del]');
      if (delBtn) {
        deleteOwnMailbox(delBtn.dataset.userMbDel, delBtn.dataset.userMbAddr || '');
      }
    });
  }

  /* 2FA QR Scanner Modal Events (Camera + Upload / Drag-Drop / Clipboard Paste) */
  if (els.btn2faScanQr) {
    els.btn2faScanQr.addEventListener('click', () => openTwoFaQrModal('camera'));
  }
  if (els.btnCloseTwofaQr) {
    els.btnCloseTwofaQr.addEventListener('click', closeTwoFaQrModal);
  }
  if (els.twofaQrModal) {
    els.twofaQrModal.addEventListener('click', (e) => {
      if (e.target === els.twofaQrModal) closeTwoFaQrModal();
    });
  }
  if (els.tabQrCamera) {
    els.tabQrCamera.addEventListener('click', () => setQrModalTab('camera'));
  }
  if (els.tabQrImage) {
    els.tabQrImage.addEventListener('click', () => setQrModalTab('image'));
  }
  if (els.btnQrFallbackUpload) {
    els.btnQrFallbackUpload.addEventListener('click', () => setQrModalTab('image'));
  }
  if (els.btnQrSwitchCamera) {
    els.btnQrSwitchCamera.addEventListener('click', () => {
      state.qrFacingMode = state.qrFacingMode === 'environment' ? 'user' : 'environment';
      startQrCamera();
    });
  }
  if (els.inputQrFile) {
    els.inputQrFile.addEventListener('change', async () => {
      const file = els.inputQrFile.files?.[0];
      if (file) {
        await handleQrImageFile(file);
        els.inputQrFile.value = '';
      }
    });
  }
  if (els.qrDropzone) {
    els.qrDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      els.qrDropzone.classList.add('is-dragover');
    });
    els.qrDropzone.addEventListener('dragleave', () => {
      els.qrDropzone.classList.remove('is-dragover');
    });
    els.qrDropzone.addEventListener('drop', async (e) => {
      e.preventDefault();
      els.qrDropzone.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) await handleQrImageFile(file);
    });
  }
  document.addEventListener('paste', async (e) => {
    if (!els.twofaQrModal || els.twofaQrModal.classList.contains('hidden')) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (blob) {
          if (state.qrModalTab !== 'image') setQrModalTab('image');
          await handleQrImageFile(blob);
        }
        return;
      }
    }
  });
  if (els.btnQrImportAll) {
    els.btnQrImportAll.addEventListener('click', importAllQrMigrationAccounts);
  }
  if (els.qrMigrationList) {
    els.qrMigrationList.addEventListener('click', async (e) => {
      const pickBtn = e.target.closest('[data-qr-pick-idx]');
      if (!pickBtn) return;
      const idx = Number(pickBtn.dataset.qrPickIdx);
      const acc = (state.qrMigrationAccounts || [])[idx];
      if (!acc) return;
      els.input2faLabel.value = acc.label || '';
      els.input2faSecret.value = acc.secret || '';
      els.twofaError?.classList.add('hidden');
      closeTwoFaQrModal();
      await activateTwoFaEntry(acc);
      showToast(`Akun 2FA "${acc.label || '2FA'}" siap dipakai!`, 'success');
    });
  }

  /* Subscription Pricing, Checkout & QRIS Payment Events */
  if (els.pricingAccountActions) {
    els.pricingAccountActions.addEventListener('click', (e) => {
      if (e.target.closest('#btn-pricing-login')) {
        openUserAuthModal({ tab: 'register' });
      } else if (e.target.closest('#btn-pricing-go-inbox')) {
        setPublicTool('inbox', { pushHistory: true });
      } else if (e.target.closest('#btn-pricing-open-profile')) {
        openUserAuthModal();
      }
    });
  }
  if (els.btnChoosePlanFree) {
    els.btnChoosePlanFree.addEventListener('click', () => {
      if (!state.userAuthenticated) {
        openUserAuthModal({ tab: 'register' });
      }
    });
  }
  document.querySelectorAll('[data-select-order-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCheckoutPlan(btn.dataset.selectOrderPlan, { scrollToCheckout: true });
    });
  });
  document.querySelectorAll('[data-order-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCheckoutPlan(btn.dataset.orderPlan, { scrollToCheckout: false });
    });
  });
  if (els.inputOrderCustomDomain) {
    els.inputOrderCustomDomain.addEventListener('input', () => {
      if (els.orderFormError) els.orderFormError.classList.add('hidden');
    });
  }
  if (els.subscriptionOrderForm) {
    els.subscriptionOrderForm.addEventListener('submit', submitSubscriptionOrder);
  }
  if (els.btnCopyPayAmount) {
    els.btnCopyPayAmount.addEventListener('click', () => {
      const amount = state.activeOrder
        ? Number(state.activeOrder.amountIdr || 0)
        : state.checkoutPlan === 'ultra'
          ? 499000
          : 49000;
      copyText(String(amount), `Nominal ${formatRupiah(amount)} disalin`, els.btnCopyPayAmount);
    });
  }
  if (els.btnConfirmOrderPaid) {
    els.btnConfirmOrderPaid.addEventListener('click', confirmActiveOrderPaid);
  }
  if (els.btnRefreshUserOrders) {
    els.btnRefreshUserOrders.addEventListener('click', () => {
      runRefreshWithAnim(els.btnRefreshUserOrders, () => loadUserOrders({ silent: false }));
    });
  }
  if (els.userOrdersList) {
    els.userOrdersList.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-user-order-view]');
      if (viewBtn) {
        const ord = (state.userOrders || []).find((o) => o.id === viewBtn.dataset.userOrderView);
        if (ord) {
          state.activeOrder = ord;
          state.checkoutPlan = ord.planCode === 'ultra' ? 'ultra' : 'premium';
          renderPricingPage();
          els.paymentQrisImg?.closest('.payment-qris-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      const cancelBtn = e.target.closest('[data-user-order-cancel]');
      if (cancelBtn) {
        cancelUserOrder(cancelBtn.dataset.userOrderCancel);
      }
    });
  }

  /* Admin Subscriptions, Orders, QRIS Config & User Plan Modal Events */
  if (els.btnAdminRefreshSubs) {
    els.btnAdminRefreshSubs.addEventListener('click', () => {
      runRefreshWithAnim(els.btnAdminRefreshSubs, () => loadAdminSubscriptions({ silent: false }));
    });
  }
  if (els.adminOrdersTbody) {
    els.adminOrdersTbody.addEventListener('click', (e) => {
      const approveBtn = e.target.closest('[data-admin-order-approve]');
      if (approveBtn) {
        handleApproveAdminOrder(approveBtn);
        return;
      }
      const rejectBtn = e.target.closest('[data-admin-order-reject]');
      if (rejectBtn) {
        handleRejectAdminOrder(rejectBtn.dataset.adminOrderReject);
      }
    });
  }
  if (els.adminUsersTbody) {
    els.adminUsersTbody.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-admin-edit-user-plan]');
      if (editBtn) {
        openAdminUserPlanModal(editBtn.dataset.adminEditUserPlan);
      }
    });
  }
  if (els.inputAdminQrisPremium) {
    els.inputAdminQrisPremium.addEventListener('change', async () => {
      const file = els.inputAdminQrisPremium.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressQrisImageFile(file);
        state.adminQrisDraft.premiumQrisUrl = dataUrl;
        state.adminQrisDraft.premiumQrisIsExact = true;
        syncAdminQrisFormUI();
        showToast('Gambar QRIS Premium 49k siap. Klik Simpan Pengaturan QRIS.', 'success');
      } catch (err) {
        showToast(`Gagal memproses gambar QRIS: ${err.message}`, 'error');
      } finally {
        els.inputAdminQrisPremium.value = '';
      }
    });
  }
  if (els.inputAdminQrisUltra) {
    els.inputAdminQrisUltra.addEventListener('change', async () => {
      const file = els.inputAdminQrisUltra.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressQrisImageFile(file);
        state.adminQrisDraft.ultraQrisUrl = dataUrl;
        state.adminQrisDraft.ultraQrisIsExact = true;
        syncAdminQrisFormUI();
        showToast('Gambar QRIS Ultra 499k siap. Klik Simpan Pengaturan QRIS.', 'success');
      } catch (err) {
        showToast(`Gagal memproses gambar QRIS: ${err.message}`, 'error');
      } finally {
        els.inputAdminQrisUltra.value = '';
      }
    });
  }
  if (els.btnResetQrisPremium) {
    els.btnResetQrisPremium.addEventListener('click', () => {
      state.adminQrisDraft.premiumQrisUrl = '/assets/qris-amc.png';
      state.adminQrisDraft.premiumQrisIsExact = false;
      syncAdminQrisFormUI();
      showToast('QRIS 49k dikembalikan ke QRIS AMC default. Klik Simpan untuk menerapkan.');
    });
  }
  if (els.btnResetQrisUltra) {
    els.btnResetQrisUltra.addEventListener('click', () => {
      state.adminQrisDraft.ultraQrisUrl = '/assets/qris-amc.png';
      state.adminQrisDraft.ultraQrisIsExact = false;
      syncAdminQrisFormUI();
      showToast('QRIS 499k dikembalikan ke QRIS AMC default. Klik Simpan untuk menerapkan.');
    });
  }
  if (els.checkQrisPremiumExact) {
    els.checkQrisPremiumExact.addEventListener('change', () => {
      state.adminQrisDraft.premiumQrisIsExact = els.checkQrisPremiumExact.checked;
      syncAdminQrisFormUI();
    });
  }
  if (els.checkQrisUltraExact) {
    els.checkQrisUltraExact.addEventListener('change', () => {
      state.adminQrisDraft.ultraQrisIsExact = els.checkQrisUltraExact.checked;
      syncAdminQrisFormUI();
    });
  }
  if (els.adminQrisForm) {
    els.adminQrisForm.addEventListener('submit', submitAdminQrisForm);
  }
  if (els.btnCloseAdminUserPlan) {
    els.btnCloseAdminUserPlan.addEventListener('click', closeAdminUserPlanModal);
  }
  if (els.adminUserPlanModal) {
    els.adminUserPlanModal.addEventListener('click', (e) => {
      if (e.target === els.adminUserPlanModal) closeAdminUserPlanModal();
    });
  }
  if (els.selectAdminUserPlan) {
    els.selectAdminUserPlan.addEventListener('change', syncAdminUserPlanModalFields);
  }
  if (els.adminUserPlanForm) {
    els.adminUserPlanForm.addEventListener('submit', submitAdminUserPlan);
  }

  /* Admin Login & Workspace Events */
  els.btnCloseAdmin.addEventListener('click', closeAdminLoginModal);
  els.adminModal.addEventListener('click', (e) => {
    if (e.target === els.adminModal) closeAdminLoginModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.adminModal.classList.contains('hidden')) {
      closeAdminLoginModal();
    }
  });

  els.adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.adminLoginError.classList.add('hidden');
    const pin = els.inputAdminPin.value.trim();
    if (!pin) return;

    try {
      const res = await apiFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ pin }),
      });
      state.adminToken = res.token;
      state.adminAuthenticated = true;
      state.adminDefaultPin = Boolean(res.isDefaultPin);
      state.adminView = 'mailboxes';
      els.inputAdminPin.value = '';
      try { sessionStorage.setItem(STORAGE_KEYS.adminToken, res.token); } catch {}
      closeAdminLoginModal();
      syncModeShell();
      showToast('Selamat datang di Workspace Admin AMC Mail', 'success');
      await loadAdminAll();
    } catch (err) {
      els.adminLoginError.textContent = err.message;
      els.adminLoginError.classList.remove('hidden');
    }
  });

  els.adminQuickMailboxForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = els.inputQuickUsername.value.trim();
    if (!raw) return;
    try {
      const res = await handleCreateMailboxes(raw, els.selectQuickDomain.value || state.defaultDomain, els.inputQuickLabel.value.trim());
      if (res.added?.length) {
        els.inputQuickUsername.value = '';
        els.inputQuickLabel.value = '';
        spawnSkySparkles($('btn-quick-create-submit'), 5, 'sky');
      }
    } catch (err) {
      showToast(`Gagal membuat alamat email: ${err.message}`, 'error');
    }
  });

  els.adminCreateMailboxForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = els.inputNewMailboxes.value.trim();
    if (!raw) {
      showToast('Masukkan minimal satu username atau alamat email.', 'error');
      return;
    }
    try {
      await handleCreateMailboxes(raw, els.selectNewMailboxDomain.value || state.defaultDomain, els.inputNewMailboxLabel.value.trim());
      els.inputNewMailboxes.value = '';
      els.inputNewMailboxLabel.value = '';
    } catch (err) {
      showToast(`Gagal membuat alamat email: ${err.message}`, 'error');
    }
  });

  els.adminMailboxFilterDomain.addEventListener('change', loadAdminMailboxes);
  let mbSearchTimer = null;
  els.adminMailboxFilterSearch.addEventListener('input', () => {
    clearTimeout(mbSearchTimer);
    mbSearchTimer = setTimeout(loadAdminMailboxes, 220);
  });
  els.btnAdminRefreshMailboxes.addEventListener('click', () => {
    runRefreshWithAnim(els.btnAdminRefreshMailboxes, () => loadAdminMailboxes());
  });

  els.adminMailboxesTbody.addEventListener('change', async (e) => {
    const statusSel = e.target.closest('[data-mailbox-status-id]');
    if (statusSel) {
      try {
        const res = await apiFetch(`/api/admin/mailboxes/${statusSel.dataset.mailboxStatusId}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ status: statusSel.value }),
        });
        state.adminMailboxes = res.mailboxes || [];
        renderAdminMailboxesTable();
        await loadAdminStatsAndMessages();
        showToast('Status alamat email diperbarui.', 'success');
      } catch (err) {
        showToast(`Gagal mengubah status: ${err.message}`, 'error');
      }
      return;
    }

    const labelInput = e.target.closest('[data-mailbox-label-id]');
    if (labelInput) {
      try {
        await apiFetch(`/api/admin/mailboxes/${labelInput.dataset.mailboxLabelId}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ label: labelInput.value }),
        });
        showToast('Keterangan email disimpan.');
      } catch (err) {
        showToast(`Gagal menyimpan keterangan: ${err.message}`, 'error');
      }
    }
  });

  els.adminMailboxesTbody.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-mailbox-open]');
    if (openBtn) {
      const addr = openBtn.dataset.mailboxOpen;
      const [u, d] = addr.split('@');
      if (u && d) {
        state.adminView = 'reader';
        state.publicTool = 'inbox';
        syncModeShell();
        setActiveAddress(u, d);
      }
      return;
    }

    const composeBtn = e.target.closest('[data-mailbox-compose]');
    if (composeBtn) {
      openComposeWithPrefill({ fromAddress: composeBtn.dataset.mailboxCompose });
      return;
    }

    const copyAddrBtn = e.target.closest('[data-mailbox-copy-addr]');
    if (copyAddrBtn) {
      copyText(copyAddrBtn.dataset.mailboxCopyAddr, `Disalin: ${copyAddrBtn.dataset.mailboxCopyAddr}`, copyAddrBtn);
      return;
    }

    const copyLinkBtn = e.target.closest('[data-mailbox-copy-link]');
    if (copyLinkBtn) {
      const addr = copyLinkBtn.dataset.mailboxCopyLink;
      const link = `${window.location.origin}/?email=${encodeURIComponent(addr)}`;
      copyText(link, `Link inbox ${addr} disalin`, copyLinkBtn);
      return;
    }

    const delBtn = e.target.closest('[data-mailbox-delete]');
    if (delBtn) {
      const id = delBtn.dataset.mailboxDelete;
      const addr = delBtn.dataset.mailboxAddr;
      if (!(await amcConfirm({ title: 'Hapus alamat email?', message: `Alamat ${addr} akan dihapus dari daftar email terdaftar.` }))) return;
      try {
        const res = await apiFetch(`/api/admin/mailboxes/${id}`, { method: 'DELETE', admin: true });
        await animateRemove(delBtn.closest('tr'));
        state.adminMailboxes = res.mailboxes || [];
        state.adminMailboxAddressSet = new Set(state.adminMailboxes.map((m) => m.address));
        renderAdminMailboxesTable();
        await loadAdminStatsAndMessages();
        showToast(`Alamat ${addr} dihapus dari daftar email.`);
      } catch (err) {
        showToast(`Gagal menghapus email: ${err.message}`, 'error');
      }
    }
  });

  // Catch-All Unified Filters
  els.adminFilterDomain.addEventListener('change', () => loadAdminStatsAndMessages());
  let adminSearchTimer = null;
  els.adminFilterSearch.addEventListener('input', () => {
    clearTimeout(adminSearchTimer);
    adminSearchTimer = setTimeout(() => loadAdminStatsAndMessages(), 250);
  });
  els.btnAdminRefreshMsgs.addEventListener('click', () => {
    runRefreshWithAnim(els.btnAdminRefreshMsgs, () => loadAdminStatsAndMessages());
  });

  // Admin Domains
  els.adminAddDomainForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = els.inputNewDomains.value.trim();
    if (!raw) {
      showToast('Masukkan minimal satu domain.', 'error');
      return;
    }
    try {
      const res = await apiFetch('/api/admin/domains', {
        method: 'POST',
        admin: true,
        body: JSON.stringify({
          domains: raw,
          status: els.selectNewDomainStatus.value,
          tier: els.selectNewDomainTier?.value || 'premium',
          notes: els.inputNewDomainNotes.value.trim(),
        }),
      });
      els.inputNewDomains.value = '';
      els.inputNewDomainNotes.value = '';
      state.adminDomains = res.domains || [];
      renderAdminDomainsTable();
      syncAdminDomainDropdowns();
      await Promise.all([refreshPublicDomains(), loadAdminStatsAndMessages()]);

      const summary = [];
      if (res.added?.length) summary.push(`${res.added.length} ditambahkan`);
      if (res.skipped?.length) summary.push(`${res.skipped.length} sudah ada`);
      if (res.invalid?.length) summary.push(`${res.invalid.length} tidak valid`);
      showToast(`Domain diproses: ${summary.join(', ')}`, 'success');
    } catch (err) {
      showToast(`Gagal menambahkan domain: ${err.message}`, 'error');
    }
  });

  els.adminDomainsTbody.addEventListener('change', async (e) => {
    const tierSel = e.target.closest('[data-domain-tier-id]');
    if (tierSel) {
      try {
        const res = await apiFetch(`/api/admin/domains/${tierSel.dataset.domainTierId}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ tier: tierSel.value }),
        });
        state.adminDomains = res.domains || [];
        renderAdminDomainsTable();
        syncAdminDomainDropdowns();
        await refreshPublicDomains();
        showToast('Paket akses domain diperbarui.', 'success');
      } catch (err) {
        showToast(`Gagal mengubah paket domain: ${err.message}`, 'error');
      }
      return;
    }

    const statusSel = e.target.closest('[data-domain-status-id]');
    if (statusSel) {
      try {
        const res = await apiFetch(`/api/admin/domains/${statusSel.dataset.domainStatusId}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ status: statusSel.value }),
        });
        state.adminDomains = res.domains || [];
        renderAdminDomainsTable();
        syncAdminDomainDropdowns();
        await Promise.all([refreshPublicDomains(), loadAdminStatsAndMessages()]);
        showToast('Status domain diperbarui.', 'success');
      } catch (err) {
        showToast(`Gagal mengubah status: ${err.message}`, 'error');
      }
      return;
    }

    const notesInput = e.target.closest('[data-domain-notes-id]');
    if (notesInput) {
      try {
        await apiFetch(`/api/admin/domains/${notesInput.dataset.domainNotesId}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ notes: notesInput.value }),
        });
        showToast('Catatan domain disimpan.');
      } catch (err) {
        showToast(`Gagal menyimpan catatan: ${err.message}`, 'error');
      }
    }
  });

  els.adminDomainsTbody.addEventListener('click', async (e) => {
    const defBtn = e.target.closest('[data-domain-default]');
    if (defBtn) {
      try {
        const res = await apiFetch(`/api/admin/domains/${defBtn.dataset.domainDefault}`, {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ isDefault: true }),
        });
        state.adminDomains = res.domains || [];
        renderAdminDomainsTable();
        syncAdminDomainDropdowns();
        await refreshPublicDomains();
        showToast('Domain default diperbarui.', 'success');
      } catch (err) {
        showToast(`Gagal mengubah domain default: ${err.message}`, 'error');
      }
      return;
    }

    const delBtn = e.target.closest('[data-domain-delete]');
    if (delBtn) {
      const id = delBtn.dataset.domainDelete;
      const name = delBtn.dataset.domainName;
      if (!(await amcConfirm({ title: 'Hapus domain?', message: `Domain ${name} akan dihapus dari daftar. Email lama tetap aman di arsip.` }))) return;
      try {
        const res = await apiFetch(`/api/admin/domains/${id}`, { method: 'DELETE', admin: true });
        await animateRemove(delBtn.closest('tr'));
        state.adminDomains = res.domains || [];
        renderAdminDomainsTable();
        syncAdminDomainDropdowns();
        await Promise.all([refreshPublicDomains(), loadAdminStatsAndMessages()]);
        showToast(`Domain ${name} dihapus.`);
      } catch (err) {
        showToast(`Gagal menghapus domain: ${err.message}`, 'error');
      }
    }
  });

  // Admin Settings & Simulator
  els.adminSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        admin: true,
        body: JSON.stringify({
          retentionHours: Number(els.selectRetentionHours.value),
          autoRegisterDomains: els.checkAutoRegister.checked,
          blockedUsernames: els.inputBlockedUsers.value,
        }),
      });
      await refreshPublicDomains();
      const saveBtn = els.adminSettingsForm.querySelector('button[type="submit"]');
      if (saveBtn) spawnSkySparkles(saveBtn, 5, 'sky');
      showToast('Pengaturan berhasil disimpan.', 'success');
    } catch (err) {
      showToast(`Gagal menyimpan pengaturan: ${err.message}`, 'error');
    }
  });

  els.btnAdminPurge.addEventListener('click', async () => {
    await runRefreshWithAnim(els.btnAdminPurge, async () => {
      try {
        const res = await apiFetch('/api/admin/purge', {
          method: 'POST',
          admin: true,
          body: JSON.stringify({}),
        });
        showToast(`${res.purged || 0} pesan kedaluwarsa dibersihkan.`);
        await Promise.all([loadAdminStatsAndMessages(), loadAdminMailboxes()]);
      } catch (err) {
        showToast(`Gagal membersihkan pesan: ${err.message}`, 'error');
      }
    });
  });

  els.adminSimForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const to = els.inputAdminSimTo.value.trim().toLowerCase();
    const scenario = els.selectAdminSimType.value;
    if (!to) {
      showToast('Belum ada email aktif untuk dikirimi uji coba.', 'error');
      return;
    }
    const simBtn = els.adminSimForm.querySelector('button[type="submit"]');
    try {
      await apiFetch('/api/simulate', {
        method: 'POST',
        admin: true,
        body: JSON.stringify({ recipient: to, scenario }),
      });
      if (simBtn) spawnSkySparkles(simBtn, 5, 'sky');
      showToast(`Uji coba ${scenario} terkirim ke ${to}`, 'success');
      await Promise.all([loadAdminStatsAndMessages(), loadAdminMailboxes()]);
    } catch (err) {
      showToast(`Gagal mengirim uji coba: ${err.message}`, 'error');
    }
  });

  // Outbound Email Composer Events
  document.querySelectorAll('[data-compose-from-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setComposeFromMode(btn.dataset.composeFromMode);
    });
  });

  document.querySelectorAll('[data-compose-body-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setComposeBodyMode(btn.dataset.composeBodyMode);
    });
  });

  if (els.inputComposeFromName && els.inputComposeFromNameCustom) {
    els.inputComposeFromName.addEventListener('input', () => {
      els.inputComposeFromNameCustom.value = els.inputComposeFromName.value;
    });
    els.inputComposeFromNameCustom.addEventListener('input', () => {
      els.inputComposeFromName.value = els.inputComposeFromNameCustom.value;
    });
  }

  if (els.btnComposeToggleExtra && els.composeExtraFields) {
    els.btnComposeToggleExtra.addEventListener('click', () => {
      const hiddenNow = els.composeExtraFields.classList.toggle('hidden');
      els.btnComposeToggleExtra.setAttribute('aria-expanded', String(!hiddenNow));
    });
  }

  if (els.btnComposeCancelReply) {
    els.btnComposeCancelReply.addEventListener('click', clearComposeReplyContext);
  }

  if (els.btnComposePreviewHtml && els.composeHtmlPreviewWrap) {
    els.btnComposePreviewHtml.addEventListener('click', () => {
      const hiddenNow = els.composeHtmlPreviewWrap.classList.toggle('hidden');
      if (!hiddenNow) {
        updateComposeHtmlPreview();
      }
    });
  }

  if (els.inputComposeBody) {
    els.inputComposeBody.addEventListener('input', () => {
      if (state.composeBodyMode === 'html' && els.composeHtmlPreviewWrap && !els.composeHtmlPreviewWrap.classList.contains('hidden')) {
        updateComposeHtmlPreview();
      }
    });
  }

  if (els.btnComposeAddFile && els.inputComposeFiles) {
    els.btnComposeAddFile.addEventListener('click', () => els.inputComposeFiles.click());
    els.inputComposeFiles.addEventListener('change', (e) => {
      handleComposeFileSelection(e.target.files);
    });
  }

  if (els.composeAttachmentsList) {
    els.composeAttachmentsList.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('[data-remove-att-idx]');
      if (!rmBtn) return;
      const idx = Number(rmBtn.dataset.removeAttIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < state.composeAttachments.length) {
        state.composeAttachments.splice(idx, 1);
        renderComposeAttachments();
      }
    });
  }

  if (els.btnComposeReset) {
    els.btnComposeReset.addEventListener('click', () => {
      resetComposeForm({ keepSender: true });
      showToast('Formulir kirim dibersihkan.');
    });
  }

  if (els.adminComposeForm) {
    els.adminComposeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.composeSending) return;
      showComposeFeedback('', '');

      let fromAddress = '';
      let fromName = '';
      let registerMailbox = false;

      if (state.composeFromMode === 'mailbox') {
        fromAddress = String(els.selectComposeFromMailbox?.value || '').trim().toLowerCase();
        fromName = String(els.inputComposeFromName?.value || '').trim();
        if (!fromAddress) {
          showComposeFeedback('error', 'Pilih alamat email terdaftar atau beralih ke mode "Username @ Domain".');
          return;
        }
      } else {
        const rawUser = String(els.inputComposeFromUser?.value || '').trim().toLowerCase();
        const dom = String(els.selectComposeFromDomain?.value || '').trim().toLowerCase();
        fromName = String(els.inputComposeFromNameCustom?.value || '').trim();
        registerMailbox = Boolean(els.checkComposeRegisterMb?.checked);
        if (!rawUser) {
          showComposeFeedback('error', 'Masukkan username pengirim terlebih dahulu.');
          els.inputComposeFromUser?.focus();
          return;
        }
        fromAddress = rawUser.includes('@') ? rawUser : `${rawUser}@${dom}`;
      }

      const to = String(els.inputComposeTo?.value || '').trim();
      const cc = String(els.inputComposeCc?.value || '').trim();
      const bcc = String(els.inputComposeBcc?.value || '').trim();
      const replyTo = String(els.inputComposeReplyto?.value || '').trim();
      const subject = String(els.inputComposeSubject?.value || '').trim();
      const bodyRaw = String(els.inputComposeBody?.value || '');

      if (!to) {
        showComposeFeedback('error', 'Masukkan minimal satu alamat tujuan (Kepada).');
        els.inputComposeTo?.focus();
        return;
      }
      if (!subject) {
        showComposeFeedback('error', 'Subjek email wajib diisi.');
        els.inputComposeSubject?.focus();
        return;
      }
      if (!bodyRaw.trim()) {
        showComposeFeedback('error', 'Isi pesan email tidak boleh kosong.');
        els.inputComposeBody?.focus();
        return;
      }

      const payload = {
        fromAddress,
        fromName,
        to,
        cc,
        bcc,
        replyTo,
        subject,
        registerMailbox,
        textBody: state.composeBodyMode === 'text' ? bodyRaw : '',
        htmlBody: state.composeBodyMode === 'html' ? bodyRaw : '',
        inReplyTo: state.composeReplyContext?.inReplyTo || '',
        references: state.composeReplyContext?.references || '',
        attachments: state.composeAttachments,
      };

      state.composeSending = true;
      if (els.btnComposeSubmit) els.btnComposeSubmit.disabled = true;
      if (els.btnComposeSubmitLabel) els.btnComposeSubmitLabel.textContent = 'Mengirim...';

      try {
        const res = await apiFetch('/api/admin/send', {
          method: 'POST',
          admin: true,
          body: JSON.stringify(payload),
        });
        if (els.btnComposeSubmit) spawnSkySparkles(els.btnComposeSubmit, 6, 'mint');
        const provLabel = formatProviderLabel(res.provider);
        const msgIdNote = res.messageId ? ` · ID: ${res.messageId}` : '';
        showToast(`Email berhasil dikirim via ${provLabel}!`, 'success');
        resetComposeForm({ keepSender: true });
        showComposeFeedback('success', `Email dari ${fromAddress} ke ${to} berhasil dikirim melalui ${provLabel}${msgIdNote}.`);
        await Promise.all([
          loadAdminSentEmails({ silent: true }),
          loadAdminStatsAndMessages({ silent: true }),
          registerMailbox ? loadAdminMailboxes() : Promise.resolve(),
        ]);
      } catch (err) {
        const needsConfig =
          err.code === 'E_RECIPIENT_PLAN_RESTRICTED' ||
          err.code === 'E_SENDER_DOMAIN_NOT_AVAILABLE' ||
          err.code === 'E_SENDER_DOMAIN_NOT_CONFIGURED' ||
          err.code === 'NO_PROVIDER_CONFIGURED' ||
          err.code === 'BREVO_KEY_MISSING' ||
          err.code === 'RESEND_KEY_MISSING' ||
          err.code === 'SMTP_CONFIG_INCOMPLETE';
        showComposeFeedback('error', err.message || 'Gagal mengirim email.', { showSettingsBtn: needsConfig });
        showToast(`Gagal mengirim email: ${err.message}`, 'error');
        await Promise.all([
          loadAdminSentEmails({ silent: true }),
          loadAdminStatsAndMessages({ silent: true }),
        ]);
      } finally {
        state.composeSending = false;
        if (els.btnComposeSubmit) els.btnComposeSubmit.disabled = false;
        if (els.btnComposeSubmitLabel) els.btnComposeSubmitLabel.textContent = 'Kirim Email Sekarang';
      }
    });
  }

  // Sent Emails History Filters & Actions
  if (els.adminSentFilterDomain) {
    els.adminSentFilterDomain.addEventListener('change', () => loadAdminSentEmails());
  }
  if (els.adminSentFilterStatus) {
    els.adminSentFilterStatus.addEventListener('change', () => loadAdminSentEmails());
  }
  let sentSearchTimer = null;
  if (els.adminSentFilterSearch) {
    els.adminSentFilterSearch.addEventListener('input', () => {
      clearTimeout(sentSearchTimer);
      sentSearchTimer = setTimeout(() => loadAdminSentEmails(), 240);
    });
  }
  if (els.btnAdminRefreshSent) {
    els.btnAdminRefreshSent.addEventListener('click', () => {
      runRefreshWithAnim(els.btnAdminRefreshSent, () => loadAdminSentEmails());
    });
  }

  const reuseSentEmail = async (sentId) => {
    try {
      const res = await apiFetch(`/api/admin/sent/${encodeURIComponent(sentId)}`, { admin: true });
      const item = res.email;
      closeSentDetailModal();
      openComposeWithPrefill({
        fromAddress: item.fromAddress,
        fromName: item.fromName || '',
        to: item.to || [],
        cc: item.cc || [],
        bcc: item.bcc || [],
        replyTo: item.replyTo || '',
        subject: item.subject || '',
        bodyMode: item.htmlBody && !item.textBody ? 'html' : 'text',
        textBody: item.textBody || '',
        htmlBody: item.htmlBody || '',
      });
      showToast('Data email dimuat ke formulir kirim.');
    } catch (err) {
      showToast(`Gagal memuat ulang email: ${err.message}`, 'error');
    }
  };

  const deleteSentHistoryItem = async (sentId, rowEl = null) => {
    if (!(await amcConfirm({ title: 'Hapus riwayat terkirim?', message: 'Catatan email keluar ini akan dihapus permanen dari riwayat.' }))) return;
    try {
      await apiFetch(`/api/admin/sent/${encodeURIComponent(sentId)}`, { method: 'DELETE', admin: true });
      if (rowEl) await animateRemove(rowEl);
      closeSentDetailModal();
      await Promise.all([loadAdminSentEmails({ silent: true }), loadAdminStatsAndMessages({ silent: true })]);
      showToast('Riwayat email terkirim dihapus.');
    } catch (err) {
      showToast(`Gagal menghapus riwayat: ${err.message}`, 'error');
    }
  };

  if (els.adminSentTbody) {
    els.adminSentTbody.addEventListener('click', async (e) => {
      const viewBtn = e.target.closest('[data-sent-view]');
      if (viewBtn) {
        openSentDetailModal(viewBtn.dataset.sentView);
        return;
      }
      const reuseBtn = e.target.closest('[data-sent-reuse]');
      if (reuseBtn) {
        await reuseSentEmail(reuseBtn.dataset.sentReuse);
        return;
      }
      const delBtn = e.target.closest('[data-sent-delete]');
      if (delBtn) {
        await deleteSentHistoryItem(delBtn.dataset.sentDelete, delBtn.closest('tr'));
      }
    });
  }

  if (els.btnCloseSentDetail) {
    els.btnCloseSentDetail.addEventListener('click', closeSentDetailModal);
  }
  if (els.sentDetailModal) {
    els.sentDetailModal.addEventListener('click', (e) => {
      if (e.target === els.sentDetailModal) closeSentDetailModal();
    });
  }
  if (els.sentDetailBody) {
    els.sentDetailBody.addEventListener('click', async (e) => {
      const reuseBtn = e.target.closest('[data-modal-sent-reuse]');
      if (reuseBtn) {
        await reuseSentEmail(reuseBtn.dataset.modalSentReuse);
        return;
      }
      const delBtn = e.target.closest('[data-modal-sent-delete]');
      if (delBtn) {
        await deleteSentHistoryItem(delBtn.dataset.modalSentDelete);
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.sentDetailModal && !els.sentDetailModal.classList.contains('hidden')) {
      closeSentDetailModal();
    }
  });

  // Outbound Provider Settings Events
  if (els.selectOutboundProvider) {
    els.selectOutboundProvider.addEventListener('change', syncOutboundProviderPanels);
  }

  if (els.adminOutboundForm) {
    els.adminOutboundForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const body = {
          provider: els.selectOutboundProvider?.value || 'auto',
          defaultFromName: els.inputOutboundFromName?.value.trim() || '',
          smtpHost: els.inputOutboundSmtpHost?.value.trim() || '',
          smtpPort: Number(els.inputOutboundSmtpPort?.value || 465),
          smtpSecure: els.selectOutboundSmtpSecure?.value || 'auto',
          smtpUser: els.inputOutboundSmtpUser?.value.trim() || '',
        };
        const brevoVal = els.inputOutboundBrevoKey?.value.trim() || '';
        const resendVal = els.inputOutboundResendKey?.value.trim() || '';
        const smtpPassVal = els.inputOutboundSmtpPass?.value || '';
        if (brevoVal) body.brevoApiKey = brevoVal;
        if (resendVal) body.resendApiKey = resendVal;
        if (smtpPassVal) body.smtpPass = smtpPassVal;

        const res = await apiFetch('/api/admin/outbound-config', {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify(body),
        });
        if (els.inputOutboundBrevoKey) els.inputOutboundBrevoKey.value = '';
        if (els.inputOutboundResendKey) els.inputOutboundResendKey.value = '';
        if (els.inputOutboundSmtpPass) els.inputOutboundSmtpPass.value = '';
        applyOutboundConfig(res.config);
        const saveBtn = $('btn-save-outbound-config');
        if (saveBtn) spawnSkySparkles(saveBtn, 5, 'sky');
        showToast('Konfigurasi pengiriman email berhasil disimpan.', 'success');
      } catch (err) {
        showToast(`Gagal menyimpan konfigurasi kirim: ${err.message}`, 'error');
      }
    });
  }

  if (els.btnClearBrevoKey) {
    els.btnClearBrevoKey.addEventListener('click', async () => {
      if (!(await amcConfirm({ title: 'Hapus Brevo API Key?', message: 'Brevo API Key tersimpan akan dihapus dari pengaturan.' }))) return;
      try {
        const res = await apiFetch('/api/admin/outbound-config', {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ clearBrevoKey: true }),
        });
        applyOutboundConfig(res.config);
        showToast('Brevo API Key dihapus.');
      } catch (err) {
        showToast(`Gagal menghapus key: ${err.message}`, 'error');
      }
    });
  }

  if (els.btnClearResendKey) {
    els.btnClearResendKey.addEventListener('click', async () => {
      if (!(await amcConfirm({ title: 'Hapus Resend API Key?', message: 'Resend API Key tersimpan akan dihapus dari pengaturan.' }))) return;
      try {
        const res = await apiFetch('/api/admin/outbound-config', {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ clearResendKey: true }),
        });
        applyOutboundConfig(res.config);
        showToast('Resend API Key dihapus.');
      } catch (err) {
        showToast(`Gagal menghapus key: ${err.message}`, 'error');
      }
    });
  }

  if (els.btnClearSmtpPass) {
    els.btnClearSmtpPass.addEventListener('click', async () => {
      if (!(await amcConfirm({ title: 'Hapus Password SMTP?', message: 'Password SMTP tersimpan akan dihapus dari pengaturan.' }))) return;
      try {
        const res = await apiFetch('/api/admin/outbound-config', {
          method: 'PATCH',
          admin: true,
          body: JSON.stringify({ clearSmtpPass: true }),
        });
        applyOutboundConfig(res.config);
        showToast('Password SMTP dihapus.');
      } catch (err) {
        showToast(`Gagal menghapus password SMTP: ${err.message}`, 'error');
      }
    });
  }
}

/* Custom AMC Dropdown Engine (order.amc.web.id sky blue design) */
const dropdownRegistry = new WeakMap();
let activeDropdown = null;
let dropdownEngineInitialized = false;

const DROPDOWN_ICONS = {
  domain:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>',
  type:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>',
  retention:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  sim:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>',
  chevron:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"></polyline></svg>',
  check:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8"><polyline points="20 6 9 17 4 12"></polyline></svg>',
};

function getDropdownPortal() {
  let portal = document.getElementById('amc-dd-portal');
  if (!portal) {
    portal = document.createElement('div');
    portal.id = 'amc-dd-portal';
    portal.className = 'amc-dd-portal';
    document.body.appendChild(portal);
  }
  return portal;
}

function parseDropdownOption(rawText, kind) {
  const txt = String(rawText || '').trim();
  if (txt.endsWith(' (Default)')) {
    return { label: txt.slice(0, -10).trim(), tag: 'Default', dot: '' };
  }
  if (kind === 'domain') {
    if (txt.endsWith(' (active)')) return { label: txt.slice(0, -9).trim(), tag: 'Aktif', dot: 'active' };
    if (txt.endsWith(' (pending)')) return { label: txt.slice(0, -10).trim(), tag: 'Pending', dot: 'pending' };
    if (txt.endsWith(' (disabled)')) return { label: txt.slice(0, -11).trim(), tag: 'Nonaktif', dot: 'disabled' };
  }
  return { label: txt, tag: '', dot: '' };
}

function getStatusKey(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'active' || v === 'pending' || v === 'disabled') return v;
  return '';
}

function renderDropdownLeading(kind, value, isTable) {
  if (kind === 'status') {
    const sk = getStatusKey(value) || 'active';
    return `<span class="amc-dd-dot is-${sk}" aria-hidden="true"></span>`;
  }
  if (isTable) return '';
  const svg = DROPDOWN_ICONS[kind] || DROPDOWN_ICONS.domain;
  return `<span class="amc-dd-leading" aria-hidden="true">${svg}</span>`;
}

function closeActiveDropdown({ returnFocus = false } = {}) {
  if (!activeDropdown) return;
  const { wrapper, trigger, menu } = activeDropdown;
  wrapper.classList.remove('is-open');
  trigger.setAttribute('aria-expanded', 'false');
  if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
  activeDropdown = null;
  if (returnFocus && document.body.contains(trigger)) {
    trigger.focus();
  }
}

function positionDropdownMenu(trigger, menu, kind = 'type') {
  const rect = trigger.getBoundingClientRect();
  const preferredMin = kind === 'domain' || kind === 'sim' ? 276 : 228;
  const minW = Math.max(rect.width, preferredMin);
  const maxW = Math.min(368, window.innerWidth - 24);
  menu.style.width = `${Math.min(Math.max(minW, rect.width), maxW)}px`;

  const mRect = menu.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const spaceAbove = rect.top - 12;

  let top = rect.bottom + 8;
  menu.classList.remove('is-up');
  if (spaceBelow < mRect.height && spaceAbove > spaceBelow) {
    top = Math.max(12, rect.top - mRect.height - 8);
    menu.classList.add('is-up');
  } else if (top + mRect.height > window.innerHeight - 10) {
    top = Math.max(12, window.innerHeight - mRect.height - 10);
  }

  const maxLeft = Math.max(12, window.innerWidth - mRect.width - 12);
  const left = Math.min(Math.max(12, rect.left), maxLeft);

  menu.style.top = `${Math.round(top)}px`;
  menu.style.left = `${Math.round(left)}px`;
}

function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.tagName !== 'SELECT') return null;
  if (dropdownRegistry.has(selectEl)) return dropdownRegistry.get(selectEl);

  const isTable = selectEl.classList.contains('table-control');
  const isHeroDomain = selectEl.classList.contains('domain-select');

  const wrapper = document.createElement('div');
  wrapper.className = 'amc-dropdown';
  if (isTable) wrapper.classList.add('is-table');
  if (isHeroDomain) wrapper.classList.add('is-domain-hero');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'amc-dd-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (selectEl.id) {
    trigger.dataset.ddFor = selectEl.id;
  }

  selectEl.parentNode.insertBefore(wrapper, selectEl);
  wrapper.appendChild(selectEl);
  wrapper.appendChild(trigger);

  selectEl.classList.add('amc-native-select');
  selectEl.setAttribute('tabindex', '-1');
  selectEl.setAttribute('aria-hidden', 'true');

  const entry = { selectEl, wrapper, trigger, isTable };
  dropdownRegistry.set(selectEl, entry);

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (selectEl.disabled) return;
    if (activeDropdown && activeDropdown.selectEl === selectEl) {
      closeActiveDropdown({ returnFocus: true });
    } else {
      openDropdown(selectEl);
    }
  });

  trigger.addEventListener('keydown', (e) => {
    if (selectEl.disabled) return;
    if (activeDropdown && activeDropdown.selectEl === selectEl) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDropdown(selectEl);
    }
  });

  selectEl.addEventListener('change', () => {
    syncCustomDropdown(selectEl);
  });

  syncCustomDropdown(selectEl);
  return entry;
}

function syncCustomDropdown(selectEl) {
  if (!selectEl || selectEl.tagName !== 'SELECT') return;
  const entry = dropdownRegistry.get(selectEl) || enhanceSelect(selectEl);
  if (!entry) return;

  const { trigger, isTable } = entry;
  const kind = selectEl.dataset.ddKind || (selectEl.classList.contains('domain-select') ? 'domain' : 'type');
  const title = selectEl.dataset.ddTitle || 'Pilih Opsi';
  const selectedOpt = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
  const rawLabel = selectedOpt ? selectedOpt.textContent : 'Memuat...';
  const selectedVal = selectedOpt ? selectedOpt.value : '';
  const parsed = parseDropdownOption(rawLabel, kind);

  trigger.disabled = Boolean(selectEl.disabled);
  trigger.setAttribute('aria-label', `${title}: ${parsed.label}`);
  trigger.classList.remove('is-status-active', 'is-status-pending', 'is-status-disabled');
  if (kind === 'status') {
    const sk = getStatusKey(selectedVal);
    if (sk) trigger.classList.add(`is-status-${sk}`);
  }

  const leadingHtml = renderDropdownLeading(kind, selectedVal, isTable);
  const tagHtml = !isTable && parsed.tag ? `<span class="amc-dd-tag">${escapeHtml(parsed.tag)}</span>` : '';

  trigger.innerHTML = `
    <span class="amc-dd-trigger-main">
      ${leadingHtml}
      <span class="amc-dd-value">${escapeHtml(parsed.label)}</span>
      ${tagHtml}
    </span>
    <span class="amc-dd-caret" aria-hidden="true">${DROPDOWN_ICONS.chevron}</span>
  `;
}

function openDropdown(selectEl) {
  const entry = dropdownRegistry.get(selectEl) || enhanceSelect(selectEl);
  if (!entry) return;

  closeActiveDropdown();

  const { wrapper, trigger } = entry;
  const kind = selectEl.dataset.ddKind || 'type';
  const title = selectEl.dataset.ddTitle || 'Pilih Opsi';
  const options = Array.from(selectEl.options);
  if (options.length === 0) return;

  const menu = document.createElement('div');
  menu.className = 'amc-dd-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', title);

  const head = document.createElement('div');
  head.className = 'amc-dd-head';
  head.innerHTML = `<span>${escapeHtml(title)}</span><span class="amc-dd-count">${options.length} opsi</span>`;
  menu.appendChild(head);

  const list = document.createElement('div');
  list.className = 'amc-dd-list';

  let selectedIdx = Math.max(0, selectEl.selectedIndex);

  options.forEach((opt, idx) => {
    const isSelected = idx === selectedIdx;
    const parsed = parseDropdownOption(opt.textContent, kind);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `amc-dd-option ${isSelected ? 'is-selected is-focused' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    btn.dataset.ddValue = opt.value;
    btn.dataset.ddIndex = String(idx);
    btn.disabled = Boolean(opt.disabled);

    let leftIndicator = '';
    if (kind === 'status') {
      const sk = getStatusKey(opt.value) || 'active';
      leftIndicator = `<span class="amc-dd-dot is-${sk}" aria-hidden="true"></span>`;
    } else if (parsed.dot) {
      leftIndicator = `<span class="amc-dd-dot is-${parsed.dot}" aria-hidden="true"></span>`;
    }

    const tagHtml = parsed.tag ? `<span class="amc-dd-tag">${escapeHtml(parsed.tag)}</span>` : '';

    btn.innerHTML = `
      <span class="amc-dd-option-main">
        ${leftIndicator}
        <span class="amc-dd-option-label">${escapeHtml(parsed.label)}</span>
        ${tagHtml}
      </span>
      <span class="amc-dd-check" aria-hidden="true">${DROPDOWN_ICONS.check}</span>
    `;

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectDropdownValue(selectEl, opt.value);
    });

    btn.addEventListener('mouseenter', () => {
      setDropdownFocusIndex(idx);
    });

    list.appendChild(btn);
  });

  menu.appendChild(list);
  getDropdownPortal().appendChild(menu);

  wrapper.classList.add('is-open');
  trigger.setAttribute('aria-expanded', 'true');
  activeDropdown = { selectEl, wrapper, trigger, menu, list, focusedIndex: selectedIdx, openedAt: Date.now() };

  positionDropdownMenu(trigger, menu, kind);
  const activeBtn = list.children[selectedIdx];
  if (activeBtn) {
    const top = activeBtn.offsetTop;
    const bottom = top + activeBtn.offsetHeight;
    if (bottom > list.clientHeight) {
      list.scrollTop = Math.max(0, top - 40);
    }
  }
}

function setDropdownFocusIndex(nextIdx) {
  if (!activeDropdown) return;
  const items = Array.from(activeDropdown.list.querySelectorAll('.amc-dd-option:not(:disabled)'));
  if (items.length === 0) return;
  const clamped = ((nextIdx % items.length) + items.length) % items.length;
  activeDropdown.focusedIndex = clamped;
  items.forEach((el, idx) => {
    el.classList.toggle('is-focused', idx === clamped);
  });
  const el = items[clamped];
  const list = activeDropdown.list;
  if (el.offsetTop < list.scrollTop) {
    list.scrollTop = el.offsetTop - 6;
  } else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 6;
  }
}

function selectDropdownValue(selectEl, value) {
  const prev = selectEl.value;
  selectEl.value = value;
  syncCustomDropdown(selectEl);
  closeActiveDropdown({ returnFocus: true });
  if (prev !== value) {
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function syncCustomDropdowns(root = document) {
  const selects = root.querySelectorAll('select');
  selects.forEach((sel) => syncCustomDropdown(sel));
}

function initCustomDropdownEngine() {
  if (dropdownEngineInitialized) return;
  dropdownEngineInitialized = true;

  document.addEventListener('click', (e) => {
    const lbl = e.target.closest('label[for]');
    if (lbl) {
      const target = document.getElementById(lbl.getAttribute('for'));
      if (target && target.tagName === 'SELECT' && dropdownRegistry.has(target)) {
        e.preventDefault();
        const entry = dropdownRegistry.get(target);
        entry.trigger.focus();
        openDropdown(target);
        return;
      }
    }

    if (!activeDropdown) return;
    if (activeDropdown.menu.contains(e.target) || activeDropdown.wrapper.contains(e.target)) {
      return;
    }
    closeActiveDropdown();
  });

  document.addEventListener('keydown', (e) => {
    if (!activeDropdown) return;
    const items = Array.from(activeDropdown.list.querySelectorAll('.amc-dd-option:not(:disabled)'));
    if (e.key === 'Escape') {
      e.preventDefault();
      closeActiveDropdown({ returnFocus: true });
    } else if (e.key === 'Tab') {
      closeActiveDropdown();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setDropdownFocusIndex(activeDropdown.focusedIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setDropdownFocusIndex(activeDropdown.focusedIndex - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setDropdownFocusIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setDropdownFocusIndex(items.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const chosen = items[activeDropdown.focusedIndex];
      if (chosen) selectDropdownValue(activeDropdown.selectEl, chosen.dataset.ddValue);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const matchIdx = items.findIndex((el) => el.textContent.trim().toLowerCase().startsWith(ch));
      if (matchIdx >= 0) setDropdownFocusIndex(matchIdx);
    }
  });

  window.addEventListener('resize', () => closeActiveDropdown());
  window.addEventListener(
    'scroll',
    (e) => {
      if (!activeDropdown) return;
      if (Date.now() - activeDropdown.openedAt < 180) return;
      if (activeDropdown.menu.contains(e.target)) return;
      closeActiveDropdown();
    },
    true
  );
}

async function init() {
  els.footerYear.textContent = String(new Date().getFullYear());
  const searchParams = new URLSearchParams(window.location.search);
  const shareParam = (searchParams.get('share') || '').trim();
  const urlEmail = (searchParams.get('email') || '').trim();

  state.publicTool = shareParam ? '2fa' : resolveToolFromLocation();

  syncThemeUI();
  loadTwoFaLocalState();
  syncUserAuthUI();
  initCustomDropdownEngine();
  syncCustomDropdowns();
  syncPublicToolPanels();
  renderSavedTwoFaList();
  renderTwoFaSharesList();
  startTwoFaEpochLoop();

  try {
    state.adminToken = sessionStorage.getItem(STORAGE_KEYS.adminToken) || '';
  } catch {}

  try {
    state.userToken = localStorage.getItem(STORAGE_KEYS.userToken) || '';
  } catch {}

  bindEvents();
  selectCheckoutPlan('premium');

  if (shareParam) {
    loadSharedTwoFaFromUrl(shareParam);
  }

  try {
    const [, domRes] = await Promise.all([
      apiFetch('/api/health'),
      apiFetch('/api/domains', { withOptionalUser: true, withOptionalAdmin: true }),
      loadPublicPlans({ silent: true }),
    ]);

    state.domains = domRes.domains || [];
    state.defaultDomain = domRes.defaultDomain;
    state.retentionHours = domRes.retentionHours;
    state.blockedUsernames = domRes.blockedUsernames || [];
    state.freeDomains = domRes.freeDomains || [];

    if (state.userToken) {
      try {
        const userSess = await apiFetch('/api/user/session', { user: true });
        if (userSess?.user) {
          state.userAuthenticated = true;
          state.userProfile = userSess.user;
          state.userSubscription = userSess.subscription || null;
          await Promise.all([
            loadUserCloudTwoFa({ silent: true }),
            loadUserMailboxes({ silent: true }),
            loadUserOrders({ silent: true }),
          ]);
        }
      } catch {
        clearUserSessionLocal();
        syncUserAuthUI();
      }
    }

    if (state.adminToken) {
      try {
        const sess = await apiFetch('/api/admin/session', { admin: true });
        state.adminAuthenticated = true;
        state.adminDefaultPin = Boolean(sess.isDefaultPin);
        if (state.publicTool === '2fa') state.adminView = 'tool-2fa';
        else if (state.publicTool === 'pricing') state.adminView = 'tool-pricing';
        else if (urlEmail) state.adminView = 'reader';
      } catch {
        state.adminToken = '';
        state.adminAuthenticated = false;
      }
    }

    renderDomainControls();
    syncModeShell();
    syncUserAuthUI();
    renderUserMailboxStrip();
    renderPricingPage();

    if (state.adminAuthenticated) {
      await loadAdminAll();
    }

    let savedAddr = '';
    try { savedAddr = localStorage.getItem(STORAGE_KEYS.activeAddress) || ''; } catch {}
    const candidate = (urlEmail || savedAddr).trim().toLowerCase();

    if (candidate.includes('@')) {
      const [u, d] = candidate.split('@');
      if (LOCAL_PART_REGEX.test(u) && state.domains.some((dom) => dom.domain === d)) {
        setActiveAddress(u, d, { pushUrl: Boolean(urlEmail) && state.publicTool === 'inbox' });
      } else {
        updateAddressActionButtons();
        renderInboxList();
      }
    } else {
      updateAddressActionButtons();
      renderInboxList();
    }

    startPollingLoop();
  } catch (err) {
    state.inboxError = err.message;
    renderInboxList();
    showToast(`Gagal menginisialisasi AMC Mail: ${err.message}`, 'error');
  }
}

init();
