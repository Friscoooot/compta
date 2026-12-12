/* =====================================================================
   Compta — application de finances personnelles
   Données : objet D (chiffré puis synchronisé via crypto.js)
   ===================================================================== */
let session = null, pass = null, D = null, charts = {}, view = 'dashboard', editing = false;
let curMonth = new Date().toISOString().slice(0, 7);

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (f(x) || 0), 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- Dates (sans décalage de fuseau) ---------- */
const pad = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ymd = s => s.split('-').map(Number);
function addMonths(s, n) { let [y, m, d] = ymd(s); m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; d = Math.min(d, new Date(y, m, 0).getDate()); return `${y}-${pad(m)}-${pad(d)}`; }
function addDays(s, n) { const [y, m, d] = ymd(s); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
const shiftMonth = (ym, n) => addMonths(ym + '-01', n).slice(0, 7);
const monthLabel = (ym, opt = { month: 'long', year: 'numeric' }) => new Date(...(([y, m]) => [y, m - 1, 1])(ymd(ym))).toLocaleDateString('fr-FR', opt);
const dateLabel = (s, opt = { day: 'numeric', month: 'short' }) => { const [y, m, d] = ymd(s); return new Date(y, m - 1, d).toLocaleDateString('fr-FR', opt); };
const daysUntil = s => { const [y, m, d] = ymd(s), t = new Date(); return Math.round((new Date(y, m - 1, d) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5); };
function relDay(s) { const n = daysUntil(s); return n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n === -1 ? 'hier' : n > 0 ? `dans ${n} j` : `il y a ${-n} j`; }

/* ---------- Formats ---------- */
const fmt = (n, opts = {}) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: D.currency, maximumFractionDigits: opts.dec ?? 2, minimumFractionDigits: opts.dec ?? 2 }).format(n || 0);
const fmt0 = n => fmt(n, { dec: Math.abs(n) >= 10000 ? 0 : 2 });
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));

/* ---------- Palette ---------- */
const COLORS = ['#7c5cff', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#f472b6', '#a78bfa', '#60a5fa', '#f97316', '#84cc16', '#14b8a6', '#94a3b8'];
const EMOJIS = '💳🏦💰🐷💵💶🪙📈🏠🛒🚗⛽🚌✈️🍔🍕☕🍷🎬🎮🎵📚🎁👕💊🏥🏋️⚡💡📱💻🌐📺🧾🏛️🐶👶🎓🔧🌴💼🧑‍💻🤝📦🛠️💸🎯🏖️🚀❤️⭐🧠🎨🍼🚲🛍️🧴'.match(/\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|️)*/gu);

/* ---------- Icônes de navigation ---------- */
const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const NAV = [
  ['dashboard', 'Tableau de bord', svg('<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>')],
  ['transactions', 'Opérations', svg('<path d="M7 7h13M7 7l3-3M7 7l3 3M17 17H4m13 0-3-3m3 3-3 3"/>')],
  ['accounts', 'Comptes', svg('<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>')],
  ['budgets', 'Budgets', svg('<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>')],
  ['goals', 'Objectifs', svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>')],
  ['subscriptions', 'Abonnements', svg('<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16m0 5v-5h5"/>')],
  ['formulas', 'Calculs', svg('<rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>')],
  ['settings', 'Réglages', svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')],
];

/* =====================================================================
   Modèle de données + migration des anciennes versions
   ===================================================================== */
const DEFAULT_CATS = [
  ['Logement', 'expense', '🏠', '#7c5cff'], ['Courses', 'expense', '🛒', '#34d399'], ['Transport', 'expense', '🚗', '#60a5fa'],
  ['Restaurants', 'expense', '🍔', '#f97316'], ['Loisirs', 'expense', '🎮', '#f472b6'], ['Santé', 'expense', '💊', '#14b8a6'],
  ['Abonnements', 'expense', '📺', '#a78bfa'], ['Shopping', 'expense', '🛍️', '#fbbf24'], ['Impôts', 'expense', '🏛️', '#94a3b8'], ['Autre', 'expense', '📦', '#64748b'],
  ['Salaire', 'income', '💼', '#34d399'], ['Freelance', 'income', '🧑‍💻', '#22d3ee'], ['Remboursement', 'income', '↩️', '#a78bfa'], ['Investissements', 'income', '📈', '#fbbf24'], ['Autre revenu', 'income', '💰', '#84cc16'],
];
const DEFAULT_WIDGETS = ['kpis', 'flow', 'accounts', 'budgets', 'categories', 'goals', 'formulas', 'balance', 'upcoming', 'recent'];
const DEFAULT_FORMULAS = [
  { name: "Taux d'épargne", emoji: '🐷', expr: '([Revenus du mois] - [Dépenses du mois]) / [Revenus du mois] * 100', format: 'percent' },
  { name: 'Mois de réserve', emoji: '🛡️', expr: '[Solde total] / [Dépenses moyennes (3 mois)]', format: 'number', suffix: ' mois' },
  { name: 'Reste à vivre', emoji: '💸', expr: '[Revenus du mois] - [Dépenses du mois] - [Abonnements à venir ce mois]', format: 'money' },
];
const emptyData = () => migrate({ currency: 'EUR', accounts: [], transactions: [], subscriptions: [] });

function migrate(d) {
  d.v = 3;
  d.currency ??= 'EUR';
  d.theme ??= 'dark';
  // Catégories : ancien format { expense: [...], income: [...] } → objets
  if (!Array.isArray(d.categories)) {
    const old = d.categories || {};
    const meta = Object.fromEntries(DEFAULT_CATS.map(c => [c[0], c]));
    const mk = (name, type, i) => ({ id: uid(), name, type, emoji: meta[name]?.[2] || (type === 'income' ? '💰' : '📦'), color: meta[name]?.[3] || COLORS[i % COLORS.length], budget: 0 });
    d.categories = old.expense || old.income
      ? [...(old.expense || []).map((n, i) => mk(n, 'expense', i)), ...(old.income || []).map((n, i) => mk(n, 'income', i + 3))]
      : DEFAULT_CATS.map(([name, type, emoji, color]) => ({ id: uid(), name, type, emoji, color, budget: 0 }));
  }
  d.accounts ??= []; d.transactions ??= []; d.subscriptions ??= [];
  d.accounts.forEach((a, i) => { a.color ??= COLORS[i % COLORS.length]; a.emoji ??= { Courant: '💳', 'Épargne': '🐷', Livret: '🏦', Investissement: '📈', 'Espèces': '💵' }[a.kind] || '💳'; });
  d.subscriptions.forEach(s => { s.emoji ??= '🔁'; s.auto ??= false; });
  d.goals ??= [];
  d.formulas ??= DEFAULT_FORMULAS.map(f => ({ id: uid(), ...f }));
  d.widgets ??= DEFAULT_WIDGETS.map(type => ({ type, on: true }));
  // Ajoute les nouveaux types de widgets éventuels (désactivés)
  Object.keys(WIDGETS).forEach(t => { if (!d.widgets.some(w => w.type === t)) d.widgets.push({ type: t, on: false }); });
  return d;
}

/* =====================================================================
   Calculs
   ===================================================================== */
const cat = name => D.categories.find(c => c.name === name) || { name, emoji: '❔', color: '#94a3b8', type: 'expense' };
const acc = id => D.accounts.find(a => a.id === id);
const monthOf = t => t.date.slice(0, 7);
function balanceOf(a, until = '9999-12-31') {
  return a.initial + sum(D.transactions.filter(t => t.date <= until), t =>
    t.type === 'income' && t.accountId === a.id ? t.amount :
    t.type === 'expense' && t.accountId === a.id ? -t.amount :
    t.type === 'transfer' ? (t.accountId === a.id ? -t.amount : t.toAccountId === a.id ? t.amount : 0) : 0);
}
const totalBalance = (until) => sum(D.accounts.filter(a => !a.excluded), a => balanceOf(a, until));
const txOf = (ym, type) => D.transactions.filter(t => monthOf(t) === ym && (!type || t.type === type));
const incomeOf = ym => sum(txOf(ym, 'income'), t => t.amount);
const expenseOf = ym => sum(txOf(ym, 'expense'), t => t.amount);
const catSpend = (name, ym) => sum(txOf(ym).filter(t => t.category === name && t.type !== 'transfer'), t => t.amount);
const FREQ = { weekly: ['Hebdomadaire', 52 / 12, s => addDays(s, 7)], monthly: ['Mensuel', 1, s => addMonths(s, 1)], quarterly: ['Trimestriel', 1 / 3, s => addMonths(s, 3)], yearly: ['Annuel', 1 / 12, s => addMonths(s, 12)] };
const subMonthly = s => s.amount * FREQ[s.freq][1];
const subsMonthly = () => sum(D.subscriptions.filter(s => s.active), subMonthly);
function subsDueIn(ym) { // montants des abonnements actifs encore à prélever dans le mois
  let total = 0;
  D.subscriptions.filter(s => s.active).forEach(s => { let n = s.next, guard = 0; while (n.slice(0, 7) <= ym && guard++ < 60) { if (n.slice(0, 7) === ym) total += s.amount; n = FREQ[s.freq][2](n); } });
  return total;
}
const avg3 = f => sum([1, 2, 3].map(i => f(shiftMonth(curMonth, -i)))) / 3;
const goalCurrent = g => g.accountId && acc(g.accountId) ? balanceOf(acc(g.accountId)) : (g.saved || 0);
const monthsBack = (n, end = curMonth) => Array.from({ length: n }, (_, i) => shiftMonth(end, i - n + 1));

/* ---------- Variables disponibles dans les calculs ---------- */
function variables() {
  const v = {}, groups = {};
  const add = (g, name, fn) => { v[name] = fn; (groups[g] ||= []).push(name); };
  add('Général', 'Solde total', () => totalBalance());
  add('Général', 'Revenus du mois', () => incomeOf(curMonth));
  add('Général', 'Dépenses du mois', () => expenseOf(curMonth));
  add('Général', 'Résultat du mois', () => incomeOf(curMonth) - expenseOf(curMonth));
  add('Général', 'Revenus mois précédent', () => incomeOf(shiftMonth(curMonth, -1)));
  add('Général', 'Dépenses mois précédent', () => expenseOf(shiftMonth(curMonth, -1)));
  add('Général', 'Revenus moyens (3 mois)', () => avg3(incomeOf));
  add('Général', 'Dépenses moyennes (3 mois)', () => avg3(expenseOf));
  add('Général', 'Abonnements par mois', subsMonthly);
  add('Général', 'Abonnements à venir ce mois', () => subsDueIn(curMonth));
  add('Général', 'Budget total', () => sum(D.categories, c => c.budget));
  add('Général', 'Jour du mois', () => new Date().getDate());
  add('Général', 'Jours dans le mois', () => new Date(...(([y, m]) => [y, m, 0])(ymd(curMonth))).getDate());
  D.accounts.forEach(a => add('Comptes', `Compte: ${a.name}`, () => balanceOf(a)));
  D.categories.filter(c => c.type === 'expense').forEach(c => add('Dépenses par catégorie', `Dépenses: ${c.name}`, () => catSpend(c.name, curMonth)));
  D.categories.filter(c => c.type === 'income').forEach(c => add('Revenus par catégorie', `Revenus: ${c.name}`, () => catSpend(c.name, curMonth)));
  D.categories.filter(c => c.budget).forEach(c => add('Budgets', `Budget: ${c.name}`, () => c.budget));
  D.goals.forEach(g => { add('Objectifs', `Objectif: ${g.name}`, () => goalCurrent(g)); add('Objectifs', `Cible: ${g.name}`, () => g.target); });
  D.formulas.forEach(f => add('Mes calculs', `Calcul: ${f.name}`, () => evalFormula(f, true)));
  return { v, groups };
}
let evalDepth = 0;
function evalFormula(f, raw) {
  if (evalDepth > 8) throw new Error('Référence circulaire');
  evalDepth++;
  try {
    const { v } = variables();
    const r = Formula.evaluate(f.expr, name => { const k = Object.keys(v).find(k => k.toLowerCase() === name.toLowerCase()); return k ? v[k]() : undefined; });
    if (!isFinite(r)) throw new Error('Division par zéro');
    return r;
  } finally { evalDepth--; }
}
function formatFormula(f, val) {
  const s = f.format === 'percent' ? val.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %'
    : f.format === 'number' ? val.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : fmt(val);
  return s + (f.suffix || '');
}
function safeFormula(f) { try { const v = evalFormula(f); return { ok: true, v, text: formatFormula(f, v) }; } catch (e) { return { ok: false, text: '—', err: e.message }; } }

/* =====================================================================
   Persistance & synchronisation
   ===================================================================== */
let saveTimer;
function persist() {
  setSync('saving'); clearTimeout(saveTimer);
  return new Promise(res => saveTimer = setTimeout(async () => {
    try { await Vault.save(session, D); setSync('ok'); } catch (e) { setSync('err'); toast('⚠️ ' + e.message); }
    res();
  }, 350));
}
async function commit(msg) { render(); if (msg) toast(msg); await persist(); }
function setSync(st) { const el = $('#sync'); el.className = 'sync ' + st; el.textContent = { saving: 'Synchronisation…', ok: 'Synchronisé', err: 'Hors ligne' }[st]; }
async function pull() {
  if (!session || $('#modal').open || editing) return;
  try { const d = await Vault.pullIfNewer(session); if (d) { D = migrate(d); render(); toast('🔄 Mis à jour depuis un autre appareil'); } setSync('ok'); } catch { setSync('err'); }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pull());
setInterval(pull, 60000);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2600); }

