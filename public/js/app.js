// E-Office UISI frontend: login + division workspace (FR-10). Plain ES modules, no build step.
// Routes (hash based): #/login, #/ (beranda), #/dokumen, #/dokumen/:id, #/dokumen/:id/edit, #/buat,
// #/admin (users), #/admin/divisi (admins only)

const root = document.getElementById('root');
const TZ = 'Asia/Jakarta';
const EDITABLE = ['DRAFT', 'REVISION_REQUESTED', 'REJECTED'];
const CANCELLABLE = ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'REJECTED'];
const STATUS_LABEL = {
  DRAFT: 'Draf',
  SUBMITTED: 'Menunggu Persetujuan',
  REVISION_REQUESTED: 'Perlu Revisi',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
};
const ACTION_LABEL = {
  CREATE: 'Draf dibuat',
  UPDATE: 'Draf diperbarui',
  SUBMIT: 'Diajukan untuk persetujuan',
  RESUBMIT: 'Diajukan ulang setelah revisi',
  REQUEST_REVISION: 'Dikembalikan untuk revisi',
  REJECT: 'Ditolak',
  CANCEL: 'Dibatalkan',
  APPROVE: 'Disetujui',
  SEND_KORIN: 'Dikirim sebagai KORIN ke divisi lain',
};

// ---------- Icons (lucide, MIT) ----------
const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const I = {
  mail: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>'),
  lock: svg('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  arrow: svg('<path d="M5 12h14M12 5l7 7-7 7"/>'),
  arrowLeft: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  arrowUpRight: svg('<path d="M7 17 17 7M7 7h10v10"/>'),
  alert: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>'),
  x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  file: svg('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/>'),
  filePlus: svg('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6M12 18v-6M9 15h6"/>'),
  grid: svg('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>'),
  folder: svg('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  logout: svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  clock: svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
  search: svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  bold: svg('<path d="M6 12h9a4 4 0 0 1 0 8H6V4h8a4 4 0 0 1 0 8"/>'),
  italic: svg('<path d="M19 4h-9M14 20H5M15 4 9 20"/>'),
  heading: svg('<path d="M6 12h12M6 20V4M18 20V4"/>'),
  list: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  listOrdered: svg('<path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>'),
  pilcrow: svg('<path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13"/>'),
  shield: svg('<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>'),
  key: svg('<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>'),
  pencil: svg('<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>'),
  trash: svg('<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2M10 11v6M14 11v6"/>'),
  copy: svg('<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
  inbox: svg('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'),
};
const GOOGLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z"/></svg>`;

// ---------- Helpers ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (sel, el = root) => el.querySelector(sel);
const $$ = (sel, el = root) => [...el.querySelectorAll(sel)];
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const ROLE_LABEL = { STAFF: 'Staf', HEAD: 'Kepala Divisi', STUDENT_AFFAIRS_HEAD: 'Kepala Kemahasiswaan' };
const roleLabel = (u) => ({
  HEAD: `Kepala ${u.division_name}`,
  STUDENT_AFFAIRS_HEAD: 'Kepala Kemahasiswaan',
}[u.role] ?? `Staf ${u.division_name}`);
const parseDate = (v) => (v ? new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? '' : 'Z')) : null);

function fmtDate(v) {
  const d = parseDate(v);
  if (!d) return '—';
  const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).format(d);
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).format(d);
  return `${date}, ${time.replace(':', '.')}`;
}
function fmtLongDate(d = new Date()) {
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric', timeZone: TZ }).format(d);
}
function hoursSince(v) {
  const d = parseDate(v);
  return d ? (Date.now() - d.getTime()) / 36e5 : 0;
}
function relTime(v) {
  const h = hoursSince(v);
  if (!v) return '';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} menit lalu`;
  if (h < 48) return `${Math.floor(h)} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}
const dayKey = (v) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(parseDate(v) ?? new Date());
const isToday = (v) => !!v && dayKey(v) === dayKey(new Date().toISOString());
const statusPill = (s) => `<span class="pill ${esc(s)}">${esc(STATUS_LABEL[s] ?? s)}</span>`;

// Rich-text content is stored as HTML; only a small tag allowlist is ever rendered.
const ALLOWED_TAGS = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html ?? ''}</body>`, 'text/html');
  const clean = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE || !ALLOWED_TAGS.has(child.tagName)) {
        if (child.nodeType === Node.ELEMENT_NODE && !['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(child.tagName)) {
          clean(child);
          child.replaceWith(...child.childNodes);
        } else {
          child.remove();
        }
        continue;
      }
      for (const attr of [...child.attributes]) child.removeAttribute(attr.name);
      clean(child);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

// ---------- Session + API ----------
const store = {
  get() {
    try { return JSON.parse(localStorage.getItem('eoffice.session') || sessionStorage.getItem('eoffice.session') || 'null'); } catch { return null; }
  },
  set(session, remember) {
    try {
      (remember ? localStorage : sessionStorage).setItem('eoffice.session', JSON.stringify(session));
    } catch { /* storage blocked: session lives in memory only */ }
    memorySession = session;
  },
  clear() {
    try { localStorage.removeItem('eoffice.session'); sessionStorage.removeItem('eoffice.session'); } catch { /* ignore */ }
    memorySession = null;
  },
};
let memorySession = store.get();

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (memorySession?.token) headers.Authorization = `Bearer ${memorySession.token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi Anda.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth/login') {
    store.clear();
    go('#/login');
    throw new ApiError(401, data.error || 'Sesi berakhir, silakan masuk kembali.');
  }
  if (!res.ok) throw new ApiError(res.status, data.error || `Terjadi kesalahan (${res.status})`);
  return data;
}

let toastTimer;
function toast(message, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

// ---------- Login ----------
function renderLogin(ssoError = '') {
  document.title = 'Masuk · E-Office UISI';
  root.innerHTML = `
  <div class="login">
    <aside class="brand-panel">
      <div class="logo">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <div class="logo-text"><strong>E-Office UISI</strong><span>Workspace &amp; Workflow</span></div>
      </div>
      <div class="pitch">
        <p class="eyebrow">PERSURATAN DIGITAL UISI</p>
        <h1>Satu tempat untuk menyusun, menyetujui, dan mengarsipkan surat divisi.</h1>
        <ul class="highlights">
          <li><span class="tick">${I.check}</span>Workspace terpisah untuk setiap divisi</li>
          <li><span class="tick">${I.check}</span>Nomor arsip otomatis saat surat diajukan</li>
          <li><span class="tick">${I.check}</span>Persetujuan Kepala Divisi dalam satu antrean</li>
        </ul>
      </div>
      <footer>© ${new Date().getFullYear()} Universitas Internasional Semen Indonesia</footer>
    </aside>
    <main class="login-main">
      <section class="login-card" aria-labelledby="login-title">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <p class="welcome">Selamat datang di</p>
        <h2 id="login-title">E‑Office UISI</h2>
        <p class="lead">Masuk untuk mengelola persuratan sesuai peran dan divisi Anda.</p>
        <form class="login-form" novalidate>
          <div class="alert" id="login-error" role="alert" hidden>
            ${I.alert}<div><strong>Gagal masuk</strong><span id="login-error-text"></span></div>
          </div>
          <div class="field">
            <label for="email">Email UISI</label>
            <div class="input">${I.mail}<input id="email" name="email" type="email" autocomplete="username" placeholder="nama@uisi.ac.id" required></div>
          </div>
          <div class="field">
            <label for="password">Kata sandi</label>
            <div class="input">${I.lock}<input id="password" name="password" type="password" autocomplete="current-password" placeholder="Masukkan kata sandi" required>
              <button type="button" class="reveal" aria-pressed="false" aria-controls="password">${I.eye}<span>Tampilkan</span></button>
            </div>
          </div>
          <label class="check"><input type="checkbox" name="remember" checked> Ingat saya di perangkat ini</label>
          <button class="btn btn-primary btn-lg btn-block" type="submit"><span>Masuk</span>${I.arrow}</button>
        </form>
        <div class="divider">atau</div>
        <button type="button" class="btn btn-google" id="google">${GOOGLE}Masuk dengan Google UISI</button>
        <p class="login-help">Belum punya akun atau lupa kata sandi? Hubungi admin divisi Anda.</p>
      </section>
    </main>
  </div>`;

  const form = $('.login-form');
  const errBox = $('#login-error');
  const showError = (msg) => {
    $('#login-error-text').textContent = ` ${msg}`;
    errBox.hidden = false;
    $$('.input', form).forEach((el) => el.classList.add('is-invalid'));
  };
  $('.reveal').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const input = $('#password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.innerHTML = `${show ? I.eyeOff : I.eye}<span>${show ? 'Sembunyikan' : 'Tampilkan'}</span>`;
  });
  if (ssoError) {
    $('#login-error-text').textContent = ` ${ssoError}`;
    errBox.hidden = false;
  }
  const google = $('#google');
  // Always ask the server: if Google isn't configured there, it redirects back
  // to #/sso with the exact reason, shown in the error box above.
  google.addEventListener('click', () => {
    google.disabled = true;
    google.innerHTML = '<span class="spinner dark"></span>Mengalihkan ke Google…';
    location.href = '/api/auth/google';
  });
  form.addEventListener('input', () => {
    errBox.hidden = true;
    $$('.input', form).forEach((el) => el.classList.remove('is-invalid'));
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) return showError('Email dan kata sandi wajib diisi.');
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span><span>Memproses…</span>';
    try {
      const { token, user } = await api('/api/auth/login', { method: 'POST', body: { email, password } });
      store.set({ token, user }, form.remember.checked);
      go('#/');
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
      btn.innerHTML = `<span>Masuk</span>${I.arrow}`;
    }
  });
  $('#email').focus();
}

