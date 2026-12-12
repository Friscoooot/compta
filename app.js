// ================== État ==================
let session = null, pass = null, D = null, charts = {};
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const today = () => new Date().toISOString().slice(0, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const emptyData = () => ({
  currency: 'EUR',
  categories: {
    expense: ['Logement', 'Courses', 'Transport', 'Restaurants', 'Loisirs', 'Santé', 'Abonnements', 'Shopping', 'Impôts', 'Autre'],
    income: ['Salaire', 'Freelance', 'Remboursement', 'Investissements', 'Autre'],
  },
  accounts: [], transactions: [], subscriptions: [],
});

const fmt = n => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: D.currency }).format(n || 0);
const FREQ = { weekly: ['Hebdomadaire', 52 / 12, d => addDays(d, 7)], monthly: ['Mensuel', 1, d => addMonths(d, 1)], quarterly: ['Trimestriel', 1 / 3, d => addMonths(d, 3)], yearly: ['Annuel', 1 / 12, d => addMonths(d, 12)] };
function addDays(s, n) { const d = new Date(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
function addMonths(s, n) { const d = new Date(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d.toISOString().slice(0, 10); }

async function persist() {
  setSync('saving');
  try { await Vault.save(session, D); setSync('ok'); }
  catch (e) { setSync('err'); toast(e.message); }
}
function setSync(st) {
  const el = $('#sync'); if (!el) return;
  el.className = 'sync ' + st;
  el.textContent = { saving: 'Synchronisation…', ok: 'Synchronisé', err: 'Hors ligne / erreur' }[st];
}
// Récupère les modifications faites depuis un autre appareil quand on revient sur l'onglet.
async function pull() {
  if (!session || $('#modal').open) return;
  try { const d = await Vault.pullIfNewer(session); if (d) { D = d; render(); toast('Données mises à jour depuis un autre appareil.'); } setSync('ok'); }
  catch { setSync('err'); }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pull());
setInterval(pull, 60000);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2200); }

// ================== Authentification ==================
let signup = false;
$('#auth-toggle').onclick = () => {
  signup = !signup;
  $('#auth-pass2-wrap').classList.toggle('hidden', !signup);
  $('#auth-pass2').required = signup;
  $('#auth-submit').textContent = signup ? 'Créer mon compte' : 'Se connecter';
  $('#auth-toggle').textContent = signup ? "J'ai déjà un compte" : 'Créer un compte';
  $('#auth-sub').textContent = signup ? 'Choisissez un identifiant et un mot de passe.' : 'Connectez-vous à votre espace.';
  $('#auth-error').textContent = '';
};
$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const u = $('#auth-user').value.trim(), p = $('#auth-pass').value;
  const err = $('#auth-error'); err.textContent = '';
  $('#auth-submit').disabled = true;
  try {
    if (signup) {
      if (p !== $('#auth-pass2').value) throw new Error('Les mots de passe ne correspondent pas.');
      D = emptyData();
      session = await Vault.create(u, p, D);
    } else {
      const r = await Vault.open(u, p, emptyData); session = r.session; D = r.data;
    }
    pass = p;
    localStorage.setItem('compta:last', u);
    enterApp();
  } catch (ex) { err.textContent = ex.message; }
  finally { $('#auth-submit').disabled = false; }
};
$('#logout').onclick = async () => { session = pass = D = null; try { await Vault.signOut(); } catch {} location.reload(); };
if (localStorage.getItem('compta:last')) $('#auth-user').value = localStorage.getItem('compta:last');

// Verrouillage automatique après 15 min d'inactivité
let idle; const resetIdle = () => { clearTimeout(idle); idle = setTimeout(() => session && $('#logout').click(), 15 * 60 * 1000); };
['click', 'keydown', 'mousemove', 'touchstart'].forEach(ev => addEventListener(ev, resetIdle, { passive: true }));

function enterApp() {
  $('#auth').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#who').textContent = session.user; setSync('ok'); resetIdle(); render();
}

// ================== Navigation ==================
$$('#tabs button').forEach(b => b.onclick = () => {
  $$('#tabs button').forEach(x => x.classList.toggle('active', x === b));
  $$('[data-view]').forEach(v => v.classList.toggle('hidden', v.dataset.view !== b.dataset.tab));
  render();
});

// ================== Calculs ==================
const balanceOf = a => a.initial + D.transactions.filter(t => t.accountId === a.id).reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);
const totalBalance = () => D.accounts.reduce((s, a) => s + balanceOf(a), 0);
const monthKey = d => d.slice(0, 7);
const subMonthly = s => s.amount * FREQ[s.freq][1];