/* =====================================================================
   Connexion
   ===================================================================== */
$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const u = $('#auth-user').value.trim(), p = $('#auth-pass').value, btn = $('#auth-submit');
  $('#auth-error').textContent = ''; btn.disabled = true; btn.firstChild.textContent = 'Déchiffrement…';
  try {
    const r = await Vault.open(u, p, emptyData);
    session = r.session; D = migrate(r.data); pass = p;
    localStorage.setItem('compta:last', u);
    enterApp();
  } catch (ex) { $('#auth-error').textContent = ex.message; }
  finally { btn.disabled = false; btn.firstChild.textContent = 'Se connecter'; }
};
if (localStorage.getItem('compta:last')) { $('#auth-user').value = localStorage.getItem('compta:last'); }
$('#logout').onclick = async () => {
  if ($('#sync').classList.contains('saving')) { clearTimeout(saveTimer); try { await Vault.save(session, D); } catch {} }
  session = pass = D = null; try { await Vault.signOut(); } catch {} location.reload(); };
let idle; const resetIdle = () => { clearTimeout(idle); idle = setTimeout(() => session && $('#logout').click(), 15 * 60 * 1000); };
['click', 'keydown', 'mousemove', 'touchstart', 'scroll'].forEach(ev => addEventListener(ev, resetIdle, { passive: true }));

function enterApp() {
  document.documentElement.dataset.theme = D.theme;
  $('#auth').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#who').textContent = session.user; setSync('ok'); resetIdle();
  const navHtml = NAV.map(([k, l, i]) => `<button class="nav-item" data-go="${k}">${i}<span>${l}</span></button>`).join('');
  $('#nav').innerHTML = navHtml;
  $('#bottom-nav').innerHTML = NAV.filter(n => ['dashboard', 'transactions', 'accounts', 'budgets', 'goals', 'settings'].includes(n[0])).map(([k, l, i]) => `<button class="nav-item" data-go="${k}">${i}<span>${l.split(' ')[0]}</span></button>`).join('');
  const auto = processAutoSubs();
  go(location.hash.slice(1) || 'dashboard');
  if (auto) { toast(`🔁 ${auto} prélèvement(s) automatique(s) enregistré(s)`); persist(); }
}
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g && !(editing && g.closest('.widget'))) go(g.dataset.go); });
function go(v) { if (!VIEWS[v]) v = 'dashboard'; view = v; editing = false; history.replaceState(null, '', '#' + v); render(true); scrollTo({ top: 0 }); }
$('#fab').onclick = () => txForm();
addEventListener('keydown', e => { if (e.key.toLowerCase() === 'n' && D && !$('#modal').open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); txForm(); } });

function processAutoSubs() {
  let n = 0; const today = todayStr();
  D.subscriptions.filter(s => s.active && s.auto && s.accountId && acc(s.accountId)).forEach(s => {
    let guard = 0;
    while (s.next <= today && guard++ < 24) { D.transactions.push({ id: uid(), type: 'expense', date: s.next, label: s.name, category: s.category, amount: s.amount, accountId: s.accountId, subId: s.id }); s.next = FREQ[s.freq][2](s.next); n++; }
  });
  return n;
}

/* =====================================================================
   Rendu
   ===================================================================== */