// ---------- Workspace shell ----------
function navItems(user) {
  return [
    { href: '#/buat', icon: I.filePlus, label: 'Buat Dokumen Baru', key: 'buat' },
    { href: '#/', icon: I.grid, label: user.role === 'HEAD' ? 'Beranda' : 'Surat Saya', key: 'home', badge: true },
    { href: '#/dokumen', icon: I.folder, label: 'Dokumen Divisi', key: 'dokumen' },
    { href: '#/korin', icon: I.inbox, label: 'Kotak Masuk KORIN', key: 'korin', badgeId: 'nav-korin-badge' },
    ...(user.is_admin ? [{ href: '#/admin', icon: I.shield, label: 'Admin', key: 'admin' }] : []),
  ];
}

function renderShell({ active, crumb, head = '', body = '' }) {
  const user = memorySession.user;
  root.innerHTML = `
  <div class="shell">
    <aside class="sidebar" aria-label="Navigasi">
      <div class="logo">
        <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
        <div class="logo-text"><strong>E-Office UISI</strong><span>Workspace &amp; Workflow</span></div>
      </div>
      <div class="side-block">
        <div class="division-card"><strong>${esc(user.division_name)}</strong><span>${esc(roleLabel(user))}</span></div>
        <label class="label" for="active-division">Divisi aktif</label>
        <select class="select" id="active-division" disabled>
          <option>${esc(user.division_name)} (${esc(user.division_code)})</option>
        </select>
        <p class="hint">Akun ini hanya mengakses workspace divisinya sendiri.</p>
      </div>
      <div class="menu-label">Menu</div>
      <nav class="nav">
        ${navItems(user).map((n) => `<a href="${n.href}" class="${n.key === active ? 'active' : ''}">${n.icon}<span>${n.label}</span>${n.badge ? '<span class="badge" id="nav-badge" hidden></span>' : ''}${n.badgeId ? `<span class="badge" id="${n.badgeId}" hidden></span>` : ''}</a>`).join('')}
      </nav>
      <div class="side-foot">
        <button type="button" id="logout">${I.logout}<span>Keluar</span></button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="crumbs">
          <button class="btn btn-ghost menu-btn" type="button" aria-label="Buka menu">${I.menu}</button>
          <span>Divisi ${esc(user.division_name)}</span><span>/</span><strong>${esc(crumb)}</strong>
        </div>
        <div class="user">
          <span class="avatar">${esc(initials(user.name))}</span>
          <div><strong>${esc(user.name)}</strong><span class="user-email">${esc(user.email)}</span><span>${esc(ROLE_LABEL[user.role] ?? user.role)} · Divisi ${esc(user.division_name)}</span></div>
        </div>
      </header>
      ${head}
      <div class="content">${body}</div>
    </div>
  </div>`;
  $('#logout').addEventListener('click', () => { store.clear(); go('#/login'); });
  $('.menu-btn').addEventListener('click', () => $('.shell').classList.toggle('nav-open'));
  loadBadge();
}

async function loadBadge() {
  const user = memorySession.user;
  try {
    const status = user.role === 'HEAD' ? 'SUBMITTED' : 'REVISION_REQUESTED';
    const { data } = await api(`/api/documents?status=${status}&limit=100`);
    const n = user.role === 'HEAD' ? data.length : data.filter((d) => d.created_by === user.id).length;
    const badge = document.getElementById('nav-badge');
    if (badge && n > 0) { badge.textContent = n >= 100 ? '99+' : n; badge.hidden = false; }
  } catch { /* badge is optional */ }
  loadKorinBadge();
}

// FR-11: unread letters in the division's KORIN inbox.
async function loadKorinBadge() {
  try {
    const { unread } = await api('/api/korin/inbox?limit=1');
    const badge = document.getElementById('nav-korin-badge');
    if (badge) { badge.textContent = unread >= 100 ? '99+' : unread; badge.hidden = !unread; }
  } catch { /* badge is optional */ }
}

const pageHead = (title, subtitle, action = '') => `
  <section class="page-head">
    <div><h1>${title}</h1><p id="page-sub">${subtitle}</p></div>
    ${action}
  </section>`;
const newDocButton = `<a class="btn btn-primary" href="#/buat">${I.plus}Buat Dokumen Baru</a>`;