function monthsBack(n) {
  const out = [], d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0')); }
  return out;
}

// ================== Rendu ==================
function render() {
  if (!D) return;
  renderDashboard(); renderAccounts(); renderTransactions(); renderSubs(); renderSettings();
}

function renderDashboard() {
  const m = today().slice(0, 7);
  const mt = D.transactions.filter(t => monthKey(t.date) === m);
  $('#k-total').textContent = fmt(totalBalance());
  $('#k-in').textContent = fmt(mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  $('#k-out').textContent = fmt(mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0));
  $('#k-subs').textContent = fmt(D.subscriptions.filter(s => s.active).reduce((s, x) => s + subMonthly(x), 0));

  $('#dash-accounts').innerHTML = D.accounts.length ? D.accounts.map(a => `<li><span>${esc(a.name)} <em class="muted">${esc(a.kind)}</em></span><b class="${balanceOf(a) < 0 ? 'neg' : ''}">${fmt(balanceOf(a))}</b></li>`).join('') : '<li class="muted">Aucun compte — créez-en un dans l\'onglet Comptes.</li>';
  const subs = D.subscriptions.filter(s => s.active).sort((a, b) => a.next.localeCompare(b.next)).slice(0, 6);
  $('#dash-subs').innerHTML = subs.length ? subs.map(s => `<li><span>${esc(s.name)} <em class="muted">${new Date(s.next).toLocaleDateString('fr-FR')}</em></span><b>${fmt(s.amount)}</b></li>`).join('') : '<li class="muted">Aucun abonnement actif.</li>';

  const css = getComputedStyle(document.body);
  const col = { pos: css.getPropertyValue('--pos').trim(), neg: css.getPropertyValue('--neg').trim(), acc: css.getPropertyValue('--accent').trim(), grid: css.getPropertyValue('--line').trim(), txt: css.getPropertyValue('--muted').trim() };
  Chart.defaults.color = col.txt; Chart.defaults.borderColor = col.grid; Chart.defaults.font.family = 'inherit';

  // Flux mensuels
  const months = monthsBack(+$('#chart-range').value);
  const inc = months.map(k => D.transactions.filter(t => t.type === 'income' && monthKey(t.date) === k).reduce((s, t) => s + t.amount, 0));
  const exp = months.map(k => D.transactions.filter(t => t.type === 'expense' && monthKey(t.date) === k).reduce((s, t) => s + t.amount, 0));
  const net = inc.map((v, i) => v - exp[i]);
  const labels = months.map(k => new Date(k + '-01').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }));
  draw('flow', $('#chart-flow'), {
    data: { labels, datasets: [
      { type: 'bar', label: 'Revenus', data: inc, backgroundColor: col.pos, borderRadius: 4 },
      { type: 'bar', label: 'Dépenses', data: exp.map(v => -v), backgroundColor: col.neg, borderRadius: 4 },
      { type: 'line', label: 'Résultat net', data: net, borderColor: col.acc, backgroundColor: col.acc, tension: .3, pointRadius: 3 },
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: false, ticks: { callback: v => fmt(v) } } }, plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label} : ${fmt(Math.abs(c.raw))}` } } } },
  });

  // Évolution du solde (fin de mois)
  const end = months.map(k => { const lim = k + '-31'; return D.accounts.reduce((s, a) => s + a.initial, 0) + D.transactions.filter(t => t.date <= lim).reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0); });
  draw('balance', $('#chart-balance'), {
    type: 'line',
    data: { labels, datasets: [{ label: 'Solde', data: end, borderColor: col.acc, backgroundColor: col.acc + '33', fill: true, tension: .3, pointRadius: 2 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) } } }, scales: { x: { grid: { display: false } }, y: { ticks: { callback: v => fmt(v) } } } },
  });

  // Catégories
  const cats = {}; mt.filter(t => t.type === 'expense').forEach(t => cats[t.category] = (cats[t.category] || 0) + t.amount);
  const palette = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#06b6d4', '#a855f7', '#84cc16', '#ec4899', '#64748b', '#f97316'];
  const keys = Object.keys(cats).sort((a, b) => cats[b] - cats[a]);
  draw('cat', $('#chart-cat'), {
    type: 'doughnut',
    data: { labels: keys.length ? keys : ['Aucune dépense'], datasets: [{ data: keys.length ? keys.map(k => cats[k]) : [1], backgroundColor: keys.length ? palette : [col.grid], borderWidth: 0 }] },
    options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right' }, tooltip: { enabled: !!keys.length, callbacks: { label: c => `${c.label} : ${fmt(c.raw)}` } } } },
  });
}
function draw(id, el, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart(el, cfg); }
$('#chart-range').onchange = renderDashboard;

const actions = (kind, id) => `<td class="r nowrap"><button class="icon" title="Modifier" onclick="edit('${kind}','${id}')">✎</button><button class="icon" title="Supprimer" onclick="del('${kind}','${id}')">🗑</button></td>`;

function renderAccounts() {
  $('#t-accounts').innerHTML = D.accounts.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.kind)}</td><td class="r">${fmt(a.initial)}</td><td class="r"><b class="${balanceOf(a) < 0 ? 'neg' : ''}">${fmt(balanceOf(a))}</b></td>${actions('account', a.id)}</tr>`).join('')
    || '<tr><td colspan="5" class="muted center">Aucun compte.</td></tr>';
}