function render(anim) {
  if (!D) return;
  $$('[data-go]').forEach(b => b.classList.toggle('active', b.dataset.go === view));
  const V = VIEWS[view];
  $('#view-title').textContent = V.title;
  $('#view-sub').textContent = typeof V.sub === 'function' ? V.sub() : V.sub || '';
  $('#top-actions').innerHTML = V.actions ? V.actions() : '';
  Object.values(charts).forEach(c => c.destroy()); charts = {};
  const el = $('#view');
  el.innerHTML = V.render();
  if (anim) { el.style.animation = 'none'; el.offsetHeight; el.style.animation = ''; }
  V.after?.(el);
  bindCommon(el);
  requestAnimationFrame(() => { $$('.bar > i[data-w]').forEach(i => i.style.width = i.dataset.w + '%'); $$('.ring[data-p]').forEach(r => r.style.setProperty('--p', r.dataset.p)); countUp(); });
}
function bindCommon(el) {
  $$('[data-month]', document).forEach(b => b.onclick = () => { curMonth = b.dataset.month === 'now' ? todayStr().slice(0, 7) : shiftMonth(curMonth, +b.dataset.month); render(); });
}
function countUp() {
  $$('[data-count]').forEach(el => {
    const to = +el.dataset.count, dur = 700, t0 = performance.now(), f = el.dataset.fmt;
    const show = v => el.textContent = f === 'pct' ? v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %' : fmt0(v);
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); show(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
const monthNav = () => `<div class="month-nav"><button data-month="-1" title="Mois précédent">‹</button><span>${monthLabel(curMonth)}</span><button data-month="1" title="Mois suivant">›</button></div>${curMonth !== todayStr().slice(0, 7) ? '<button class="btn sm ghost" data-month="now">Aujourd\'hui</button>' : ''}`;
const empty = (icon, text, btn = '') => `<div class="empty"><span class="big">${icon}</span>${text}${btn ? `<div style="margin-top:14px">${btn}</div>` : ''}</div>`;
const bar = (pct, color, over) => `<div class="bar ${over ? 'over' : ''}"><i data-w="${clamp(pct, 0, 100).toFixed(1)}" style="${color ? `--c:${color}` : ''}"></i></div>`;

function txItem(t, showDate) {
  const c = t.type === 'transfer' ? { emoji: '🔁', color: '#22d3ee' } : cat(t.category);
  const a = acc(t.accountId), to = acc(t.toAccountId);
  const sub = t.type === 'transfer' ? `${esc(a?.name || '?')} → ${esc(to?.name || '?')}` : `${esc(t.category)} · ${esc(a?.name || '—')}`;
  const amt = t.type === 'income' ? `<span class="pos">+${fmt(t.amount)}</span>` : t.type === 'expense' ? `−${fmt(t.amount)}` : `<span style="color:var(--a2)">${fmt(t.amount)}</span>`;
  return `<div class="item" data-tx="${t.id}"><div class="bubble" style="--c:${c.color}">${c.emoji}</div><div class="main"><div class="t">${esc(t.label)}</div><div class="s">${sub}${t.note ? ' · ' + esc(t.note) : ''}</div></div><div class="amt">${amt}${showDate ? `<small>${dateLabel(t.date)}</small>` : ''}</div></div>`;
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tx]'); if (t && !editing) return txForm(D.transactions.find(x => x.id === t.dataset.tx));
  const a = e.target.closest('[data-acc]'); if (a && !editing) return a.dataset.acc === 'new' ? accountForm() : accountForm(acc(a.dataset.acc));
  const g = e.target.closest('[data-goal]'); if (g && !editing && !e.target.closest('button')) return goalForm(D.goals.find(x => x.id === g.dataset.goal));
  const s = e.target.closest('[data-sub]'); if (s && !editing && !e.target.closest('button,label')) return subForm(D.subscriptions.find(x => x.id === s.dataset.sub));
  const f = e.target.closest('[data-formula]'); if (f && !editing) return formulaForm(D.formulas.find(x => x.id === f.dataset.formula));
  const c = e.target.closest('[data-cat]'); if (c && !editing) return catForm(D.categories.find(x => x.id === c.dataset.cat));
  const act = e.target.closest('[data-act]'); if (act) ACTIONS[act.dataset.act]?.(act.dataset.id, act);
});

/* =====================================================================
   Widgets du tableau de bord (modulaires)
   ===================================================================== */
const WIDGETS = {
  kpis: { title: 'Indicateurs clés', w: 12, render() {
    const inc = incomeOf(curMonth), exp = expenseOf(curMonth), pInc = incomeOf(shiftMonth(curMonth, -1)), pExp = expenseOf(shiftMonth(curMonth, -1));
    const total = totalBalance(), prevTotal = totalBalance(shiftMonth(curMonth, -1) + '-31');
    const d = (a, b, inv) => { if (!b) return ''; const p = (a - b) / Math.abs(b) * 100; const good = inv ? p <= 0 : p >= 0; return `<span class="delta ${good ? 'pos' : 'neg'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)} % vs mois préc.</span>`; };
    return `<div class="kpis">
      <div class="card kpi hero click" data-go="accounts" style="--c:var(--a1)"><div class="ico">💎</div><div class="lbl">Patrimoine total</div><div class="val" data-count="${total}"></div>${d(total, prevTotal)}</div>
      <div class="card kpi click" data-go="transactions" style="--c:var(--pos)"><div class="ico">↗️</div><div class="lbl">Revenus · ${monthLabel(curMonth, { month: 'long' })}</div><div class="val pos" data-count="${inc}"></div>${d(inc, pInc)}</div>
      <div class="card kpi click" data-go="transactions" style="--c:var(--neg)"><div class="ico">↘️</div><div class="lbl">Dépenses · ${monthLabel(curMonth, { month: 'long' })}</div><div class="val neg" data-count="${exp}"></div>${d(exp, pExp, true)}</div>
      <div class="card kpi" style="--c:var(--a2)"><div class="ico">⚖️</div><div class="lbl">Résultat du mois</div><div class="val ${inc - exp >= 0 ? 'pos' : 'neg'}" data-count="${inc - exp}"></div><span class="delta">${inc ? ((inc - exp) / inc * 100).toFixed(0) + " % d'épargne" : '—'}</span></div>
    </div>`; } },
  flow: { title: 'Gains et pertes', w: 8, render() {
    return `<div class="card"><div class="card-h"><h3>📊 Gains et pertes</h3><select id="flow-range" style="width:auto"><option value="6">6 mois</option><option value="12" selected>12 mois</option><option value="24">24 mois</option></select></div><div class="chart-box tall"><canvas id="c-flow"></canvas></div></div>`; },
    after() { const r = $('#flow-range'); r.value = D.flowRange || 12; r.onchange = () => { D.flowRange = +r.value; render(); persist(); }; flowChart(); } },
  accounts: { title: 'Mes comptes', w: 4, render() {
    const list = D.accounts.map(a => `<div class="item" data-acc="${a.id}"><div class="bubble" style="--c:${a.color}">${a.emoji}</div><div class="main"><div class="t">${esc(a.name)}</div><div class="s">${esc(a.kind)}</div></div><div class="amt ${balanceOf(a) < 0 ? 'neg' : ''}">${fmt(balanceOf(a))}</div></div>`).join('');
    return `<div class="card"><div class="card-h"><h3>🏦 Mes comptes</h3><button class="link" data-go="accounts">Tout voir →</button></div><div class="list">${list || empty('🏦', 'Aucun compte', '<button class="btn sm primary" data-acc="new">+ Créer un compte</button>')}</div></div>`; } },
  budgets: { title: 'Budgets du mois', w: 4, render() {
    const b = D.categories.filter(c => c.budget > 0);
    const list = b.map(c => { const s = catSpend(c.name, curMonth), p = s / c.budget * 100; return `<div style="margin-bottom:14px" class="item" data-cat="${c.id}"><div class="main"><div style="display:flex;justify-content:space-between"><span class="t">${c.emoji} ${esc(c.name)}</span><span class="small ${p > 100 ? 'neg' : 'muted'}">${fmt0(s)} / ${fmt0(c.budget)}</span></div>${bar(p, c.color, p > 100)}</div></div>`; }).join('');
    return `<div class="card"><div class="card-h"><h3>🎯 Budgets du mois</h3><button class="link" data-go="budgets">Gérer →</button></div>${list || empty('🎯', 'Aucun budget défini', '<button class="btn sm" data-go="budgets">Définir mes budgets</button>')}</div>`; } },
  categories: { title: 'Dépenses par catégorie', w: 4, render() {
    return `<div class="card"><div class="card-h"><h3>🍩 Dépenses par catégorie</h3></div><div class="chart-box"><canvas id="c-cat"></canvas></div></div>`; }, after: catChart },
  goals: { title: "Objectifs d'épargne", w: 4, render() {
    const list = D.goals.slice(0, 4).map(g => { const c = goalCurrent(g), p = g.target ? c / g.target * 100 : 0; return `<div class="item" data-goal="${g.id}"><div class="bubble" style="--c:${g.color}">${g.emoji}</div><div class="main"><div style="display:flex;justify-content:space-between"><span class="t">${esc(g.name)}</span><span class="small muted">${p.toFixed(0)} %</span></div>${bar(p, g.color)}</div></div>`; }).join('');
    return `<div class="card"><div class="card-h"><h3>🚀 Objectifs</h3><button class="link" data-go="goals">Tout voir →</button></div>${list || empty('🚀', 'Aucun objectif', '<button class="btn sm" data-act="new-goal">+ Créer un objectif</button>')}</div>`; } },
  formulas: { title: 'Mes calculs', w: 8, render() {
    const list = D.formulas.map(f => { const r = safeFormula(f); return `<div class="card kpi click" data-formula="${f.id}" style="--c:${f.color || 'var(--a2)'}" title="${esc(r.err || f.expr)}"><div class="lbl">${f.emoji || '🧮'} ${esc(f.name)}</div><div class="val ${r.ok && r.v < 0 ? 'neg' : ''}">${r.text}</div></div>`; }).join('');
    return `<div class="card"><div class="card-h"><h3>🧮 Mes calculs</h3><button class="link" data-act="new-formula">+ Nouveau calcul</button></div><div class="kpis" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">${list || empty('🧮', 'Aucun calcul')}</div></div>`; } },
  balance: { title: 'Évolution du patrimoine', w: 8, render() {
    return `<div class="card"><div class="card-h"><h3>📈 Évolution du patrimoine</h3></div><div class="chart-box"><canvas id="c-bal"></canvas></div></div>`; }, after: balanceChart },
  upcoming: { title: 'Prochains prélèvements', w: 4, render() {
    const list = D.subscriptions.filter(s => s.active).sort((a, b) => a.next.localeCompare(b.next)).slice(0, 5).map(s => { const c = cat(s.category); return `<div class="item" data-sub="${s.id}"><div class="bubble" style="--c:${c.color}">${s.emoji}</div><div class="main"><div class="t">${esc(s.name)}</div><div class="s">${dateLabel(s.next)} · ${relDay(s.next)}</div></div><div class="amt">${fmt(s.amount)}</div></div>`; }).join('');
    return `<div class="card"><div class="card-h"><h3>🔁 Prochains prélèvements</h3><button class="link" data-go="subscriptions">Tout voir →</button></div><div class="list">${list || empty('🔁', 'Aucun abonnement actif')}</div></div>`; } },
  recent: { title: 'Dernières opérations', w: 8, render() {
    const list = [...D.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7).map(t => txItem(t, true)).join('');
    return `<div class="card"><div class="card-h"><h3>🧾 Dernières opérations</h3><button class="link" data-go="transactions">Tout voir →</button></div><div class="list">${list || empty('🧾', 'Aucune opération', '<button class="btn sm primary" data-act="new-tx">+ Ajouter une opération</button>')}</div></div>`; } },
  networth: { title: 'Répartition du patrimoine', w: 4, render() {
    return `<div class="card"><div class="card-h"><h3>🥧 Répartition du patrimoine</h3></div><div class="chart-box"><canvas id="c-nw"></canvas></div></div>`; }, after: networthChart },
  calendar: { title: 'Dépenses par jour', w: 8, render() {
    return `<div class="card"><div class="card-h"><h3>🗓️ Dépenses jour par jour</h3></div><div class="chart-box short"><canvas id="c-days"></canvas></div></div>`; }, after: daysChart },
};

/* ---------- Graphiques ---------- */
function themeColors() { const s = getComputedStyle(document.documentElement); const g = n => s.getPropertyValue(n).trim(); return { pos: g('--pos'), neg: g('--neg'), a1: '#7c5cff', a2: '#22d3ee', grid: g('--line'), txt: g('--muted'), card: g('--card-solid') }; }
function chartDefaults() {
  const c = themeColors();
  Object.assign(Chart.defaults, { color: c.txt, borderColor: c.grid }); Chart.defaults.font.family = '"Inter var", Inter, system-ui'; Chart.defaults.font.size = 12;
  Chart.defaults.plugins.legend.labels.usePointStyle = true; Chart.defaults.plugins.legend.labels.boxWidth = 8;
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: c.card, titleColor: getComputedStyle(document.documentElement).getPropertyValue('--text'), bodyColor: c.txt, borderColor: c.grid, borderWidth: 1, padding: 12, cornerRadius: 12, boxPadding: 4 });
  return c;
}
function grad(ctx, color, a = .35) { const g = ctx.createLinearGradient(0, 0, 0, ctx.canvas.clientHeight || 300); g.addColorStop(0, color + Math.round(a * 255).toString(16).padStart(2, '0')); g.addColorStop(1, color + '00'); return g; }
function mk(id, cfg) { const el = document.getElementById(id); if (!el) return; charts[id] = new Chart(el, cfg); }
const moneyAxis = { ticks: { callback: v => fmt(v, { dec: 0 }) }, grid: { color: c => c.tick && c.tick.value === 0 ? 'rgba(139,145,168,.45)' : themeColors().grid } };
function flowChart() {
  const c = chartDefaults(), months = monthsBack(D.flowRange || 12);
  const inc = months.map(incomeOf), exp = months.map(expenseOf), net = inc.map((v, i) => v - exp[i]);
  mk('c-flow', { data: { labels: months.map(m => monthLabel(m, { month: 'short' })), datasets: [
    { type: 'bar', label: 'Revenus', data: inc, backgroundColor: c.pos, borderRadius: 7, borderSkipped: false, maxBarThickness: 26 },
    { type: 'bar', label: 'Dépenses', data: exp.map(v => -v), backgroundColor: c.neg, borderRadius: 7, borderSkipped: false, maxBarThickness: 26 },
    { type: 'line', label: 'Résultat net', data: net, borderColor: c.a1, backgroundColor: c.a1, borderWidth: 3, tension: .4, pointRadius: 4, pointHoverRadius: 7, pointBackgroundColor: c.card, pointBorderWidth: 2 },
  ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, animation: { duration: 900, easing: 'easeOutQuart' },
    onClick: (e, els) => { if (els[0]) { curMonth = months[els[0].index]; render(); } },
    scales: { x: { stacked: true, grid: { display: false } }, y: { ...moneyAxis } }, plugins: { tooltip: { callbacks: { label: x => ` ${x.dataset.label} : ${fmt(Math.abs(x.raw))}` } }, legend: { position: 'top', align: 'end' } } } });
}
function balanceChart() {
  const c = chartDefaults(), months = monthsBack(12);
  mk('c-bal', { type: 'line', data: { labels: months.map(m => monthLabel(m, { month: 'short' })), datasets: [{ label: 'Patrimoine', data: months.map(m => totalBalance(m + '-31')), borderColor: c.a2, borderWidth: 3, fill: true, backgroundColor: ctx => grad(ctx.chart.ctx, '#22d3ee', .3), tension: .4, pointRadius: 0, pointHoverRadius: 6 }] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ' ' + fmt(x.raw) } } }, scales: { x: { grid: { display: false } }, y: { ...moneyAxis } } } });
}
function catChart() {
  chartDefaults();
  const cats = D.categories.filter(c => c.type === 'expense').map(c => ({ c, v: catSpend(c.name, curMonth) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  const total = sum(cats, x => x.v);
  mk('c-cat', { type: 'doughnut', data: { labels: cats.length ? cats.map(x => `${x.c.emoji} ${x.c.name}`) : ['Aucune dépense'], datasets: [{ data: cats.length ? cats.map(x => x.v) : [1], backgroundColor: cats.length ? cats.map(x => x.c.color) : ['rgba(139,145,168,.2)'], borderWidth: 0, hoverOffset: 10, spacing: 2, borderRadius: 6 }] },
    options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'right' }, tooltip: { enabled: !!cats.length, callbacks: { label: x => ` ${fmt(x.raw)} (${(x.raw / total * 100).toFixed(0)} %)` } } } },
    plugins: [{ id: 'center', afterDraw(ch) { const { ctx, chartArea: a } = ch; ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text'); ctx.font = '700 17px Inter'; ctx.fillText(fmt(total, { dec: 0 }), (a.left + a.right) / 2, (a.top + a.bottom) / 2 + 2); ctx.font = '500 11px Inter'; ctx.fillStyle = '#8b91a8'; ctx.fillText('dépensés', (a.left + a.right) / 2, (a.top + a.bottom) / 2 + 18); ctx.restore(); } }] });
}
function networthChart() {
  chartDefaults();
  const a = D.accounts.map(x => ({ x, v: balanceOf(x) })).filter(y => y.v > 0);
  mk('c-nw', { type: 'doughnut', data: { labels: a.map(y => `${y.x.emoji} ${y.x.name}`), datasets: [{ data: a.map(y => y.v), backgroundColor: a.map(y => y.x.color), borderWidth: 0, spacing: 2, borderRadius: 6, hoverOffset: 10 }] }, options: { maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: x => ' ' + fmt(x.raw) } } } } });
}
function daysChart() {
  const c = chartDefaults(), n = new Date(...(([y, m]) => [y, m, 0])(ymd(curMonth))).getDate();
  const days = Array.from({ length: n }, (_, i) => sum(txOf(curMonth, 'expense').filter(t => +t.date.slice(8) === i + 1), t => t.amount));
  mk('c-days', { type: 'bar', data: { labels: days.map((_, i) => i + 1), datasets: [{ label: 'Dépenses', data: days, backgroundColor: ctx => grad(ctx.chart.ctx, '#fb7185', .9), borderRadius: 5, maxBarThickness: 18 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: x => `${x[0].label} ${monthLabel(curMonth, { month: 'long' })}`, label: x => ' ' + fmt(x.raw) } } }, scales: { x: { grid: { display: false } }, y: { ...moneyAxis } } } });
}

/* =====================================================================
   Vues
   ===================================================================== */
const VIEWS = {
  dashboard: {
    title: 'Tableau de bord', sub: () => `Bonjour 👋 Voici l'état de vos finances en ${monthLabel(curMonth)}.`,
    actions: () => `${monthNav()}<button class="btn ${editing ? 'primary' : ''}" data-act="edit-dash">${editing ? '✓ Terminer' : '✏️ Personnaliser'}</button>`,
    render() {
      const ws = D.widgets.filter(w => w.on && WIDGETS[w.type]);
      const html = ws.map(w => { const W = WIDGETS[w.type], width = w.w || W.w; return `<div class="widget w-${width}" data-widget="${w.type}" draggable="${editing}"><div class="w-tools"><button data-act="w-size" data-id="${w.type}">↔ ${width === 12 ? 'Large' : width === 8 ? 'Moyen' : width === 6 ? 'Demi' : 'Petit'}</button><button data-act="w-hide" data-id="${w.type}">✕ Masquer</button></div>${W.render()}</div>`; }).join('');
      const hidden = D.widgets.filter(w => !w.on && WIDGETS[w.type]);
      return `<div class="grid ${editing ? 'editing' : ''}" id="dash">${html}</div>${editing ? `<div class="add-widgets"><span class="muted small" style="width:100%">Glissez-déposez les blocs pour les réorganiser. Ajoutez des blocs :</span>${hidden.map(w => `<button class="chip" data-act="w-show" data-id="${w.type}">＋ ${WIDGETS[w.type].title}</button>`).join('') || '<span class="faint small">Tous les blocs sont affichés.</span>'}<span class="spacer"></span><button class="chip" data-act="w-reset">↺ Disposition par défaut</button></div>` : ''}`;
    },
    after() {
      D.widgets.filter(w => w.on).forEach(w => WIDGETS[w.type]?.after?.());
      if (!editing) return;
      let dragged;
      $$('.widget').forEach(el => {
        el.ondragstart = e => { dragged = el.dataset.widget; el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
        el.ondragend = () => el.classList.remove('dragging');
        el.ondragover = e => { e.preventDefault(); el.classList.add('drop'); };
        el.ondragleave = () => el.classList.remove('drop');
        el.ondrop = e => { e.preventDefault(); el.classList.remove('drop'); const to = el.dataset.widget; if (!dragged || dragged === to) return;
          const ws = D.widgets, from = ws.findIndex(w => w.type === dragged), [m] = ws.splice(from, 1); ws.splice(ws.findIndex(w => w.type === to), 0, m); render(); persist(); };
      });
    },
  },

  transactions: {
    title: 'Opérations', sub: 'Toutes vos entrées, sorties et virements.',
    actions: () => `${monthNav()}<button class="btn" data-act="csv">⬇ CSV</button><button class="btn primary" data-act="new-tx">＋ Opération</button>`,
    render() {
      const f = D.txFilter ||= { q: '', acc: '', type: '', cat: '', all: false };
      let list = D.transactions.filter(t => (f.all || monthOf(t) === curMonth) && (!f.acc || t.accountId === f.acc || t.toAccountId === f.acc) && (!f.type || t.type === f.type) && (!f.cat || t.category === f.cat)
        && (!f.q || `${t.label} ${t.category} ${t.note || ''} ${t.amount}`.toLowerCase().includes(f.q.toLowerCase()))).sort((a, b) => b.date.localeCompare(a.date) || (b.id > a.id ? 1 : -1));
      const inc = sum(list.filter(t => t.type === 'income'), t => t.amount), exp = sum(list.filter(t => t.type === 'expense'), t => t.amount);
      const byDay = {}; list.forEach(t => (byDay[t.date] ||= []).push(t));
      const groups = Object.entries(byDay).map(([d, ts]) => { const net = sum(ts, t => t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0); return `<div class="day-h"><span>${dateLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span><span class="${net >= 0 ? 'pos' : ''}">${signed(net)}</span></div>${ts.map(t => txItem(t)).join('')}`; }).join('');
      return `<div class="sum-bar"><div class="card"><span class="muted small">Revenus</span><b class="pos">${fmt(inc)}</b></div><div class="card"><span class="muted small">Dépenses</span><b class="neg">${fmt(exp)}</b></div><div class="card"><span class="muted small">Solde de la période</span><b class="${inc - exp >= 0 ? 'pos' : 'neg'}">${signed(inc - exp)}</b></div><div class="card"><span class="muted small">Nombre d'opérations</span><b>${list.length}</b></div></div>
      <div class="card"><div class="filters">
        <input type="search" id="f-q" placeholder="🔍 Rechercher un libellé, une catégorie, un montant…" value="${esc(f.q)}">
        <select id="f-type"><option value="">Tous types</option><option value="expense">Dépenses</option><option value="income">Revenus</option><option value="transfer">Virements</option></select>
        <select id="f-acc"><option value="">Tous les comptes</option>${D.accounts.map(a => `<option value="${a.id}">${a.emoji} ${esc(a.name)}</option>`).join('')}</select>
        <select id="f-cat"><option value="">Toutes catégories</option>${D.categories.map(c => `<option value="${esc(c.name)}">${c.emoji} ${esc(c.name)}</option>`).join('')}</select>
        <label class="check" style="margin:0;flex:0 0 auto"><input type="checkbox" id="f-all" ${f.all ? 'checked' : ''}> Tous les mois</label>
      </div><div class="list">${groups || empty('🧾', 'Aucune opération pour ces critères.', '<button class="btn sm primary" data-act="new-tx">＋ Ajouter une opération</button>')}</div></div>`;
    },
    after() {
      const f = D.txFilter; $('#f-type').value = f.type; $('#f-acc').value = f.acc; $('#f-cat').value = f.cat;
      const upd = () => { Object.assign(f, { q: $('#f-q').value, type: $('#f-type').value, acc: $('#f-acc').value, cat: $('#f-cat').value, all: $('#f-all').checked }); const pos = $('#f-q').selectionStart; render(); const q = $('#f-q'); if (document.activeElement !== q && f.q) { q.focus(); q.setSelectionRange(pos, pos); } };
      $('#f-q').oninput = () => { clearTimeout(this._q); this._q = setTimeout(upd, 220); };
      ['#f-type', '#f-acc', '#f-cat', '#f-all'].forEach(s => $(s).onchange = upd);
    },
  },

  accounts: {
    title: 'Comptes', sub: () => `Patrimoine total : ${fmt(totalBalance())}`,
    actions: () => `<button class="btn" data-act="new-transfer">🔁 Virement</button><button class="btn primary" data-acc="new">＋ Compte</button>`,
    render() {
      const m = todayStr().slice(0, 7);
      const cards = D.accounts.map(a => { const b = balanceOf(a), prev = balanceOf(a, shiftMonth(m, -1) + '-31'), ch = b - prev;
        return `<div class="acc-card" data-acc="${a.id}" style="--c:${a.color}"><div class="top"><span class="emoji">${a.emoji}</span><span class="kind">${esc(a.kind)}</span></div><div><div class="name">${esc(a.name)}${a.excluded ? ' · <small>hors total</small>' : ''}</div><div class="bal">${fmt(b)}</div><div class="chg">${ch >= 0 ? '▲' : '▼'} ${fmt(Math.abs(ch))} ce mois</div></div></div>`; }).join('');
      return `<div class="acc-grid">${cards}<div class="acc-card add" data-acc="new"><span style="font-size:28px">＋</span>Ajouter un compte</div></div>
        ${D.accounts.length ? `<div class="grid" style="margin-top:22px"><div class="w-8">${WIDGETS.balance.render()}</div><div class="w-4">${WIDGETS.networth.render()}</div></div>` : ''}`;
    },
    after() { if (D.accounts.length) { balanceChart(); networthChart(); } },
  },

  budgets: {
    title: 'Budgets', sub: 'Fixez une limite mensuelle par catégorie et suivez-la en temps réel.',
    actions: () => monthNav(),
    render() {
      const exp = D.categories.filter(c => c.type === 'expense');
      const tb = sum(exp, c => c.budget), ts = sum(exp.filter(c => c.budget), c => catSpend(c.name, curMonth));
      const dim = new Date(...(([y, m]) => [y, m, 0])(ymd(curMonth))).getDate(), isNow = curMonth === todayStr().slice(0, 7), day = isNow ? new Date().getDate() : dim;
      const rows = exp.map(c => { const s = catSpend(c.name, curMonth), p = c.budget ? s / c.budget * 100 : 0, left = c.budget - s, proj = isNow && day ? s / day * dim : s;
        return `<div class="card" style="padding:16px 18px"><div class="item" data-cat="${c.id}" style="margin:0 -10px"><div class="bubble" style="--c:${c.color}">${c.emoji}</div><div class="main"><div style="display:flex;justify-content:space-between;gap:10px"><span class="t">${esc(c.name)}</span><span class="small">${c.budget ? `<b class="${left < 0 ? 'neg' : ''}">${fmt0(s)}</b> <span class="muted">/ ${fmt0(c.budget)}</span>` : `<span class="muted">${fmt0(s)} · pas de budget</span>`}</span></div>
          ${c.budget ? bar(p, c.color, p > 100) + `<div class="s" style="margin-top:6px">${left >= 0 ? `Reste <b>${fmt(left)}</b>` : `<span class="neg">Dépassé de ${fmt(-left)}</span>`}${isNow && proj > c.budget && left >= 0 ? ` · <span class="warn">⚠ projection fin de mois : ${fmt0(proj)}</span>` : ''}</div>` : ''}</div></div></div>`; }).join('');
      return `<div class="kpis" style="margin-bottom:18px"><div class="card kpi hero"><div class="lbl">Budget total</div><div class="val" data-count="${tb}"></div></div><div class="card kpi" style="--c:var(--neg)"><div class="lbl">Dépensé (catégories budgétées)</div><div class="val" data-count="${ts}"></div>${tb ? bar(ts / tb * 100, null, ts > tb) : ''}</div><div class="card kpi" style="--c:var(--pos)"><div class="lbl">Reste disponible</div><div class="val ${tb - ts < 0 ? 'neg' : 'pos'}" data-count="${tb - ts}"></div></div></div>
        <p class="muted small" style="margin:0 0 12px">💡 Cliquez sur une catégorie pour définir ou modifier son budget.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px">${rows}</div>`;
    },
  },

  goals: {
    title: "Objectifs d'épargne", sub: 'Vos projets, et le chemin pour les atteindre.',
    actions: () => `<button class="btn primary" data-act="new-goal">＋ Objectif</button>`,
    render() {
      const cards = D.goals.map(g => { const c = goalCurrent(g), p = g.target ? c / g.target * 100 : 0, left = Math.max(0, g.target - c);
        const months = g.deadline ? Math.max(1, (ymd(g.deadline)[0] - new Date().getFullYear()) * 12 + ymd(g.deadline)[1] - 1 - new Date().getMonth()) : 0;
        return `<div class="card" data-goal="${g.id}" style="cursor:pointer"><div class="goal"><div class="ring" data-p="${clamp(p, 0, 100)}" style="--c:${g.color}"><span>${p.toFixed(0)}%</span></div><div style="flex:1;min-width:0"><div class="t" style="font-size:16px;font-weight:700">${g.emoji} ${esc(g.name)}</div><div class="muted small">${fmt(c)} sur ${fmt(g.target)}</div>
          <div class="small" style="margin-top:6px">${p >= 100 ? '🎉 <b class="pos">Objectif atteint !</b>' : `Reste <b>${fmt(left)}</b>${g.deadline ? ` · ${fmt(left / months)}/mois jusqu'au ${dateLabel(g.deadline, { month: 'short', year: 'numeric' })}` : ''}`}</div>
          <div class="muted tiny" style="margin-top:4px">${g.accountId && acc(g.accountId) ? `Lié au compte ${acc(g.accountId).emoji} ${esc(acc(g.accountId).name)}` : 'Suivi manuel'}</div></div></div>
          ${!g.accountId ? `<div class="row" style="margin-top:14px"><button class="btn sm" data-act="goal-add" data-id="${g.id}">＋ Ajouter de l'argent</button></div>` : ''}</div>`; }).join('');
      return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:18px">${cards || `<div class="card">${empty('🚀', 'Aucun objectif pour le moment. Vacances, apport, fonds d\'urgence…', '<button class="btn primary" data-act="new-goal">＋ Créer mon premier objectif</button>')}</div>`}</div>`;
    },
  },

  subscriptions: {
    title: 'Abonnements', sub: () => `${D.subscriptions.filter(s => s.active).length} actifs · ${fmt(subsMonthly())} / mois · ${fmt(subsMonthly() * 12)} / an`,
    actions: () => `<button class="btn primary" data-act="new-sub">＋ Abonnement</button>`,
    render() {
      const list = [...D.subscriptions].sort((a, b) => (b.active - a.active) || a.next.localeCompare(b.next)).map(s => { const c = cat(s.category), n = daysUntil(s.next);
        return `<div class="item ${s.active ? '' : 'off'}" data-sub="${s.id}"><div class="bubble" style="--c:${c.color}">${s.emoji}</div><div class="main"><div class="t">${esc(s.name)} ${s.auto ? '<span class="tag" style="--c:#22d3ee">auto</span>' : ''}</div><div class="s">${FREQ[s.freq][0]} · ${esc(s.category)} · ${s.active ? `<span class="${n < 0 ? 'neg' : n <= 3 ? 'warn' : ''}">${dateLabel(s.next)} (${relDay(s.next)})</span>` : 'en pause'}</div></div>
          <div class="amt">${fmt(s.amount)}<small>≈ ${fmt(subMonthly(s))}/mois</small></div>
          ${s.active ? `<button class="btn sm" data-act="pay-sub" data-id="${s.id}" title="Enregistrer le prélèvement">✓ Payé</button>` : ''}
          <label class="switch" title="Actif / en pause"><input type="checkbox" data-act="toggle-sub" data-id="${s.id}" ${s.active ? 'checked' : ''}><span></span></label></div>`; }).join('');
      return `<div class="kpis" style="margin-bottom:18px"><div class="card kpi hero"><div class="lbl">Coût mensuel</div><div class="val" data-count="${subsMonthly()}"></div></div><div class="card kpi" style="--c:var(--neg)"><div class="lbl">Coût annuel</div><div class="val" data-count="${subsMonthly() * 12}"></div></div><div class="card kpi" style="--c:var(--warn)"><div class="lbl">À prélever ce mois-ci</div><div class="val" data-count="${subsDueIn(todayStr().slice(0, 7))}"></div></div></div>
        <div class="card"><div class="list">${list || empty('🔁', 'Aucun abonnement.', '<button class="btn sm primary" data-act="new-sub">＋ Ajouter un abonnement</button>')}</div>
        <p class="muted tiny" style="margin:14px 0 0">« ✓ Payé » enregistre la dépense et avance la date. Les abonnements « auto » sont enregistrés tout seuls à chaque connexion.</p></div>`;
    },
  },

  formulas: {
    title: 'Calculs personnalisés', sub: 'Combinez vos comptes, catégories, budgets et objectifs dans vos propres formules.',
    actions: () => `${monthNav()}<button class="btn primary" data-act="new-formula">＋ Calcul</button>`,
    render() {
      const cards = D.formulas.map(f => { const r = safeFormula(f); return `<div class="card kpi formula-card click" data-formula="${f.id}" style="--c:${f.color || 'var(--a2)'}"><div class="lbl">${f.emoji || '🧮'} ${esc(f.name)}</div><div class="val ${r.ok && r.v < 0 ? 'neg' : ''}">${r.text}</div><code title="${esc(f.expr)}">${esc(f.expr)}</code>${r.ok ? '' : `<div class="tiny neg" style="margin-top:6px">⚠ ${esc(r.err)}</div>`}</div>`; }).join('');
      return `<div class="kpis" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">${cards}<div class="card kpi click" data-act="new-formula" style="display:grid;place-items:center;border-style:dashed;min-height:140px"><span class="muted" style="font-weight:600">＋ Nouveau calcul</span></div></div>
      <div class="card" style="margin-top:20px"><h3 style="font-size:15px;margin-bottom:10px">📘 Comment ça marche ?</h3><div class="muted small" style="line-height:1.8">
        Écrivez une formule avec des <b>variables entre crochets</b>, par exemple <code>[Compte: Livret A] + [Compte: Compte courant]</code>.<br>
        Opérateurs : <code>+ − * / ^ %</code> et parenthèses. Fonctions : <code>min(a; b)</code>, <code>max</code>, <code>abs</code>, <code>arrondi(x; 2)</code>, <code>moyenne</code>, <code>somme</code>, <code>si(condition; alors; sinon)</code>. Comparaisons : <code>&gt; &lt; &gt;= &lt;= = &lt;&gt;</code>.<br>
        Un calcul peut en utiliser un autre : <code>[Calcul: Reste à vivre] / 30</code>. Les calculs s'appliquent au mois sélectionné et s'affichent sur le tableau de bord.</div></div>`;
    },
  },

  settings: {
    title: 'Réglages', sub: 'Personnalisez votre application.',
    render() {
      const rows = t => D.categories.filter(c => c.type === t).map(c => `<tr data-cat="${c.id}" style="cursor:pointer"><td><span class="tag" style="--c:${c.color}">${c.emoji} ${esc(c.name)}</span></td><td class="r muted">${c.budget ? fmt0(c.budget) + '/mois' : '—'}</td><td class="r muted small">${D.transactions.filter(x => x.category === c.name).length} op.</td></tr>`).join('');
      return `<div class="grid">
        <div class="card w-6"><div class="card-h"><h3>🏷️ Catégories de dépenses</h3><button class="link" data-act="new-cat" data-id="expense">＋ Ajouter</button></div><table><tbody>${rows('expense')}</tbody></table></div>
        <div class="card w-6"><div class="card-h"><h3>💰 Catégories de revenus</h3><button class="link" data-act="new-cat" data-id="income">＋ Ajouter</button></div><table><tbody>${rows('income')}</tbody></table>
          <div class="card-h" style="margin-top:26px"><h3>🎨 Apparence</h3></div>
          <div class="row"><label class="field"><span>Thème</span><select id="s-theme"><option value="dark">🌙 Sombre</option><option value="light">☀️ Clair</option></select></label>
          <label class="field"><span>Devise</span><select id="s-cur">${['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'MAD', 'XOF', 'DZD', 'TND'].map(c => `<option>${c}</option>`).join('')}</select></label></div></div>
        <div class="card w-6"><div class="card-h"><h3>💾 Sauvegarde</h3></div><p class="muted small" style="margin-top:0">Vos données sont synchronisées en ligne et chiffrées. Gardez aussi une copie locale de temps en temps.</p>
          <div class="row" style="justify-content:flex-start"><button class="btn" data-act="export">⬇ Exporter (chiffré)</button><label class="btn">⬆ Importer<input type="file" id="s-import" accept=".json" hidden></label><button class="btn" data-act="csv">⬇ CSV (Excel)</button></div></div>
        <div class="card w-6"><div class="card-h"><h3>🔐 Sécurité</h3></div>
          <label class="field"><span>Nouveau mot de passe (10 caractères min.)</span><input type="password" id="s-pass" minlength="10" autocomplete="new-password"></label>
          <label class="field"><span>Confirmer</span><input type="password" id="s-pass2" autocomplete="new-password"></label>
          <button class="btn" data-act="change-pass">Changer le mot de passe</button>
          <p class="muted tiny">Déconnexion automatique après 15 minutes d'inactivité. ⚠ Sans votre mot de passe, les données ne peuvent pas être récupérées.</p></div>
        <div class="card w-12"><div class="card-h"><h3>🧪 Données</h3></div><div class="row" style="justify-content:flex-start"><button class="btn" data-act="demo">✨ Charger des données d'exemple</button><button class="btn danger" data-act="wipe">🗑 Tout effacer</button></div></div>
      </div>`;
    },
    after() {
      $('#s-theme').value = D.theme; $('#s-cur').value = D.currency;
      $('#s-theme').onchange = e => { D.theme = e.target.value; document.documentElement.dataset.theme = D.theme; commit(); };
      $('#s-cur').onchange = e => { D.currency = e.target.value; commit('Devise mise à jour'); };
      $('#s-import').onchange = async e => {
        const file = e.target.files[0]; if (!file) return;
        try { const data = await Vault.importRecord(session, pass, await file.text()); if (!confirm('Remplacer toutes les données actuelles par celles du fichier ?')) return; D = migrate(data); commit('✅ Données importées'); }
        catch { toast('Import impossible : fichier invalide ou chiffré avec un autre mot de passe.'); }
      };
    },
  },
};

/* =====================================================================
   Actions
   ===================================================================== */
const ACTIONS = {
  'new-tx': () => txForm(), 'new-transfer': () => txForm(null, 'transfer'), 'new-goal': () => goalForm(), 'new-sub': () => subForm(), 'new-formula': () => formulaForm(),
  'new-cat': type => catForm(null, type),
  'edit-dash': () => { editing = !editing; render(); },
  'w-hide': t => { D.widgets.find(w => w.type === t).on = false; render(); persist(); },
  'w-show': t => { const w = D.widgets.find(w => w.type === t); w.on = true; D.widgets.splice(D.widgets.indexOf(w), 1); D.widgets.push(w); render(); persist(); },
  'w-size': t => { const w = D.widgets.find(w => w.type === t), cur = w.w || WIDGETS[t].w, s = [4, 6, 8, 12]; w.w = s[(s.indexOf(cur) + 1) % s.length]; render(); persist(); },
  'w-reset': () => { D.widgets = DEFAULT_WIDGETS.map(type => ({ type, on: true })); migrate(D); render(); persist(); },
  'pay-sub': id => { const s = D.subscriptions.find(x => x.id === id); if (!s.accountId || !acc(s.accountId)) return subForm(s);
    D.transactions.push({ id: uid(), type: 'expense', date: s.next, label: s.name, category: s.category, amount: s.amount, accountId: s.accountId, subId: s.id }); s.next = FREQ[s.freq][2](s.next); commit(`✓ ${s.name} enregistré`); },
  'toggle-sub': (id, el) => { D.subscriptions.find(x => x.id === id).active = el.checked; commit(); },
  'goal-add': id => { const g = D.goals.find(x => x.id === id); openForm({ title: `Alimenter « ${g.name} »`, icon: g.emoji, fields: [{ name: 'amount', label: 'Montant à ajouter (négatif pour retirer)', type: 'number', big: true, required: true }], values: {}, onSave: v => { g.saved = (g.saved || 0) + v.amount; commit(v.amount >= 0 ? '🐷 Bien joué !' : 'Retrait enregistré'); } }); },
  export: async () => { const blob = new Blob([await Vault.exportRecord(session)], { type: 'application/json' }); download(blob, `compta-sauvegarde-${todayStr()}.json`); },
  csv: () => {
    const rows = [['Date', 'Type', 'Libellé', 'Catégorie', 'Compte', 'Vers compte', 'Montant', 'Note']].concat([...D.transactions].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, { income: 'Revenu', expense: 'Dépense', transfer: 'Virement' }[t.type], t.label, t.category || '', acc(t.accountId)?.name || '', acc(t.toAccountId)?.name || '', (t.type === 'expense' ? -t.amount : t.amount).toString().replace('.', ','), t.note || '']));
    download(new Blob(['﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv' }), `compta-operations-${todayStr()}.csv`);
  },
  'change-pass': async () => { const p = $('#s-pass').value; if (p.length < 10) return toast('10 caractères minimum.'); if (p !== $('#s-pass2').value) return toast('Les mots de passe ne correspondent pas.');
    try { setSync('saving'); session = await Vault.changePassword(session, p, D); pass = p; setSync('ok'); $('#s-pass').value = $('#s-pass2').value = ''; toast('🔐 Mot de passe changé'); } catch (e) { setSync('err'); toast(e.message); } },
  wipe: () => { if (!confirm('Effacer TOUTES vos données (comptes, opérations, abonnements, objectifs) ? Action irréversible.')) return; const keep = { currency: D.currency, theme: D.theme }; D = Object.assign(emptyData(), keep); commit('Données effacées'); },
  demo: () => { if ((D.accounts.length || D.transactions.length) && !confirm("Ajouter des données d'exemple à vos données actuelles ?")) return; loadDemo(); commit("✨ Données d'exemple ajoutées"); },
};
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

/* =====================================================================
   Formulaires (moteur générique)
   ===================================================================== */
function fieldHtml(f, v) {
  const val = v[f.name] ?? f.default ?? '';
  const wrap = h => `<label class="field" ${f.show ? `data-show="${f.show}"` : ''}><span>${f.label}</span>${h}</label>`;
  switch (f.type) {
    case 'seg': return `<div class="seg" data-field="${f.name}">${f.options.map(([k, l]) => `<label class="${k}"><input type="radio" name="${f.name}" value="${k}" ${val === k ? 'checked' : ''}>${l}</label>`).join('')}</div>`;
    case 'select': return wrap(`<select name="${f.name}" ${f.required ? 'required' : ''}>${f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`);
    case 'emoji': return `<div class="field"><span>${f.label}</span><input type="hidden" name="${f.name}" value="${esc(val)}"><div class="emoji-grid">${EMOJIS.map(e => `<button type="button" data-emoji="${e}" class="${e === val ? 'sel' : ''}">${e}</button>`).join('')}</div></div>`;
    case 'color': return `<div class="field"><span>${f.label}</span><input type="hidden" name="${f.name}" value="${val}"><div class="colors">${COLORS.map(c => `<button type="button" data-color="${c}" class="${c === val ? 'sel' : ''}" style="background:${c}"></button>`).join('')}</div></div>`;
    case 'check': return `<label class="check"><input type="checkbox" name="${f.name}" ${val ? 'checked' : ''}> ${f.label}</label>`;
    case 'textarea': return wrap(`<textarea name="${f.name}" rows="${f.rows || 3}" class="${f.code ? 'code' : ''}" ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>`);
    case 'html': return f.html(v);
    case 'row': return `<div class="row">${f.fields.map(x => fieldHtml(x, v)).join('')}</div>`;
    default: return wrap(`<input name="${f.name}" type="${f.type === 'number' ? 'text' : f.type || 'text'}" value="${esc(f.type === 'number' && val !== '' ? String(val).replace('.', ',') : val)}" ${f.type === 'number' ? 'inputmode="decimal" autocomplete="off"' : ''} ${f.required ? 'required' : ''} placeholder="${esc(f.placeholder || '')}" class="${f.big ? 'amount-input' : ''}" ${f.list ? `list="dl-${f.name}"` : ''}>${f.list ? `<datalist id="dl-${f.name}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`);
  }
}
function readForm(form, fields) {
  const out = {}; const flat = fields.flatMap(f => f.type === 'row' ? f.fields : [f]);
  flat.forEach(f => { if (!f.name) return; const els = form.elements[f.name]; if (!els) return;
    if (f.type === 'seg') out[f.name] = form.querySelector(`[name="${f.name}"]:checked`)?.value;
    else if (f.type === 'check') out[f.name] = els.checked;
    else if (f.type === 'number') { const s = String(els.value).replace(/\s|€/g, '').replace(',', '.'); out[f.name] = s === '' ? 0 : parseFloat(s); if (Number.isNaN(out[f.name])) out[f.name] = 0; }
    else out[f.name] = els.value; });
  return out;
}
function openForm({ title, icon, fields, values = {}, onSave, onDelete, onChange, saveLabel = 'Enregistrer' }) {
  const form = $('#modal-form'), dlg = $('#modal');
  form.innerHTML = `<div class="m-head">${icon ? `<span style="font-size:26px">${icon}</span>` : ''}<h2>${title}</h2></div>${fields.map(f => fieldHtml(f, values)).join('')}
    <p class="error" id="m-err"></p><div class="m-foot">${onDelete ? '<button type="button" class="btn danger" id="m-del">🗑 Supprimer</button>' : ''}<span class="spacer"></span><button type="button" class="btn ghost" id="m-cancel">Annuler</button><button type="submit" class="btn primary">${saveLabel}</button></div>`;
  form.querySelectorAll('[data-emoji]').forEach(b => b.onclick = () => { form.querySelectorAll('[data-emoji]').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); b.closest('.field').querySelector('input').value = b.dataset.emoji; });
  form.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { form.querySelectorAll('[data-color]').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); b.closest('.field').querySelector('input').value = b.dataset.color; });
  const refresh = () => { const v = readForm(form, fields); form.querySelectorAll('[data-show]').forEach(el => el.style.display = new Function('v', 'return ' + el.dataset.show)(v) ? '' : 'none'); onChange?.(v, form); };
  form.oninput = form.onchange = refresh;
  $('#m-cancel').onclick = () => dlg.close();
  if (onDelete) $('#m-del').onclick = () => { if (confirm('Supprimer définitivement ?')) { dlg.close(); onDelete(); } };
  form.onsubmit = e => { e.preventDefault();
    const bad = [...form.querySelectorAll('[required]')].find(el => el.offsetParent !== null && !el.value);
    if (bad) { bad.focus(); $('#m-err').textContent = 'Merci de remplir les champs obligatoires.'; return; }
    const v = readForm(form, fields); const err = onSave(v); if (err) { $('#m-err').textContent = err; return; } dlg.close(); };
  dlg.showModal(); refresh();
  setTimeout(() => form.querySelector('.amount-input, input:not([type=hidden]), textarea')?.focus(), 50);
}
const catOpts = type => D.categories.filter(c => c.type === type).map(c => [c.name, `${c.emoji} ${c.name}`]);
const accOpts = () => D.accounts.map(a => [a.id, `${a.emoji} ${a.name}`]);
const needAccount = () => { if (D.accounts.length) return false; toast("🏦 Créez d'abord un compte"); accountForm(); return true; };