// ---------- Document list pages ----------
// mode "queue": HEAD's approval queue; "mine": the user's own letters; "division": whole workspace.
async function renderList(mode) {
  const user = memorySession.user;
  const cfg = {
    queue: {
      title: 'Dokumen menunggu tinjauan Anda', crumb: 'Beranda', active: 'home',
      listTitle: 'Daftar dokumen menunggu tinjauan',
      listSub: `Divisi ${user.division_name} · Hanya dokumen menunggu persetujuan.`,
      emptyTitle: 'Tidak ada antrean surat yang perlu diproses saat ini',
      emptyText: 'Surat dari staf divisi Anda yang diajukan untuk persetujuan akan muncul di sini.',
    },
    mine: {
      title: 'Surat dan draf saya', crumb: 'Surat Saya', active: 'home',
      listTitle: 'Pengajuan surat saya',
      listSub: `Hanya surat milik ${user.name} di Divisi ${user.division_name}.`,
      emptyTitle: 'Belum ada surat',
      emptyText: 'Surat dan draf yang Anda buat akan muncul di sini. Mulai dengan membuat dokumen baru.',
    },
    division: {
      title: 'Dokumen divisi', crumb: 'Dokumen Divisi', active: 'dokumen',
      listTitle: `Workspace ${user.division_name}`,
      listSub: 'Semua surat divisi Anda. Draf hanya terlihat oleh pembuatnya.',
      emptyTitle: 'Belum ada dokumen di divisi ini',
      emptyText: 'Dokumen yang dibuat oleh anggota divisi akan muncul di sini.',
    },
  }[mode];

  const tabs = mode === 'division'
    ? [['all', 'Semua'], ['SUBMITTED', 'Menunggu'], ['REVISION_REQUESTED', 'Revisi'], ['APPROVED', 'Disetujui'], ['DRAFT', 'Draf']]
    : [['all', 'Semua'], ['today', 'Masuk hari ini'], ['overdue', 'Lewat 24 jam']];

  renderShell({
    active: cfg.active,
    crumb: cfg.crumb,
    head: pageHead(esc(cfg.title), 'Memuat data…', newDocButton),
    body: `
      <div class="alert" id="load-error" role="alert" hidden>${I.x}<div><strong>Terjadi kesalahan saat memuat data dari server</strong><span id="load-error-text"></span></div></div>
      <section class="stats" id="stats">${[1, 2, 3, 4].map(() => '<div class="stat"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:30%;height:28px;margin:10px 0"></div><div class="skeleton" style="width:70%"></div></div>').join('')}</section>
      <section class="card">
        <div class="card-head">
          <div><h2>${esc(cfg.listTitle)}</h2><p>${esc(cfg.listSub)}</p></div>
          <div class="tools">
            <div class="tabs" role="tablist">${tabs.map(([k, l], i) => `<button type="button" role="tab" data-tab="${k}" class="${i === 0 ? 'on' : ''}">${l} <span data-count="${k}">—</span></button>`).join('')}</div>
            <div class="input search">${I.search}<input type="search" placeholder="Cari judul atau pembuat surat" aria-label="Cari"></div>
            <label class="sort">Urutkan
              <select class="select"><option value="newest">Terbaru</option><option value="oldest">Terlama dulu</option></select>
            </label>
          </div>
        </div>
        <div id="list"><div class="state"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:40%"></div></div></div>
        <div class="card-foot"><span id="list-foot">Memuat…</span>${mode !== 'division' ? `<a class="link" href="#/dokumen">Lihat semua dokumen divisi ${I.arrowUpRight}</a>` : ''}</div>
      </section>`,
  });
  if (mode === 'queue') $('.sort select').value = 'oldest';

  let docs = [];
  let stats = {};
  const state = { tab: 'all', q: '', sort: $('.sort select').value };

  const dateOf = (d) => d.submitted_at || d.updated_at;
  const matchTab = (d, tab) => {
    if (tab === 'all') return true;
    if (tab === 'today') return isToday(dateOf(d));
    if (tab === 'overdue') return d.status === 'SUBMITTED' && hoursSince(d.submitted_at) > 24;
    return d.status === tab;
  };

  function draw() {
    const q = state.q.toLowerCase();
    let rows = docs.filter((d) => matchTab(d, state.tab))
      .filter((d) => !q || d.title.toLowerCase().includes(q) || d.created_by_name.toLowerCase().includes(q) || (d.archive_number ?? '').toLowerCase().includes(q));
    rows = rows.sort((a, b) => (parseDate(dateOf(a)) - parseDate(dateOf(b))) * (state.sort === 'oldest' ? 1 : -1));
    for (const [k] of tabs) {
      const el = $(`[data-count="${k}"]`);
      if (el) el.textContent = docs.filter((d) => matchTab(d, k)).length;
    }
    const list = $('#list');
    if (!docs.length) {
      list.innerHTML = `<div class="state"><div class="ic">${I.inbox}</div><h3>${esc(cfg.emptyTitle)}</h3><p>${esc(cfg.emptyText)}</p>
        ${mode === 'queue' ? '<span class="pill ok-chip">Antrean persetujuan kosong</span>' : `<a class="btn btn-primary" href="#/buat">${I.plus}Buat Dokumen Baru</a>`}</div>`;
    } else if (!rows.length) {
      list.innerHTML = `<div class="state"><div class="ic">${I.search}</div><h3>Tidak ada hasil</h3><p>Tidak ada dokumen yang cocok dengan filter atau pencarian Anda.</p></div>`;
    } else {
      list.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>Nomor Surat</th><th>Judul/Perihal</th><th>Pembuat</th><th>Tanggal Pengajuan</th><th>Status</th></tr></thead>
        <tbody>${rows.map((d) => `
          <tr data-id="${d.id}" tabindex="0">
            <td class="doc-no ${d.archive_number ? '' : 'pending'}">${esc(d.archive_number ?? 'Belum diberikan')}</td>
            <td class="doc-title"><strong>${esc(d.title)}</strong><span>${esc(d.category_name)}</span></td>
            <td><div class="person"><span class="avatar soft">${esc(initials(d.created_by_name))}</span><div>${esc(d.created_by_name)}<div class="sub">Divisi ${esc(d.division_name)}</div></div></div></td>
            <td>${d.submitted_at ? `${esc(fmtDate(d.submitted_at))}<div class="sub">${esc(relTime(d.submitted_at))}</div>` : `<span class="sub">Belum diajukan</span>`}</td>
            <td>${statusPill(d.status)}${d.status === 'SUBMITTED' && hoursSince(d.submitted_at) > 24 ? `<div class="overdue">${I.clock}Lewat 24 jam</div>` : ''}</td>
          </tr>`).join('')}</tbody></table></div>`;
      $$('tbody tr', list).forEach((tr) => {
        const open = () => go(`#/dokumen/${tr.dataset.id}`);
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      });
    }
    $('#list-foot').textContent = `Menampilkan ${rows.length} dari ${docs.length} dokumen`;
  }

  function drawStats() {
    const cards = [
      [mode === 'queue' ? 'Menunggu persetujuan' : 'Menunggu persetujuan', stats.pending, mode === 'queue' ? `Divisi ${user.division_name}` : 'surat yang sedang ditinjau'],
      ['Lewat 24 jam', stats.overdue, 'menunggu tindak lanjut', true],
      [mode === 'mine' ? 'Perlu revisi' : 'Masuk hari ini', mode === 'mine' ? stats.revision : stats.today, mode === 'mine' ? 'dikembalikan oleh kepala divisi' : 'diajukan hari ini'],
      ['Selesai diproses', stats.approved, 'sudah bernomor dan disetujui'],
    ];
    $('#stats').innerHTML = cards.map(([k, v, d, warn]) => `
      <div class="stat"><div class="k">${warn ? I.clock : ''}${esc(k)}</div><div class="v ${warn && v ? 'alert-v' : ''}">${v ?? '—'}</div><div class="d">${esc(d)}</div></div>`).join('');
  }

  async function load() {
    $('#load-error').hidden = true;
    try {
      if (mode === 'queue') {
        const [pending, approved] = await Promise.all([
          api('/api/documents?status=SUBMITTED&limit=100'),
          api('/api/documents?status=APPROVED&limit=100'),
        ]);
        docs = pending.data;
        stats = {
          pending: docs.length,
          overdue: docs.filter((d) => hoursSince(d.submitted_at) > 24).length,
          today: docs.filter((d) => isToday(d.submitted_at)).length,
          approved: approved.data.length >= 100 ? '100+' : approved.data.length,
        };
        $('#page-sub').textContent = `${docs.length} dokumen menunggu persetujuan · Divisi ${user.division_name}.`;
      } else {
        const all = (await api('/api/documents?limit=100')).data;
        docs = mode === 'mine' ? all.filter((d) => d.created_by === user.id) : all;
        const pending = docs.filter((d) => d.status === 'SUBMITTED');
        stats = {
          pending: pending.length,
          overdue: pending.filter((d) => hoursSince(d.submitted_at) > 24).length,
          today: docs.filter((d) => isToday(d.submitted_at)).length,
          revision: docs.filter((d) => d.status === 'REVISION_REQUESTED').length,
          approved: docs.filter((d) => d.status === 'APPROVED').length,
        };
        $('#page-sub').textContent = mode === 'mine'
          ? `Buat surat di Divisi ${user.division_name}, simpan draf, lalu ajukan ke Kepala Divisi.`
          : `${docs.length} dokumen di workspace Divisi ${user.division_name}.`;
      }
      drawStats();
      draw();
    } catch (err) {
      if (err.status === 401) return;
      $('#page-sub').textContent = 'Data belum dapat ditampilkan. Silakan muat ulang.';
      $('#load-error-text').textContent = ` ${err.message}`;
      $('#load-error').hidden = false;
      stats = {};
      drawStats();
      $$('[data-count]').forEach((el) => { el.textContent = '—'; });
      $('#list').innerHTML = `<div class="state error"><div class="ic">${I.x}</div><h3>Gagal memuat dokumen</h3>
        <p>Kami belum dapat mengambil data dari server. Silakan muat ulang untuk mencoba kembali.</p>
        <button class="btn btn-primary" type="button" id="retry">${I.arrow}Muat ulang</button></div>`;
      $('#list-foot').textContent = 'Data belum tersedia';
      $('#retry').addEventListener('click', load);
    }
  }

  $('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.tab = b.dataset.tab;
    $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  });
  $('.search input').addEventListener('input', (e) => { state.q = e.target.value.trim(); if (docs.length) draw(); });
  $('.sort select').addEventListener('change', (e) => { state.sort = e.target.value; if (docs.length) draw(); });
  await load();
}