function renderTransactions() {
  const fa = $('#f-account'), cur = fa.value;
  fa.innerHTML = '<option value="">Tous les comptes</option>' + D.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join(''); fa.value = cur;
  const q = $('#f-search').value.toLowerCase(), ty = $('#f-type').value, mo = $('#f-month').value;
  const list = D.transactions.filter(t => (!fa.value || t.accountId === fa.value) && (!ty || t.type === ty) && (!mo || monthKey(t.date) === mo) && (!q || (t.label + ' ' + t.category).toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const accName = id => esc(D.accounts.find(a => a.id === id)?.name || '—');
  $('#t-transactions').innerHTML = list.map(t => `<tr><td class="nowrap">${new Date(t.date).toLocaleDateString('fr-FR')}</td><td>${esc(t.label)}</td><td><span class="tag">${esc(t.category)}</span></td><td>${accName(t.accountId)}</td><td class="r nowrap ${t.type === 'income' ? 'pos' : 'neg'}">${t.type === 'income' ? '+' : '−'}${fmt(t.amount)}</td>${actions('transaction', t.id)}</tr>`).join('');
  $('#tx-empty').classList.toggle('hidden', list.length > 0);
}
['#f-search', '#f-account', '#f-type', '#f-month'].forEach(s => $(s).addEventListener('input', renderTransactions));

function renderSubs() {
  $('#t-subs').innerHTML = D.subscriptions.sort((a, b) => a.next.localeCompare(b.next)).map(s => `<tr class="${s.active ? '' : 'off'}">
    <td><label class="switch"><input type="checkbox" ${s.active ? 'checked' : ''} onchange="toggleSub('${s.id}', this.checked)"><span></span></label></td>
    <td>${esc(s.name)}</td><td><span class="tag">${esc(s.category)}</span></td><td>${FREQ[s.freq][0]}</td><td class="nowrap">${new Date(s.next).toLocaleDateString('fr-FR')}</td>
    <td class="r">${fmt(s.amount)}</td><td class="r muted">${fmt(subMonthly(s))}</td>
    <td class="r nowrap"><button class="btn sm" onclick="paySub('${s.id}')" ${s.active ? '' : 'disabled'}>Enregistrer</button><button class="icon" onclick="edit('subscription','${s.id}')">✎</button><button class="icon" onclick="del('subscription','${s.id}')">🗑</button></td></tr>`).join('')
    || '<tr><td colspan="8" class="muted center">Aucun abonnement.</td></tr>';
}
window.toggleSub = async (id, on) => { D.subscriptions.find(s => s.id === id).active = on; await persist(); render(); };
window.paySub = async id => {
  const s = D.subscriptions.find(x => x.id === id);
  if (!s.accountId) return toast('Associez un compte à cet abonnement.');
  D.transactions.push({ id: uid(), type: 'expense', date: s.next, label: s.name, category: s.category, amount: s.amount, accountId: s.accountId });
  s.next = FREQ[s.freq][2](s.next); await persist(); render(); toast('Prélèvement enregistré.');
};

function renderSettings() {
  $('#s-cat-exp').value = D.categories.expense.join(', ');
  $('#s-cat-inc').value = D.categories.income.join(', ');
  $('#s-currency').value = D.currency;
}
const splitCats = v => [...new Set(v.split(',').map(x => x.trim()).filter(Boolean))];
$('#s-save').onclick = async () => { D.categories.expense = splitCats($('#s-cat-exp').value); D.categories.income = splitCats($('#s-cat-inc').value); D.currency = $('#s-currency').value; await persist(); render(); toast('Réglages enregistrés.'); };

// ================== Formulaires (création / modification) ==================
const opt = (arr, sel) => arr.map(v => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
const accOpts = sel => D.accounts.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
const FORMS = {
  account: { title: 'Compte', coll: 'accounts', blank: () => ({ name: '', kind: 'Courant', initial: 0 }),
    html: a => `<label>Nom<input name="name" required value="${esc(a.name)}"></label>
      <label>Type<select name="kind">${opt(['Courant', 'Épargne', 'Livret', 'Investissement', 'Espèces', 'Carte de crédit', 'Autre'], a.kind)}</select></label>
      <label>Solde initial<input name="initial" type="number" step="0.01" required value="${a.initial}"></label>`,
    read: f => ({ name: f.name.value.trim(), kind: f.kind.value, initial: +f.initial.value }) },
  transaction: { title: 'Opération', coll: 'transactions', blank: () => ({ type: 'expense', date: today(), label: '', category: D.categories.expense[0], amount: '', accountId: D.accounts[0]?.id }),
    html: t => `<div class="seg"><label><input type="radio" name="type" value="expense" ${t.type === 'expense' ? 'checked' : ''}> Dépense</label><label><input type="radio" name="type" value="income" ${t.type === 'income' ? 'checked' : ''}> Revenu</label></div>
      <label>Libellé<input name="label" required value="${esc(t.label)}"></label>
      <div class="row"><label>Montant<input name="amount" type="number" step="0.01" min="0" required value="${t.amount}"></label><label>Date<input name="date" type="date" required value="${t.date}"></label></div>
      <label>Catégorie<select name="category" data-cat="${esc(t.category)}"></select></label>
      <label>Compte<select name="accountId" required>${accOpts(t.accountId)}</select></label>`,
    after: f => { const upd = () => { const ty = f.type.value; f.category.innerHTML = opt(D.categories[ty], f.category.dataset.cat); }; upd(); f.querySelectorAll('[name=type]').forEach(r => r.onchange = upd); },
    read: f => ({ type: f.type.value, label: f.label.value.trim(), amount: Math.abs(+f.amount.value), date: f.date.value, category: f.category.value, accountId: f.accountId.value }) },
  subscription: { title: 'Abonnement', coll: 'subscriptions', blank: () => ({ name: '', amount: '', freq: 'monthly', next: today(), category: 'Abonnements', accountId: D.accounts[0]?.id, active: true }),
    html: s => `<label>Nom<input name="name" required value="${esc(s.name)}"></label>
      <div class="row"><label>Montant<input name="amount" type="number" step="0.01" min="0" required value="${s.amount}"></label>
      <label>Fréquence<select name="freq">${Object.entries(FREQ).map(([k, v]) => `<option value="${k}" ${k === s.freq ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label></div>
      <div class="row"><label>Prochain prélèvement<input name="next" type="date" required value="${s.next}"></label>
      <label>Catégorie<select name="category">${opt(D.categories.expense, s.category)}</select></label></div>
      <label>Compte débité<select name="accountId">${accOpts(s.accountId)}</select></label>`,
    read: f => ({ name: f.name.value.trim(), amount: Math.abs(+f.amount.value), freq: f.freq.value, next: f.next.value, category: f.category.value, accountId: f.accountId.value }) },
};

function openForm(kind, item) {
  const F = FORMS[kind];
  if (kind !== 'account' && !D.accounts.length) return toast("Créez d'abord un compte.");
  const isNew = !item; item = item || F.blank();
  $('#modal-title').textContent = (isNew ? 'Nouveau : ' : 'Modifier : ') + F.title.toLowerCase();
  $('#modal-body').innerHTML = F.html(item);
  const form = $('#modal-form'); F.after?.(form);
  const dlg = $('#modal'); dlg.returnValue = ''; dlg.showModal();
  dlg.onclose = async () => {
    if (dlg.returnValue !== 'ok') return;
    const vals = F.read(form);
    if (isNew) D[F.coll].push({ id: uid(), ...(kind === 'subscription' ? { active: true } : {}), ...vals });
    else Object.assign(item, vals);
    await persist(); render(); toast('Enregistré.');
  };
}
$$('[data-new]').forEach(b => b.onclick = () => openForm(b.dataset.new));
window.edit = (kind, id) => openForm(kind, D[FORMS[kind].coll].find(x => x.id === id));
window.del = async (kind, id) => {
  if (kind === 'account' && D.transactions.some(t => t.accountId === id) && !confirm('Ce compte a des opérations ; elles seront aussi supprimées. Continuer ?')) return;
  if (kind !== 'account' && !confirm('Supprimer cet élément ?')) return;
  D[FORMS[kind].coll] = D[FORMS[kind].coll].filter(x => x.id !== id);
  if (kind === 'account') D.transactions = D.transactions.filter(t => t.accountId !== id);
  await persist(); render(); toast('Supprimé.');
};

// ================== Sauvegarde / mot de passe ==================
$('#s-export').onclick = async () => {
  const blob = new Blob([await Vault.exportRecord(session)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `compta-${session.user}-${today()}.json`; a.click();
};
$('#s-import').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try { const data = await Vault.importRecord(session, pass, await file.text()); if (!confirm('Remplacer toutes les données actuelles par celles du fichier ?')) return; D = data; await persist(); render(); toast('Données importées.'); }
  catch { toast('Import impossible : fichier invalide ou chiffré avec un autre mot de passe.'); }
  e.target.value = '';
};
$('#s-changepass').onclick = async () => {
  const p = $('#s-newpass').value; if (p.length < 6) return toast('6 caractères minimum.');
  try { session = await Vault.changePassword(session, p, D); pass = p; $('#s-newpass').value = ''; toast('Mot de passe changé.'); }
  catch (e) { toast(e.message); }
};
$('#s-wipe').onclick = async () => { if (!confirm('Effacer toutes les données de ce compte ? Action irréversible.')) return; const c = D.currency; D = emptyData(); D.currency = c; await persist(); render(); toast('Données effacées.'); };
$('#s-demo').onclick = async () => {
  if ((D.accounts.length || D.transactions.length) && !confirm('Ajouter des données d\'exemple à vos données actuelles ?')) return;
  const c = { id: uid(), name: 'Compte courant', kind: 'Courant', initial: 1200 }, e = { id: uid(), name: 'Livret A', kind: 'Livret', initial: 5000 };
  D.accounts.push(c, e);
  const r = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;
  for (let i = 11; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); const ym = d.toISOString().slice(0, 7);
    const day = n => `${ym}-${String(n).padStart(2, '0')}`;
    D.transactions.push({ id: uid(), type: 'income', date: day(1), label: 'Salaire', category: 'Salaire', amount: 2600, accountId: c.id });
    if (Math.random() > .6) D.transactions.push({ id: uid(), type: 'income', date: day(14), label: 'Mission freelance', category: 'Freelance', amount: r(200, 900), accountId: c.id });
    D.transactions.push({ id: uid(), type: 'expense', date: day(5), label: 'Loyer', category: 'Logement', amount: 850, accountId: c.id });
    for (let k = 0; k < 4; k++) D.transactions.push({ id: uid(), type: 'expense', date: day(3 + k * 6), label: 'Supermarché', category: 'Courses', amount: r(40, 120), accountId: c.id });
    D.transactions.push({ id: uid(), type: 'expense', date: day(10), label: 'Essence', category: 'Transport', amount: r(50, 110), accountId: c.id });
    D.transactions.push({ id: uid(), type: 'expense', date: day(18), label: 'Restaurant', category: 'Restaurants', amount: r(25, 140), accountId: c.id });
    D.transactions.push({ id: uid(), type: 'expense', date: day(22), label: 'Sortie / loisirs', category: 'Loisirs', amount: r(20, 200), accountId: c.id });
    D.transactions.push({ id: uid(), type: 'expense', date: day(25), label: 'Virement épargne', category: 'Autre', amount: 200, accountId: c.id });
    D.transactions.push({ id: uid(), type: 'income', date: day(25), label: 'Virement épargne', category: 'Autre', amount: 200, accountId: e.id });
  }
  const nx = n => { const d = new Date(); d.setDate(n); if (d < new Date()) d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 10); };
  D.subscriptions.push(
    { id: uid(), name: 'Netflix', amount: 13.49, freq: 'monthly', next: nx(8), category: 'Abonnements', accountId: c.id, active: true },
    { id: uid(), name: 'Spotify', amount: 11.12, freq: 'monthly', next: nx(15), category: 'Abonnements', accountId: c.id, active: true },
    { id: uid(), name: 'Forfait mobile', amount: 19.99, freq: 'monthly', next: nx(3), category: 'Abonnements', accountId: c.id, active: true },
    { id: uid(), name: 'Salle de sport', amount: 29.9, freq: 'monthly', next: nx(1), category: 'Santé', accountId: c.id, active: false },
    { id: uid(), name: 'Assurance habitation', amount: 168, freq: 'yearly', next: addMonths(today(), 4), category: 'Logement', accountId: c.id, active: true },
  );
  await persist(); render(); toast("Données d'exemple ajoutées.");
};