function txForm(t, type) {
  if (needAccount()) return;
  const isNew = !t; t = t ? { ...t } : { type: type || 'expense', date: todayStr(), accountId: D.accounts[0].id, toAccountId: D.accounts[1]?.id || D.accounts[0].id, amount: '' };
  if (!t.category) t.category = catOpts(t.type === 'income' ? 'income' : 'expense')[0]?.[0];
  const labels = [...new Set(D.transactions.map(x => x.label))].slice(-200);
  openForm({ title: isNew ? 'Nouvelle opération' : "Modifier l'opération", icon: '🧾', values: t,
    fields: [
      { name: 'type', type: 'seg', options: [['expense', '↘ Dépense'], ['income', '↗ Revenu'], ['transfer', '🔁 Virement']] },
      { name: 'amount', label: 'Montant', type: 'number', big: true, required: true, placeholder: '0,00' },
      { name: 'label', label: 'Libellé', required: true, placeholder: 'Ex. : Courses Carrefour', list: labels },
      { type: 'row', fields: [{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'accountId', label: 'Compte', type: 'select', options: accOpts() }] },
      { name: 'toAccountId', label: 'Vers le compte', type: 'select', options: accOpts(), show: "v.type==='transfer'" },
      { name: 'category', label: 'Catégorie', type: 'select', options: catOpts('expense'), show: "v.type!=='transfer'" },
      { name: 'note', label: 'Note (optionnel)', placeholder: '…' },
    ],
    onChange(v, form) { // met à jour la liste des catégories selon le type, et devine la catégorie à partir du libellé
      const sel = form.elements.category, want = v.type === 'income' ? 'income' : 'expense';
      if (sel.dataset.t !== want) { const cur = sel.value; sel.innerHTML = catOpts(want).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join(''); sel.dataset.t = want; if ([...sel.options].some(o => o.value === cur)) sel.value = cur; }
      if (isNew && document.activeElement === form.elements.label) { const prev = [...D.transactions].reverse().find(x => x.label.toLowerCase() === v.label.toLowerCase() && x.type === v.type); if (prev) { sel.value = prev.category; form.elements.accountId.value = prev.accountId; } }
    },
    onSave(v) {
      if (!(v.amount > 0)) return 'Le montant doit être supérieur à 0.';
      if (v.type === 'transfer' && v.accountId === v.toAccountId) return 'Choisissez deux comptes différents.';
      const rec = { type: v.type, amount: Math.round(v.amount * 100) / 100, label: v.label.trim(), date: v.date, accountId: v.accountId, note: v.note.trim(), category: v.type === 'transfer' ? '' : v.category, toAccountId: v.type === 'transfer' ? v.toAccountId : undefined };
      if (isNew) D.transactions.push({ id: uid(), ...rec }); else Object.assign(D.transactions.find(x => x.id === t.id), rec);
      if (isNew && v.date.slice(0, 7) !== curMonth && view !== 'dashboard') curMonth = v.date.slice(0, 7);
      commit(isNew ? '✅ Opération ajoutée' : '✅ Opération modifiée');
    },
    onDelete: isNew ? null : () => { D.transactions = D.transactions.filter(x => x.id !== t.id); commit('Opération supprimée'); },
  });
  const sel = $('#modal-form').elements.category; sel.dataset.t = 'expense'; $('#modal-form').dispatchEvent(new Event('input')); if (t.category) sel.value = t.category;
}