// ---------- Kotak Masuk KORIN (FR-11) ----------
async function renderKorinInbox() {
  const user = memorySession.user;
  renderShell({
    active: 'korin',
    crumb: 'Kotak Masuk KORIN',
    head: pageHead('Kotak Masuk KORIN', `Surat dari divisi lain untuk Divisi ${esc(user.division_name)}.`),
    body: `<section class="card">
      <div class="card-head"><div><h2>Surat masuk</h2><p>Surat yang sudah disetujui dan dikirim ke divisi Anda.</p></div>
        <div class="tools"><div class="input search">${I.search}<input type="search" placeholder="Cari perihal, nomor, atau divisi pengirim" aria-label="Cari"></div></div></div>
      <div id="list"><div class="state"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:40%"></div></div></div>
      <div class="card-foot"><span id="list-foot">Memuat…</span></div>
    </section>`,
  });
  let rows = [];
  let q = '';
  const draw = () => {
    const term = q.toLowerCase();
    const shown = rows.filter((r) => !term || [r.title, r.archive_number, r.sender_division_name, r.sent_by_name].some((v) => (v ?? '').toLowerCase().includes(term)));
    $('#list').innerHTML = !rows.length
      ? `<div class="state"><div class="ic">${I.inbox}</div><h3>Belum ada KORIN masuk</h3><p>Surat yang dikirim divisi lain ke Divisi ${esc(user.division_name)} akan muncul di sini.</p></div>`
      : !shown.length
        ? `<div class="state"><div class="ic">${I.search}</div><h3>Tidak ada hasil</h3><p>Tidak ada surat yang cocok dengan pencarian Anda.</p></div>`
        : `<div class="table-wrap"><table>
          <thead><tr><th>Nomor Surat</th><th>Perihal</th><th>Dari</th><th>Catatan disposisi</th><th>Diterima</th></tr></thead>
          <tbody>${shown.map((r) => `
            <tr data-id="${r.id}" tabindex="0" class="${r.read_at ? '' : 'unread'}">
              <td class="doc-no">${esc(r.archive_number)}</td>
              <td class="doc-title"><strong>${r.read_at ? '' : '<span class="dot-new" aria-label="Belum dibuka"></span>'}${esc(r.title)}</strong><span>${esc(r.category_name)}</span></td>
              <td>Divisi ${esc(r.sender_division_name)}<div class="sub">${esc(r.sent_by_name)}</div></td>
              <td>${r.note ? esc(r.note) : '<span class="sub">—</span>'}</td>
              <td>${esc(fmtDate(r.sent_at))}<div class="sub">${esc(relTime(r.sent_at))}</div></td>
            </tr>`).join('')}</tbody></table></div>`;
    $('#list-foot').textContent = `Menampilkan ${shown.length} dari ${rows.length} surat`;
    $$('tbody tr').forEach((tr) => {
      const open = () => go(`#/dokumen/${tr.dataset.id}`);
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  };
  async function load() {
    try {
      ({ data: rows } = await api('/api/korin/inbox?limit=100'));
      draw();
    } catch (err) {
      if (err.status === 401) return;
      $('#list').innerHTML = `<div class="state error"><div class="ic">${I.x}</div><h3>Gagal memuat Kotak Masuk KORIN</h3><p>${esc(err.message)}</p>
        <button class="btn btn-primary" type="button" id="retry">${I.arrow}Muat Ulang</button></div>`;
      $('#list-foot').textContent = 'Data belum tersedia';
      $('#retry').addEventListener('click', load);
    }
  }
  $('.search input').addEventListener('input', (e) => { q = e.target.value.trim(); if (rows.length) draw(); });
  await load();
}

// ---------- Paper (letter preview / editor) ----------
function paper(doc, { editable = false, categoryName = '' } = {}) {
  const user = memorySession.user;
  const number = doc.archive_number ?? (doc.status === 'DRAFT' || !doc.status ? 'Belum diberikan — Draf' : 'Belum diberikan');
  const dari = doc.division_name ?? user.division_name;
  return `
  <article class="paper">
    <header class="kop">
      <img class="logo-mark" src="/img/logo-uisi.svg" alt="Logo UISI">
      <div>YAYASAN SEMEN INDONESIA<small>Universitas Internasional Semen Indonesia</small></div>
    </header>
    <p class="title" id="paper-title">${esc(categoryName || doc.category_name || 'Surat')}</p>
    <p class="number">Nomor: ${esc(number)}</p>
    <div class="meta">
      <span>Dari</span><span>:</span><span>Divisi ${esc(dari)}</span>
      ${editable || doc.recipient_division_name ? `<span>Kepada</span><span>:</span><span id="paper-kepada">${doc.recipient_division_name ? `Divisi ${esc(doc.recipient_division_name)}` : '—'}</span>` : ''}
      <span>Perihal</span><span>:</span><span id="paper-perihal">${esc(doc.title || '—')}</span>
      <span>Tanggal</span><span>:</span><span>${esc(fmtLongDate(parseDate(doc.submitted_at) ?? new Date()))}</span>
    </div>
    <div class="letter-body" id="paper-content" ${editable ? 'contenteditable="true" data-placeholder="Tuliskan isi surat Anda di sini…" role="textbox" aria-multiline="true" aria-label="Isi surat"' : ''}>${sanitize(doc.content)}</div>
    <p class="foot">UISI · ${esc(categoryName || doc.category_name || 'Surat')}</p>
  </article>`;
}

// ---------- Status timeline (FR-07) ----------
// Node colours: green approved, yellow waiting for approval, red rejected, blue revision.
const TONE = { APPROVED: 'ok', SUBMITTED: 'warn', REJECTED: 'danger', REVISION_REQUESTED: 'info', CANCELLED: 'muted', DRAFT: 'muted' };

function renderTimeline(logs) {
  if (!logs.length) return '<p class="sub">Belum ada riwayat</p>';
  return `<ol class="timeline">${logs.map((l, i) => {
    const last = i === logs.length - 1;
    const status = l.status_to ?? l.status_from;
    const released = ['REJECT', 'CANCEL'].includes(l.action_type) && l.archive_number;
    const actorRole = roleLabel({ role: l.user_role, division_name: l.user_division_name });
    return `
      <li class="tl-item tone-${TONE[status] ?? 'muted'}${last ? ' current' : ''}"${last ? ' aria-current="step"' : ''}>
        <span class="tl-dot" aria-hidden="true"></span>
        <div class="tl-body">
          <div class="tl-head"><strong>${l.action_type === 'SEND_KORIN' ? 'Terkirim KORIN' : esc(STATUS_LABEL[status] ?? status)}</strong>${last ? '<span class="tl-now">Status terakhir</span>' : ''}</div>
          <div>${esc(ACTION_LABEL[l.action_type] ?? l.action_type)}</div>
          <div class="sub">${esc(fmtDate(l.created_at))} WIB</div>
          <div class="sub">${esc(l.user_name)} · ${esc(actorRole)}</div>
          ${l.note ? `<div class="tl-note"><strong>${l.action_type === 'REJECT' ? 'Alasan penolakan' : 'Catatan'}:</strong> ${esc(l.note)}</div>` : ''}
          ${released ? `<div class="tl-released">Nomor surat ${esc(l.archive_number.replace(/\/REV\.\d+$/, ''))} telah dilepas dan dapat digunakan kembali oleh surat berikutnya.</div>` : ''}
        </div>
      </li>`;
  }).join('')}</ol>`;
}

// ---------- Document detail / review ----------
async function renderDetail(id) {
  const user = memorySession.user;
  renderShell({ active: 'dokumen', crumb: 'Detail Dokumen', body: '<div class="card"><div class="state"><div class="skeleton" style="width:50%"></div></div></div>' });
  let doc;
  try {
    ({ data: doc } = await api(`/api/documents/${id}`));
  } catch (err) {
    if (err.status === 401) return;
    $('.content').innerHTML = `<div class="card"><div class="state error"><div class="ic">${I.x}</div>
      <h3>${{ 403: 'Akses Ditolak', 404: 'Dokumen tidak ditemukan' }[err.status] ?? 'Gagal memuat dokumen'}</h3>
      <p>${err.status === 404 ? 'Dokumen dengan nomor ID ini tidak ada.' : esc(err.message)}</p>
      <a class="btn" href="#/">${I.arrowLeft}Kembali ke beranda</a></div></div>`;
    return;
  }

  const isHead = user.role === 'HEAD' && doc.division_id === user.division_id;
  const received = doc.division_id !== user.division_id; // opened through a KORIN grant
  const isAuthor = doc.created_by === user.id;
  const reviewing = isHead && doc.status === 'SUBMITTED';
  const crumb = reviewing ? 'Review dan Persetujuan' : 'Detail Dokumen';
  $('.crumbs strong').textContent = crumb;
  document.title = `${doc.title} · E-Office UISI`;

  const head = pageHead(reviewing ? 'Review dan Persetujuan' : esc(doc.title),
    reviewing ? 'Tinjau isi surat, lalu setujui atau kembalikan untuk revisi.' : `${esc(STATUS_LABEL[doc.status])} · ${esc(doc.category_name)}`);
  $('.content').insertAdjacentHTML('beforebegin', head);

  const actions = [];
  if (reviewing) {
    actions.push(`
      <div class="panel"><h3>Keputusan persetujuan</h3><div class="body">
        <div class="field"><label for="note">Catatan review</label>
          <textarea class="textarea" id="note" placeholder="Wajib diisi untuk meminta revisi atau menolak"></textarea></div>
        <button class="btn btn-primary btn-block" data-act="approve">Setujui Dokumen</button>
        <button class="btn btn-block" data-act="request-revision">Kembalikan untuk Revisi</button>
        <button class="btn btn-outline-danger btn-block" data-act="reject">Tolak Dokumen</button>
        <p class="hint">Persetujuan mengunci nomor ${esc(doc.archive_number)} secara permanen.</p>
      </div></div>`);
  }
  if (isAuthor && (EDITABLE.includes(doc.status) || CANCELLABLE.includes(doc.status))) {
    actions.push(`
      <div class="panel"><h3>Tindakan</h3><div class="body">
        ${EDITABLE.includes(doc.status) ? `<a class="btn btn-block" href="#/dokumen/${doc.id}/edit">Edit dokumen</a>
          <button class="btn btn-primary btn-block" data-act="submit">${doc.status === 'REVISION_REQUESTED' ? 'Ajukan ulang' : 'Ajukan persetujuan'}</button>` : ''}
        ${CANCELLABLE.includes(doc.status) ? '<button class="btn btn-outline-danger btn-block" data-act="cancel">Batalkan dokumen</button>' : ''}
        <p class="hint">${doc.status === 'SUBMITTED' ? 'Membatalkan akan mengembalikan nomor surat ke pool.' : 'Nomor surat diberikan saat dokumen diajukan.'}</p>
      </div></div>`);
  }

  $('.content').innerHTML = `
    <div><a class="btn btn-sm" href="${received ? '#/korin' : isHead ? '#/' : '#/dokumen'}">${I.arrowLeft}Kembali</a></div>
    <div id="note-slot"></div>
    <div class="split">
      <section class="card">
        <div class="preview-head"><div><strong>Pratinjau dokumen</strong><span class="sub">${esc(doc.archive_number ?? 'Belum bernomor')} · ${esc(doc.category_name)}</span></div><span class="chip">A4 · ${esc(doc.category_name)}</span></div>
        <div class="paper-wrap">${paper(doc)}</div>
      </section>
      <aside class="side-stack">
        <div class="panel"><h3>Informasi pengajuan</h3><div class="body">
          <div>${statusPill(doc.status)}</div>
          <div class="kv"><div class="k">Nomor surat</div><div class="v">${esc(doc.archive_number ?? 'Belum diberikan')}</div></div>
          <div class="kv"><div class="k">Pembuat</div><div class="v">${esc(doc.created_by_name)}</div></div>
          <div class="kv"><div class="k">Divisi pemilik</div><div class="v">${esc(doc.division_name)}</div></div>
          ${doc.recipient_division_name ? `<div class="kv"><div class="k">Divisi tujuan</div><div class="v">${esc(doc.recipient_division_name)}</div></div>` : ''}
          <div class="kv"><div class="k">Tanggal pengajuan</div><div class="v">${esc(fmtDate(doc.submitted_at))}</div></div>
        </div></div>
        ${actions.join('')}
        <div id="korin-slot"></div>
        <div class="panel"><h3>Riwayat perjalanan surat</h3><div class="body" id="history"></div></div>
      </aside>
    </div>`;

  // FR-07: the history loads on its own, so a failure here does not hide the letter.
  async function loadHistory() {
    const box = $('#history');
    if (!box) return;
    box.innerHTML = `<div class="tl-loading" role="status" aria-live="polite"><span class="spinner dark"></span>Memuat riwayat dokumen…</div>`;
    try {
      const { data: logs } = await api(`/api/documents/${doc.id}/history`);
      box.innerHTML = renderTimeline(logs);
      const lastNote = [...logs].reverse().find((l) => l.note && ['REQUEST_REVISION', 'REJECT'].includes(l.action_type));
      if (lastNote && ['REVISION_REQUESTED', 'REJECTED'].includes(doc.status)) {
        $('#note-slot').innerHTML = `<div class="note-box"><strong>${esc(ACTION_LABEL[lastNote.action_type])} oleh ${esc(lastNote.user_name)}:</strong> ${esc(lastNote.note)}</div>`;
      }
    } catch (err) {
      if (err.status === 401) return;
      box.innerHTML = `<div class="tl-error" role="alert">${I.alert}<div><strong>Gagal memuat riwayat dokumen</strong><span>${esc(err.message)}</span></div></div>
        <button type="button" class="btn btn-sm" id="history-retry">${I.arrow}Muat Ulang</button>`;
      $('#history-retry').addEventListener('click', loadHistory);
    }
  }
  loadHistory();
  loadKorin();

  // FR-11: the owning division sends approved letters as KORIN; a receiving division
  // sees who sent it and the disposition note.
  async function loadKorin() {
    const slot = $('#korin-slot');
    if (!slot || (doc.status === 'CANCELLED' && !received)) return;
    let routings = [];
    let divisions = [];
    try {
      [{ data: routings }, { data: divisions }] = await Promise.all([
        api(`/api/documents/${doc.id}/korin`),
        received ? { data: [] } : api('/api/divisions'),
      ]);
    } catch (err) {
      if (err.status !== 401) slot.innerHTML = `<div class="panel"><h3>KORIN</h3><div class="body"><p class="field-error">${esc(err.message)}</p></div></div>`;
      return;
    }

    if (received) {
      const mine = routings.find((r) => r.division_id === user.division_id);
      if (!mine) return;
      slot.innerHTML = `<div class="panel"><h3>KORIN diterima</h3><div class="body">
        <div class="kv"><div class="k">Dari</div><div class="v">Divisi ${esc(mine.sender_division_name)}</div></div>
        <div class="kv"><div class="k">Dikirim oleh</div><div class="v">${esc(mine.sent_by_name)} · ${esc(fmtDate(mine.sent_at))}</div></div>
        <div class="kv"><div class="k">Catatan disposisi</div><div class="v">${esc(mine.note || '—')}</div></div>
      </div></div>`;
      if (!mine.read_at) api(`/api/documents/${doc.id}/korin/read`, { method: 'POST', body: {} }).then(loadKorinBadge).catch(() => {});
      return;
    }

    const canSend = doc.status === 'APPROVED';
    const sentTo = new Set(routings.map((r) => r.division_id));
    const options = divisions.filter((d) => d.id !== doc.division_id && !sentTo.has(d.id));
    const preset = options.some((d) => d.id === doc.recipient_division_id) ? doc.recipient_division_id : null;
    slot.innerHTML = `<div class="panel"><h3>Kirim KORIN</h3><div class="body">
      ${canSend ? '' : `<p class="hint">${doc.status === 'REJECTED' ? 'Surat yang ditolak' : 'Surat yang belum disetujui'} tidak dapat dikirim. KORIN hanya untuk surat berstatus Disetujui.</p>`}
      <div class="field"><label for="korin-division">Divisi tujuan <span class="req">*</span></label>
        <select class="select" id="korin-division" ${canSend ? '' : 'disabled'}>
          <option value="">Pilih divisi tujuan</option>
          ${options.map((d) => `<option value="${d.id}" ${d.id === preset ? 'selected' : ''}>${esc(d.name)} (${esc(d.code)})</option>`).join('')}
        </select>
        <p class="field-error" id="korin-error" hidden></p></div>
      <div class="field"><label for="korin-note">Catatan disposisi</label>
        <textarea class="textarea" id="korin-note" maxlength="2000" placeholder="Contoh: Mohon ditindaklanjuti sebelum 15 Desember" ${canSend ? '' : 'disabled'}></textarea></div>
      <button type="button" class="btn btn-primary btn-block" id="korin-send" ${canSend ? '' : 'disabled aria-disabled="true"'}>Kirim KORIN</button>
      ${routings.length ? `<div class="kv"><div class="k">Sudah dikirim ke</div><div class="v">
        <ul class="korin-sent">${routings.map((r) => `<li><strong>Divisi ${esc(r.division_name)}</strong><span class="sub">${esc(r.sent_by_name)} · ${esc(fmtDate(r.sent_at))} · ${r.read_at ? 'Sudah dibuka' : 'Belum dibuka'}</span>${r.note ? `<span class="sub">“${esc(r.note)}”</span>` : ''}</li>`).join('')}</ul>
      </div></div>` : ''}
    </div></div>`;
    if (!canSend) return;

    const select = $('#korin-division');
    const showError = (msg) => {
      $('#korin-error').textContent = msg;
      $('#korin-error').hidden = !msg;
      select.classList.toggle('is-invalid', !!msg);
    };
    select.addEventListener('change', () => showError(''));
    $('#korin-send').addEventListener('click', async (e) => {
      const divisionId = Number(select.value);
      if (!divisionId) { showError('Pilih divisi atau pejabat tujuan pengiriman'); select.focus(); return; }
      e.currentTarget.disabled = true;
      try {
        await api(`/api/documents/${doc.id}/korin`, {
          method: 'POST', body: { division_id: divisionId, note: $('#korin-note').value.trim() || null },
        });
        toast(`KORIN terkirim ke Divisi ${divisions.find((d) => d.id === divisionId)?.name ?? ''}.`);
        loadKorin();
        loadHistory();
      } catch (err) {
        if (err.status === 401) return;
        showError(err.message);
        e.currentTarget.disabled = false;
      }
    });
  }

  $$('[data-act]').forEach((btn) => btn.addEventListener('click', async () => {
    const act = btn.dataset.act;
    const note = $('#note')?.value.trim();
    if ((act === 'request-revision' || act === 'reject') && !note) {
      toast('Isi catatan review terlebih dahulu.', 'error');
      $('#note').focus();
      return;
    }
    if (act === 'cancel' && !confirm('Batalkan dokumen ini? Nomor surat (jika ada) akan dikembalikan ke pool.')) return;
    if (act === 'reject' && !confirm('Tolak dokumen ini? Nomor surat akan dikembalikan ke pool.')) return;
    $$('[data-act]').forEach((b) => { b.disabled = true; });
    try {
      const body = act === 'request-revision' || act === 'reject' ? { note } : undefined;
      const { data } = await api(`/api/documents/${doc.id}/${act}`, { method: 'POST', body: body ?? {} });
      const msg = {
        approve: `Dokumen disetujui. Nomor ${data.archive_number} telah final.`,
        'request-revision': 'Dokumen dikembalikan untuk revisi.',
        reject: 'Dokumen ditolak.',
        cancel: 'Dokumen dibatalkan.',
        submit: `Dokumen diajukan dengan nomor ${data.archive_number}.`,
      }[act];
      toast(msg);
      render();
    } catch (err) {
      toast(err.message, 'error');
      $$('[data-act]').forEach((b) => { b.disabled = false; });
    }
  }));
}

// ---------- Editor (create / edit) ----------
async function renderEditor(id) {
  const user = memorySession.user;
  renderShell({
    active: 'buat',
    crumb: id ? 'Edit Dokumen' : 'Buat Dokumen Baru',
    head: pageHead(id ? 'Edit Dokumen' : 'Buat Dokumen Baru', `Susun surat untuk Divisi ${esc(user.division_name)}, simpan draf, lalu ajukan.`, '<span class="pill" id="save-state">Belum disimpan</span>'),
    body: '<div class="card"><div class="state"><div class="skeleton" style="width:50%"></div></div></div>',
  });

  let categories;
  let divisions;
  let doc = { title: '', content: '', status: 'DRAFT', category_id: null };
  try {
    const [cats, divs, existing] = await Promise.all([
      api('/api/categories'), api('/api/divisions'), id ? api(`/api/documents/${id}`) : null,
    ]);
    categories = cats.data;
    divisions = divs.data;
    if (existing) doc = existing.data;
  } catch (err) {
    if (err.status === 401) return;
    $('.content').innerHTML = `<div class="card"><div class="state error"><div class="ic">${I.x}</div><h3>Gagal memuat editor</h3><p>${esc(err.message)}</p><a class="btn" href="#/">${I.arrowLeft}Kembali</a></div></div>`;
    return;
  }
  if (id && (doc.created_by !== user.id || !EDITABLE.includes(doc.status))) {
    toast('Dokumen ini tidak dapat diedit.', 'error');
    go(`#/dokumen/${id}`);
    return;
  }
  if (id) $('#save-state').textContent = 'Tersimpan';

  const catName = () => categories.find((c) => c.id === Number($('#category').value))?.name ?? '';
  $('.content').innerHTML = `
    <div class="split">
      <section class="card">
        <div class="preview-head"><div><strong>Editor lembar surat</strong><span class="sub">Isi kolom berlatar kuning langsung pada kertas.</span></div><span class="chip">A4 · Potret</span></div>
        <div class="toolbar" role="toolbar" aria-label="Format teks">
          <button type="button" data-cmd="formatBlock" data-val="P" title="Paragraf">${I.pilcrow}</button>
          <span class="sep"></span>
          <button type="button" data-cmd="bold" title="Tebal">${I.bold}</button>
          <button type="button" data-cmd="italic" title="Miring">${I.italic}</button>
          <button type="button" data-cmd="formatBlock" data-val="H3" title="Judul">${I.heading}</button>
          <button type="button" data-cmd="insertUnorderedList" title="Daftar berpoin">${I.list}</button>
          <button type="button" data-cmd="insertOrderedList" title="Daftar bernomor">${I.listOrdered}</button>
        </div>
        <div class="paper-wrap">${paper(doc, { editable: true, categoryName: categories.find((c) => c.id === doc.category_id)?.name })}</div>
        <div class="panel-foot"><span>Format mengikuti kop surat UISI · isi dapat memanjang</span><span id="word-count">0 kata</span></div>
      </section>
      <aside class="side-stack">
        <div class="panel"><h3>Informasi dokumen</h3><div class="body">
          <div class="field" data-field="title"><label for="title">Perihal <span class="req">*</span></label>
            <input class="text-input" id="title" maxlength="255" placeholder="Contoh: Undangan rapat koordinasi" value="${esc(doc.title)}" aria-describedby="title-error">
            <p class="field-error" id="title-error" hidden>Perihal wajib diisi.</p></div>
          <div class="field" data-field="category"><label for="category">Kategori Kode Arsip <span class="req">*</span></label>
            <select class="select" id="category" aria-describedby="category-error">
              <option value="">Pilih kategori</option>
              ${categories.map((c) => `<option value="${c.id}" ${c.id === doc.category_id ? 'selected' : ''}>${esc(c.name)}${c.archive_code ? ` (${esc(c.archive_code)})` : ' — kode belum diatur'}</option>`).join('')}
            </select>
            <p class="field-error" id="category-error" hidden>Pilih kategori kode arsip.</p></div>
          <div class="field"><label for="recipient">Divisi/Penerima Tujuan</label>
            <select class="select" id="recipient">
              <option value="">Belum ditentukan</option>
              ${divisions.map((d) => `<option value="${d.id}" ${d.id === doc.recipient_division_id ? 'selected' : ''}>${esc(d.name)} (${esc(d.code)})</option>`).join('')}
            </select>
            <p class="hint">Dicetak sebagai "Kepada" pada surat. Surat dimiliki oleh Divisi ${esc(user.division_name)}.</p></div>
          <p class="field-error" id="content-error" hidden>Isi surat wajib diisi. Tuliskan isi surat pada lembar di sebelah kiri.</p>
        </div></div>
        <div class="panel"><h3>Ringkasan draf</h3><div class="body">
          <div class="kv"><div class="k">Status</div><div class="v">${statusPill(doc.status)}</div></div>
          <div class="kv"><div class="k">Pembuat</div><div class="v">${esc(user.name)}</div></div>
          <div class="kv"><div class="k">Nomor surat</div><div class="v">${esc(doc.archive_number ?? 'Diberikan saat diajukan')}</div></div>
          <button class="btn btn-block" id="save" type="button">Simpan Draf</button>
          <button class="btn btn-primary btn-block" id="submit" type="button">${doc.status === 'REVISION_REQUESTED' ? 'Ajukan ulang' : 'Ajukan persetujuan'}</button>
          <p class="hint">Nomor arsip resmi dibuat otomatis saat surat diajukan ke Kepala Divisi.</p>
        </div></div>
      </aside>
    </div>`;

  const content = $('#paper-content');
  const markDirty = () => { $('#save-state').textContent = 'Belum disimpan'; };
  const countWords = () => {
    const n = (content.innerText.trim().match(/\S+/g) || []).length;
    $('#word-count').textContent = `${n} kata`;
  };
  countWords();
  // FR-09: empty Perihal, Kategori or Isi blocks saving and submitting; the fields are highlighted.
  const plainText = () => content.innerText.replace(/\u00a0/g, ' ').trim();
  const checks = {
    title: () => !!$('#title').value.trim(),
    category: () => !!Number($('#category').value),
    content: () => !!plainText(),
  };
  const fieldEl = { title: () => $('#title'), category: () => $('#category'), content: () => content };
  function markField(name, ok) {
    fieldEl[name]().classList.toggle('is-invalid', !ok);
    fieldEl[name]().setAttribute('aria-invalid', String(!ok));
    $(`#${name}-error`).hidden = ok;
  }
  function validate() {
    const failed = Object.keys(checks).filter((name) => !checks[name]());
    Object.keys(checks).forEach((name) => markField(name, !failed.includes(name)));
    if (failed.length) {
      const labels = { title: 'Perihal', category: 'Kategori Kode Arsip', content: 'Isi surat' };
      toast(`Lengkapi dulu: ${failed.map((f) => labels[f]).join(', ')}.`, 'error');
      fieldEl[failed[0]]().focus();
    }
    return !failed.length;
  }
  // Clear a highlight as soon as the field is filled in.
  const recheck = (name) => { if (!$(`#${name}-error`).hidden && checks[name]()) markField(name, true); };

  content.addEventListener('input', () => { countWords(); markDirty(); recheck('content'); });
  $('#title').addEventListener('input', (e) => { $('#paper-perihal').textContent = e.target.value || '—'; markDirty(); recheck('title'); });
  $('#category').addEventListener('change', () => { $('#paper-title').textContent = catName() || 'Surat'; markDirty(); recheck('category'); });
  $('#recipient').addEventListener('change', (e) => {
    const d = divisions.find((x) => x.id === Number(e.target.value));
    $('#paper-kepada').textContent = d ? `Divisi ${d.name}` : '—';
    markDirty();
  });
  $$('.toolbar button').forEach((b) => b.addEventListener('mousedown', (e) => {
    e.preventDefault(); // keep the caret in the paper
    content.focus();
    document.execCommand(b.dataset.cmd, false, b.dataset.val ?? null);
    markDirty();
  }));

  async function save() {
    if (!validate()) return null;
    const body = {
      title: $('#title').value.trim(),
      category_id: Number($('#category').value),
      recipient_division_id: Number($('#recipient').value) || null,
      content: sanitize(content.innerHTML),
    };
    const { data } = doc.id
      ? await api(`/api/documents/${doc.id}`, { method: 'PATCH', body })
      : await api('/api/documents', { method: 'POST', body });
    doc = data;
    $('#save-state').textContent = 'Tersimpan';
    if (!id) history.replaceState(null, '', `#/dokumen/${doc.id}/edit`);
    return doc;
  }
  const busy = (on) => { $('#save').disabled = on; $('#submit').disabled = on; };
  $('#save').addEventListener('click', async () => {
    busy(true);
    try { if (await save()) toast('Draf tersimpan.'); } catch (err) { toast(err.message, 'error'); }
    busy(false);
  });
  $('#submit').addEventListener('click', async () => {
    busy(true);
    try {
      if (!(await save())) return;
      const { data } = await api(`/api/documents/${doc.id}/submit`, { method: 'POST', body: {} });
      toast(`Dokumen diajukan dengan nomor ${data.archive_number}.`);
      go(`#/dokumen/${doc.id}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy(false);
    }
  });
  $('#title').focus();
}

// ---------- Admin: users and divisions ----------
// Opens a modal form. onSubmit(form) throws to keep the dialog open and show the error inside it.
function openDialog({ title, body, submitLabel = 'Simpan', onSubmit, danger = false }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <header><h2>${esc(title)}</h2><button type="button" class="btn btn-ghost btn-sm" data-close aria-label="Tutup">${I.x}</button></header>
      <div class="modal-body">
        <div class="alert" role="alert" hidden>${I.alert}<div><span class="modal-error"></span></div></div>
        ${body}
      </div>
      <footer>
        <button type="button" class="btn" data-close>Batal</button>
        ${onSubmit ? `<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(submitLabel)}</button>` : ''}
      </footer>
    </form>`;
  document.body.append(dlg);
  const form = dlg.querySelector('form');
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return close();
    const btn = form.querySelector('[type=submit]');
    const errBox = form.querySelector('.alert');
    btn.disabled = true;
    errBox.hidden = true;
    try {
      await onSubmit(form);
      close();
    } catch (err) {
      form.querySelector('.modal-error').textContent = err.message;
      errBox.hidden = false;
      btn.disabled = false;
    }
  });
  dlg.showModal();
  form.querySelector('input:not([type=checkbox]), select')?.focus();
  return dlg;
}

// Shows a generated password once, with a copy button.
function showTemporaryPassword(user, password) {
  const dlg = openDialog({
    title: 'Kata sandi sementara',
    body: `
      <p class="hint">Berikan kata sandi ini kepada <strong>${esc(user.name)}</strong> (${esc(user.email)}). Kata sandi hanya ditampilkan sekali.</p>
      <div class="secret"><code>${esc(password)}</code><button type="button" class="btn btn-sm" data-copy>${I.copy}Salin</button></div>`,
  });
  dlg.querySelector('[data-copy]').addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(password);
      e.currentTarget.innerHTML = `${I.check}Tersalin`;
    } catch {
      toast('Gagal menyalin. Salin kata sandi secara manual.', 'error');
    }
  });
  dlg.querySelector('footer [data-close]').textContent = 'Selesai';
}