function accountForm(a) {
  const isNew = !a; a = a || { name: '', kind: 'Courant', initial: 0, emoji: '💳', color: COLORS[D.accounts.length % COLORS.length] };
  openForm({ title: isNew ? 'Nouveau compte' : 'Modifier le compte', icon: a.emoji, values: a,
    fields: [
      { name: 'name', label: 'Nom du compte', required: true, placeholder: 'Ex. : Compte courant BNP' },
      { type: 'row', fields: [{ name: 'kind', label: 'Type', type: 'select', options: ['Courant', 'Épargne', 'Livret', 'Investissement', 'Crypto', 'Espèces', 'Carte de crédit', 'Prêt', 'Autre'].map(k => [k, k]) }, { name: 'initial', label: isNew ? 'Solde actuel' : 'Solde initial', type: 'number' }] },
      { name: 'emoji', label: 'Icône', type: 'emoji' }, { name: 'color', label: 'Couleur', type: 'color' },
      { name: 'excluded', label: 'Exclure du patrimoine total (ex. : compte commun, prêt…)', type: 'check' },
    ],
    onSave(v) { if (isNew) D.accounts.push({ id: uid(), ...v }); else Object.assign(a, v); commit(isNew ? '🏦 Compte créé' : 'Compte mis à jour'); },
    onDelete: isNew ? null : () => { const n = D.transactions.filter(t => t.accountId === a.id || t.toAccountId === a.id).length;
      if (n && !confirm(`Ce compte a ${n} opération(s) qui seront aussi supprimées. Continuer ?`)) return;
      D.transactions = D.transactions.filter(t => t.accountId !== a.id && t.toAccountId !== a.id); D.accounts = D.accounts.filter(x => x.id !== a.id); commit('Compte supprimé'); },
  });
}

function goalForm(g) {
  const isNew = !g; g = g || { name: '', target: '', emoji: '🎯', color: COLORS[(D.goals.length + 2) % COLORS.length], accountId: '', deadline: '' };
  openForm({ title: isNew ? 'Nouvel objectif' : "Modifier l'objectif", icon: g.emoji, values: g,
    fields: [
      { name: 'name', label: 'Nom', required: true, placeholder: 'Ex. : Vacances au Japon' },
      { type: 'row', fields: [{ name: 'target', label: 'Montant cible', type: 'number', required: true }, { name: 'deadline', label: 'Échéance (optionnel)', type: 'date' }] },
      { name: 'accountId', label: 'Suivre la progression avec…', type: 'select', options: [['', '✍️ Saisie manuelle'], ...D.accounts.map(a => [a.id, `${a.emoji} Le solde du compte « ${a.name} »`])] },
      { name: 'emoji', label: 'Icône', type: 'emoji' }, { name: 'color', label: 'Couleur', type: 'color' },
    ],
    onSave(v) { if (!(v.target > 0)) return 'Indiquez un montant cible.'; if (isNew) D.goals.push({ id: uid(), saved: 0, ...v }); else Object.assign(g, v); commit(isNew ? '🚀 Objectif créé' : 'Objectif mis à jour'); },
    onDelete: isNew ? null : () => { D.goals = D.goals.filter(x => x.id !== g.id); commit('Objectif supprimé'); },
  });
}