const passwordField = (label) => `
  <div class="field"><label for="f-password">${label}</label>
    <input class="text-input" id="f-password" name="password" type="text" autocomplete="new-password" minlength="8" placeholder="Kosongkan untuk dibuat otomatis">
    <p class="hint">Minimal 8 karakter. Jika dikosongkan, sistem membuat kata sandi sementara.</p></div>`;

async function renderAdmin(tab) {
  const me = memorySession.user;
  const isUsers = tab === 'users';
  renderShell({
    active: 'admin',
    crumb: isUsers ? 'Admin · Pengguna' : 'Admin · Divisi',
    head: pageHead('Admin', 'Kelola akun pengguna, kata sandi, dan divisi beserta kodenya.',
      `<button class="btn btn-primary" type="button" id="add">${I.plus}${isUsers ? 'Tambah Pengguna' : 'Tambah Divisi'}</button>`),
    body: `
      <section class="card">
        <div class="card-head">
          <div class="tabs" role="tablist">
            <a role="tab" href="#/admin" class="${isUsers ? 'on' : ''}">Pengguna</a>
            <a role="tab" href="#/admin/divisi" class="${isUsers ? '' : 'on'}">Divisi</a>
          </div>
          <div class="tools">
            ${isUsers ? `
            <select class="select filter-select" id="filter-division" aria-label="Filter divisi"><option value="">Semua divisi</option></select>
            <select class="select filter-select" id="filter-role" aria-label="Filter peran">
              <option value="">Semua peran</option>
              ${Object.entries(ROLE_LABEL).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>` : ''}
            <div class="input search">${I.search}<input type="search" placeholder="${isUsers ? 'Cari nama atau email' : 'Cari kode atau nama divisi'}" aria-label="Cari"></div>
          </div>
        </div>
        <div id="list"><div class="state"><div class="skeleton" style="width:60%"></div><div class="skeleton" style="width:40%"></div></div></div>
        <div class="card-foot"><span id="list-foot">Memuat…</span></div>
      </section>`,
  });

  let users = [];
  let divisions = [];
  let q = '';
  const filter = { division: '', role: '' };

  const divisionOptions = (selected) => divisions
    .map((d) => `<option value="${d.id}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)} (${esc(d.code)})${d.is_active ? '' : ' — nonaktif'}</option>`)
    .join('');

  const statusChip = (active) => `<span class="pill ${active ? 'APPROVED' : ''}">${active ? 'Aktif' : 'Nonaktif'}</span>`;

  function drawUsers() {
    const term = q.toLowerCase();
    const rows = users
      .filter((u) => !filter.division || u.division_id === Number(filter.division))
      .filter((u) => !filter.role || u.role === filter.role)
      .filter((u) => !term || [u.name, u.email, u.division_name, u.division_code].some((v) => v.toLowerCase().includes(term)));
    const filtered = filter.division || filter.role || term;
    $('#list').innerHTML = !rows.length
      ? `<div class="state"><div class="ic">${I.search}</div><h3>Tidak ada pengguna</h3><p>Tidak ada pengguna yang cocok dengan filter atau pencarian Anda.</p>
          ${filtered ? '<button type="button" class="btn" id="clear-filters">Hapus filter</button>' : ''}</div>`
      : `<div class="table-wrap"><table>
        <thead><tr><th>Pengguna</th><th>Divisi</th><th>Peran</th><th>Status</th><th class="actions-col">Aksi</th></tr></thead>
        <tbody>${rows.map((u) => `
          <tr>
            <td><div class="person"><span class="avatar soft">${esc(initials(u.name))}</span><div>${esc(u.name)}${u.id === me.id ? ' <span class="sub">(Anda)</span>' : ''}<div class="sub">${esc(u.email)}</div></div></div></td>
            <td>${esc(u.division_name)}<div class="sub">${esc(u.division_code)}</div></td>
            <td>${esc(ROLE_LABEL[u.role] ?? u.role)}${u.is_admin ? '<div><span class="pill REVISION_REQUESTED">Admin</span></div>' : ''}</td>
            <td>${statusChip(u.is_active)}</td>
            <td class="actions-col"><div class="row-actions">
              <button type="button" class="btn btn-sm" data-edit="${u.id}">${I.pencil}Edit</button>
              <button type="button" class="btn btn-sm" data-reset="${u.id}">${I.key}Reset sandi</button>
              ${u.id === me.id || u.is_admin ? '' : `<button type="button" class="btn btn-sm btn-outline-danger" data-delete="${u.id}" aria-label="Hapus ${esc(u.name)}">${I.trash}Hapus</button>`}
            </div></td>
          </tr>`).join('')}</tbody></table></div>`;
    $('#list-foot').textContent = `Menampilkan ${rows.length} dari ${users.length} pengguna`;
    $('#clear-filters')?.addEventListener('click', () => {
      Object.assign(filter, { division: '', role: '' });
      q = '';
      $('#filter-division').value = '';
      $('#filter-role').value = '';
      $('.search input').value = '';
      drawUsers();
    });
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => userForm(users.find((u) => u.id === Number(b.dataset.edit)))));
    $$('[data-reset]').forEach((b) => b.addEventListener('click', () => resetForm(users.find((u) => u.id === Number(b.dataset.reset)))));
    $$('[data-delete]').forEach((b) => b.addEventListener('click', () => deleteForm(users.find((u) => u.id === Number(b.dataset.delete)))));
  }

  function drawDivisions() {
    const term = q.toLowerCase();
    const rows = divisions.filter((d) => !term || d.code.toLowerCase().includes(term) || d.name.toLowerCase().includes(term));
    $('#list').innerHTML = !rows.length
      ? `<div class="state"><div class="ic">${I.search}</div><h3>Tidak ada divisi</h3><p>Tidak ada divisi yang cocok dengan pencarian Anda.</p></div>`
      : `<div class="table-wrap"><table>
        <thead><tr><th>Kode</th><th>Nama divisi</th><th>Pengguna aktif</th><th>Status</th><th class="actions-col">Aksi</th></tr></thead>
        <tbody>${rows.map((d) => `
          <tr>
            <td class="doc-no">${esc(d.code)}</td>
            <td><strong>${esc(d.name)}</strong>${d.id === me.division_id ? '<div class="sub">Divisi Anda</div>' : ''}</td>
            <td>${d.user_count}</td>
            <td>${statusChip(d.is_active)}</td>
            <td class="actions-col"><div class="row-actions"><button type="button" class="btn btn-sm" data-edit="${d.id}">${I.pencil}Edit</button></div></td>
          </tr>`).join('')}</tbody></table></div>`;
    $('#list-foot').textContent = `Menampilkan ${rows.length} dari ${divisions.length} divisi`;
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => divisionForm(divisions.find((d) => d.id === Number(b.dataset.edit)))));
  }

  const draw = () => (isUsers ? drawUsers() : drawDivisions());

  async function load() {
    try {
      [{ data: divisions }, { data: users }] = await Promise.all([
        api('/api/admin/divisions'),
        isUsers ? api('/api/admin/users') : { data: [] },
      ]);
      if (isUsers) {
        // Rebuilt on every load so new or renamed divisions appear; keeps the current choice.
        if (filter.division && !divisions.some((d) => d.id === Number(filter.division))) filter.division = '';
        $('#filter-division').innerHTML = `<option value="">Semua divisi</option>${divisionOptions(Number(filter.division))}`;
      }
      draw();
    } catch (err) {
      if (err.status === 401) return;
      $('#list').innerHTML = `<div class="state error"><div class="ic">${I.x}</div><h3>Gagal memuat data</h3><p>${esc(err.message)}</p>
        <button class="btn btn-primary" type="button" id="retry">${I.arrow}Muat ulang</button></div>`;
      $('#list-foot').textContent = 'Data belum tersedia';
      $('#retry').addEventListener('click', load);
    }
  }

  // Editing your own account can change the name/division shown in the sidebar.
  async function refreshMe() {
    const { user } = await api('/api/auth/me');
    memorySession = { ...memorySession, user };
    store.set(memorySession, !!localStorage.getItem('eoffice.session'));
  }

  function userForm(user) {
    const editing = !!user;
    const self = editing && user.id === me.id;
    openDialog({
      title: editing ? 'Edit pengguna' : 'Tambah pengguna',
      submitLabel: editing ? 'Simpan perubahan' : 'Tambah pengguna',
      body: `
        <div class="field"><label for="f-name">Nama lengkap <span class="req">*</span></label>
          <input class="text-input" id="f-name" name="name" maxlength="150" required value="${esc(user?.name)}"></div>
        <div class="field"><label for="f-email">Email <span class="req">*</span></label>
          <input class="text-input" id="f-email" name="email" type="email" maxlength="190" required placeholder="nama@uisi.ac.id" value="${esc(user?.email)}">
          <p class="hint">Untuk masuk dengan Google, gunakan email akun Google UISI pengguna.</p></div>
        <div class="grid-2">
          <div class="field"><label for="f-division">Divisi <span class="req">*</span></label>
            <select class="select" id="f-division" name="division_id" required><option value="">Pilih divisi</option>${divisionOptions(user?.division_id)}</select></div>
          <div class="field"><label for="f-role">Peran <span class="req">*</span></label>
            <select class="select" id="f-role" name="role">
              ${Object.entries(ROLE_LABEL).map(([value, label]) => `<option value="${value}" ${(user?.role ?? 'STAFF') === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></div>
        </div>
        ${editing ? '' : passwordField('Kata sandi awal')}
        ${editing ? `<label class="check"><input type="checkbox" name="is_active" ${user.is_active ? 'checked' : ''} ${self ? 'disabled' : ''}> Akun aktif (dapat masuk)</label>` : ''}
        ${self ? '<p class="hint">Anda tidak dapat menonaktifkan akun Anda sendiri.</p>' : ''}`,
      onSubmit: async (form) => {
        const body = {
          name: form.elements.name.value,
          email: form.elements.email.value,
          division_id: Number(form.elements.division_id.value) || null,
          role: form.elements.role.value,
        };
        if (editing && !self) body.is_active = form.elements.is_active.checked;
        if (!editing && form.elements.password.value) body.password = form.elements.password.value;
        if (!body.division_id) throw new Error('Divisi wajib dipilih');
        const res = editing
          ? await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body })
          : await api('/api/admin/users', { method: 'POST', body });
        toast(editing ? 'Pengguna diperbarui.' : 'Pengguna ditambahkan.');
        if (self) await refreshMe();
        if (res.temporary_password) showTemporaryPassword(res.data, res.temporary_password);
        if (self) render(); else load();
      },
    });
  }

  function resetForm(user) {
    openDialog({
      title: 'Reset kata sandi',
      submitLabel: 'Reset kata sandi',
      body: `<p class="hint">Atur kata sandi baru untuk <strong>${esc(user.name)}</strong> (${esc(user.email)}).</p>${passwordField('Kata sandi baru')}`,
      onSubmit: async (form) => {
        const body = form.elements.password.value ? { password: form.elements.password.value } : {};
        const res = await api(`/api/admin/users/${user.id}/reset-password`, { method: 'POST', body });
        toast('Kata sandi berhasil direset.');
        if (res.temporary_password) showTemporaryPassword(user, res.temporary_password);
      },
    });
  }

  function deleteForm(user) {
    openDialog({
      title: 'Hapus pengguna',
      submitLabel: 'Hapus permanen',
      danger: true,
      body: `
        <p>Hapus akun <strong>${esc(user.name)}</strong> (${esc(user.email)}) secara permanen? Tindakan ini tidak dapat dibatalkan.</p>
        <p class="hint">Akun yang sudah memiliki dokumen atau riwayat tidak dapat dihapus agar jejak audit tetap utuh. Nonaktifkan akun tersebut melalui tombol Edit.</p>`,
      onSubmit: async () => {
        await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
        toast('Pengguna dihapus.');
        load();
      },
    });
  }

  function divisionForm(division) {
    const editing = !!division;
    const own = editing && division.id === me.division_id;
    openDialog({
      title: editing ? 'Edit divisi' : 'Tambah divisi',
      submitLabel: editing ? 'Simpan perubahan' : 'Tambah divisi',
      body: `
        <div class="field"><label for="f-code">Kode divisi <span class="req">*</span></label>
          <input class="text-input mono" id="f-code" name="code" maxlength="10" required placeholder="Contoh: KI" value="${esc(division?.code)}">
          <p class="hint">Huruf dan angka saja, dipakai di nomor arsip (mis. 5/<strong>KI</strong>/12.26).${editing ? ' Mengubah kode hanya berlaku untuk nomor surat berikutnya.' : ''}</p></div>
        <div class="field"><label for="f-name">Nama divisi <span class="req">*</span></label>
          <input class="text-input" id="f-name" name="name" maxlength="150" required placeholder="Contoh: Kantor Internasional" value="${esc(division?.name)}"></div>
        ${editing ? `<label class="check"><input type="checkbox" name="is_active" ${division.is_active ? 'checked' : ''} ${own ? 'disabled' : ''}> Divisi aktif</label>
          <p class="hint">${own ? 'Anda tidak dapat menonaktifkan divisi Anda sendiri.' : 'Pengguna di divisi nonaktif tidak dapat masuk.'}</p>` : ''}`,
      onSubmit: async (form) => {
        const body = { code: form.elements.code.value.trim().toUpperCase(), name: form.elements.name.value };
        if (editing && !own) body.is_active = form.elements.is_active.checked;
        if (editing) await api(`/api/admin/divisions/${division.id}`, { method: 'PATCH', body });
        else await api('/api/admin/divisions', { method: 'POST', body });
        toast(editing ? 'Divisi diperbarui.' : 'Divisi ditambahkan.');
        if (own) { await refreshMe(); render(); } else load();
      },
    });
  }

  $('#add').addEventListener('click', () => (isUsers ? userForm(null) : divisionForm(null)));
  $('.search input').addEventListener('input', (e) => { q = e.target.value.trim(); draw(); });
  if (isUsers) {
    $('#filter-division').addEventListener('change', (e) => { filter.division = e.target.value; draw(); });
    $('#filter-role').addEventListener('change', (e) => { filter.role = e.target.value; draw(); });
  }
  await load();
}

// ---------- Google sign-in return (#/sso?token=… or #/sso?error=…) ----------
async function handleSso(hash) {
  const params = new URLSearchParams(hash.slice('#/sso'.length).replace(/^\?/, ''));
  // Drop the token from the address bar and history right away.
  history.replaceState(null, '', `${location.pathname}#/login`);
  const token = params.get('token');
  if (!token) {
    store.clear();
    renderLogin(params.get('error') || 'Gagal masuk dengan Google. Silakan coba lagi.');
    return;
  }
  memorySession = { token };
  try {
    const { user } = await api('/api/auth/me');
    store.set({ token, user }, true);
    go('#/');
  } catch (err) {
    store.clear();
    renderLogin(err.message);
  }
}

// ---------- Router ----------
async function render() {
  const hash = location.hash || '#/';
  if (hash.startsWith('#/sso')) return handleSso(hash);
  if (!memorySession?.token) {
    if (hash !== '#/login') { location.hash = '#/login'; return; }
    renderLogin();
    return;
  }
  if (hash === '#/login') { location.hash = '#/'; return; }
  document.title = 'E-Office UISI';
  window.scrollTo(0, 0);
  let m;
  if (hash === '#/' || hash === '#') return renderList(memorySession.user.role === 'HEAD' ? 'queue' : 'mine');
  if (hash === '#/dokumen') return renderList('division');
  if (hash === '#/korin') return renderKorinInbox();
  if (hash === '#/buat') return renderEditor(null);
  if ((m = hash.match(/^#\/dokumen\/(\d+)\/edit$/))) return renderEditor(Number(m[1]));
  if ((m = hash.match(/^#\/dokumen\/(\d+)$/))) return renderDetail(Number(m[1]));
  if (hash === '#/admin' || hash === '#/admin/divisi') {
    if (!memorySession.user.is_admin) { location.hash = '#/'; return; }
    return renderAdmin(hash === '#/admin' ? 'users' : 'divisions');
  }
  location.hash = '#/';
}

window.addEventListener('hashchange', render);

// Refresh the cached profile so division/role changes made by an admin apply on reload.
if (memorySession?.token) {
  api('/api/auth/me')
    .then(({ user }) => { memorySession = { ...memorySession, user }; })
    .catch(() => {})
    .finally(render);
} else {
  render();
}