function subForm(s) {
  if (needAccount()) return;
  const isNew = !s; s = s || { name: '', amount: '', freq: 'monthly', next: todayStr(), category: D.categories.find(c => c.name === 'Abonnements') ? 'Abonnements' : catOpts('expense')[0]?.[0], accountId: D.accounts[0].id, active: true, auto: false, emoji: '📺' };
  openForm({ title: isNew ? 'Nouvel abonnement' : "Modifier l'abonnement", icon: s.emoji, values: s,
    fields: [
      { name: 'name', label: 'Nom', required: true, placeholder: 'Ex. : Netflix' },
      { type: 'row', fields: [{ name: 'amount', label: 'Montant', type: 'number', required: true }, { name: 'freq', label: 'Fréquence', type: 'select', options: Object.entries(FREQ).map(([k, v]) => [k, v[0]]) }] },
      { type: 'row', fields: [{ name: 'next', label: 'Prochain prélèvement', type: 'date', required: true }, { name: 'category', label: 'Catégorie', type: 'select', options: catOpts('expense') }] },
      { name: 'accountId', label: 'Compte débité', type: 'select', options: accOpts() },
      { name: 'auto', label: '⚡ Enregistrer automatiquement les prélèvements à leur date', type: 'check' },
      { name: 'emoji', label: 'Icône', type: 'emoji' },
    ],
    onSave(v) { if (!(v.amount > 0)) return 'Indiquez un montant.'; if (isNew) D.subscriptions.push({ id: uid(), active: true, ...v }); else Object.assign(s, v); if (v.auto) processAutoSubs(); commit(isNew ? '🔁 Abonnement ajouté' : 'Abonnement mis à jour'); },
    onDelete: isNew ? null : () => { D.subscriptions = D.subscriptions.filter(x => x.id !== s.id); commit('Abonnement supprimé'); },
  });
}

function catForm(c, type) {
  const isNew = !c; c = c || { name: '', type: type || 'expense', emoji: type === 'income' ? '💰' : '🏷️', color: COLORS[D.categories.length % COLORS.length], budget: 0 };
  const old = c.name;
  openForm({ title: isNew ? 'Nouvelle catégorie' : `Catégorie « ${c.name} »`, icon: c.emoji, values: c,
    fields: [
      { name: 'name', label: 'Nom', required: true },
      { name: 'budget', label: 'Budget mensuel (0 = aucun)', type: 'number', show: `${c.type === 'expense'}` },
      { name: 'emoji', label: 'Icône', type: 'emoji' }, { name: 'color', label: 'Couleur', type: 'color' },
    ],
    onSave(v) {
      v.name = v.name.trim();
      if (D.categories.some(x => x !== c && x.name.toLowerCase() === v.name.toLowerCase() && x.type === c.type)) return 'Cette catégorie existe déjà.';
      if (isNew) D.categories.push({ id: uid(), type: c.type, ...v });
      else { Object.assign(c, v); if (old !== v.name) { D.transactions.forEach(t => { if (t.category === old) t.category = v.name; }); D.subscriptions.forEach(s => { if (s.category === old) s.category = v.name; }); D.formulas.forEach(f => f.expr = f.expr.split(`: ${old}]`).join(`: ${v.name}]`)); } }
      commit(isNew ? '🏷️ Catégorie créée' : 'Catégorie mise à jour');
    },
    onDelete: isNew ? null : () => { const n = D.transactions.filter(t => t.category === c.name).length; const others = D.categories.filter(x => x.type === c.type && x !== c);
      if (!others.length) return toast('Il faut garder au moins une catégorie.');
      const to = others.find(x => /autre/i.test(x.name)) || others[0];
      if (n && !confirm(`${n} opération(s) seront déplacées vers « ${to.name} ». Continuer ?`)) return;
      D.transactions.forEach(t => { if (t.category === c.name) t.category = to.name; }); D.subscriptions.forEach(s => { if (s.category === c.name) s.category = to.name; });
      D.categories = D.categories.filter(x => x !== c); commit('Catégorie supprimée'); },
  });
}

function formulaForm(f) {
  const isNew = !f; f = f || { name: '', expr: '', format: 'money', emoji: '🧮', suffix: '', color: '#22d3ee' };
  const { groups } = variables();
  const varsHtml = () => `<div class="field"><span>Cliquez pour insérer une variable</span><div class="vars">${Object.entries(groups).map(([g, names]) => `<h4>${g}</h4><div class="chips">${names.filter(n => n !== `Calcul: ${f.name}`).map(n => `<button type="button" class="chip" data-var="${esc(n)}">${esc(n)}</button>`).join('')}</div>`).join('')}</div></div>`;
  openForm({ title: isNew ? 'Nouveau calcul' : 'Modifier le calcul', icon: f.emoji, values: f,
    fields: [
      { name: 'name', label: 'Nom du calcul', required: true, placeholder: 'Ex. : Épargne de précaution' },
      { name: 'expr', label: 'Formule', type: 'textarea', code: true, rows: 3, required: true, placeholder: '[Compte: Livret A] / [Dépenses moyennes (3 mois)]' },
      { type: 'html', html: () => `<div class="preview"><span class="muted small">Résultat (${monthLabel(curMonth)})</span><b id="f-prev">—</b></div>` },
      { type: 'html', html: varsHtml },
      { type: 'row', fields: [{ name: 'format', label: 'Affichage', type: 'select', options: [['money', 'Montant (€)'], ['percent', 'Pourcentage'], ['number', 'Nombre']] }, { name: 'suffix', label: 'Suffixe (optionnel)', placeholder: ' mois' }] },
      { name: 'emoji', label: 'Icône', type: 'emoji' }, { name: 'color', label: 'Couleur', type: 'color' },
    ],
    onChange(v) { const r = safeFormula({ ...v, name: '__preview__' }); const el = $('#f-prev'); el.textContent = r.ok ? r.text : '⚠ ' + (v.expr ? r.err : '—'); el.className = r.ok ? (r.v < 0 ? 'neg' : 'pos') : 'warn'; el.style.fontSize = r.ok ? '' : '13px'; },
    onSave(v) { const r = safeFormula(v); if (!r.ok) return 'Formule invalide : ' + r.err; if (isNew) D.formulas.push({ id: uid(), ...v }); else Object.assign(f, v); commit(isNew ? '🧮 Calcul créé — visible sur le tableau de bord' : 'Calcul mis à jour'); },
    onDelete: isNew ? null : () => { D.formulas = D.formulas.filter(x => x.id !== f.id); commit('Calcul supprimé'); },
  });
  const ta = $('#modal-form').elements.expr;
  $$('[data-var]', $('#modal-form')).forEach(b => b.onclick = () => { const s = ta.selectionStart ?? ta.value.length, ins = `[${b.dataset.var}]`; ta.value = ta.value.slice(0, s) + ins + ta.value.slice(ta.selectionEnd ?? s); ta.focus(); ta.setSelectionRange(s + ins.length, s + ins.length); ta.dispatchEvent(new Event('input', { bubbles: true })); });
}

/* =====================================================================
   Données d'exemple
   ===================================================================== */
function loadDemo() {
  const c = { id: uid(), name: 'Compte courant', kind: 'Courant', initial: 1200, emoji: '💳', color: '#7c5cff' };
  const e = { id: uid(), name: 'Livret A', kind: 'Livret', initial: 5000, emoji: '🐷', color: '#34d399' };
  const p = { id: uid(), name: 'PEA', kind: 'Investissement', initial: 3000, emoji: '📈', color: '#fbbf24' };
  D.accounts.push(c, e, p);
  const r = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;
  const T = (date, type, label, category, amount, accountId, extra = {}) => D.transactions.push({ id: uid(), date, type, label, category, amount, accountId, ...extra });
  const today = todayStr();
  for (let i = 11; i >= 0; i--) {
    const ym = shiftMonth(today.slice(0, 7), -i), day = n => `${ym}-${pad(n)}`;
    const ok = n => day(n) <= today;
    if (ok(1)) T(day(1), 'income', 'Salaire', 'Salaire', 2650, c.id);
    if (Math.random() > .55 && ok(14)) T(day(14), 'income', 'Mission freelance', 'Freelance', r(250, 900), c.id);
    if (ok(5)) T(day(5), 'expense', 'Loyer', 'Logement', 850, c.id);
    [3, 9, 16, 23].forEach(d => ok(d) && T(day(d), 'expense', ['Carrefour', 'Lidl', 'Monoprix', 'Marché'][d % 4], 'Courses', r(35, 120), c.id));
    if (ok(10)) T(day(10), 'expense', 'Essence', 'Transport', r(45, 95), c.id);
    if (ok(12)) T(day(12), 'expense', 'Navigo', 'Transport', 86.4, c.id);
    if (ok(18)) T(day(18), 'expense', 'Restaurant', 'Restaurants', r(25, 120), c.id);
    if (ok(21)) T(day(21), 'expense', 'Cinéma & sorties', 'Loisirs', r(20, 150), c.id);
    if (Math.random() > .5 && ok(26)) T(day(26), 'expense', 'Vêtements', 'Shopping', r(30, 160), c.id);
    if (ok(25)) T(day(25), 'transfer', 'Épargne mensuelle', '', 250, c.id, { toAccountId: e.id });
    if (ok(27)) T(day(27), 'transfer', 'Versement PEA', '', 150, c.id, { toAccountId: p.id });
  }
  const nx = d => { let s = `${today.slice(0, 8)}${pad(d)}`; if (s <= today) s = addMonths(s, 1); return s; };
  D.subscriptions.push(
    { id: uid(), name: 'Netflix', amount: 13.49, freq: 'monthly', next: nx(8), category: 'Abonnements', accountId: c.id, active: true, auto: false, emoji: '🎬' },
    { id: uid(), name: 'Spotify', amount: 11.12, freq: 'monthly', next: nx(15), category: 'Abonnements', accountId: c.id, active: true, auto: false, emoji: '🎵' },
    { id: uid(), name: 'Forfait mobile', amount: 19.99, freq: 'monthly', next: nx(3), category: 'Abonnements', accountId: c.id, active: true, auto: false, emoji: '📱' },
    { id: uid(), name: 'Salle de sport', amount: 29.9, freq: 'monthly', next: nx(1), category: 'Santé', accountId: c.id, active: false, auto: false, emoji: '🏋️' },
    { id: uid(), name: 'Assurance habitation', amount: 168, freq: 'yearly', next: addMonths(today, 4), category: 'Logement', accountId: c.id, active: true, auto: false, emoji: '🏠' },
  );
  const B = { Courses: 350, Restaurants: 120, Loisirs: 150, Transport: 200, Shopping: 100 };
  D.categories.forEach(x => { if (B[x.name] && !x.budget) x.budget = B[x.name]; });
  D.goals.push(
    { id: uid(), name: 'Fonds de sécurité', target: 10000, accountId: e.id, emoji: '🛡️', color: '#34d399', deadline: addMonths(today, 18), saved: 0 },
    { id: uid(), name: 'Voyage au Japon', target: 3500, accountId: '', saved: 1200, emoji: '✈️', color: '#f472b6', deadline: addMonths(today, 8) },
  );
}
