// =====================================================================
// Placements (Bitcoin), prévisions, alertes, alertes Telegram, import
// Chargé après app.js : s'enregistre dans NAV, WIDGETS, VIEWS et ACTIONS.
// =====================================================================

/* ---------- Données ajoutées au modèle ----------
   D.investments : [{ id, side: 'buy'|'sell', date, eur, btc, accountId, note }]
     accountId vide = achat/vente non lié à un compte (sinon le compte est débité / crédité)
   D.plans       : [{ id, type: 'income'|'expense', label, min, max, date, note }]
   D.btcManual   : { eur, at } (cours saisi à la main, si l'API ne répond pas)
   D.lowCash     : seuil d'alerte de trésorerie (0 = désactivé)
   D.telegram    : false pour ne pas envoyer les alertes de cet espace
   personal.D.alertKey : clé (base64, 32 octets) qui chiffre le résumé lu par le workflow d'alertes
*/
const SATS = 1e8;
const r2 = x => Math.round(x * 100) / 100;
const fmtBtc = q => (q || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 8 }) + ' BTC';
const eur = (n, dec = 2) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: dec, maximumFractionDigits: dec }).format(Object.is(r2(n || 0), -0) ? 0 : (n || 0));
function parseQty(s) { // « 0,0025 » → 0.0025 ; 8 décimales max
  const t = String(s ?? '').replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,8})?$/.test(t)) return NaN;
  return Math.round(parseFloat(t) * SATS) / SATS;
}

/* ---------- Mouvements des comptes liés aux placements (utilisé par balanceOf) ---------- */
function invFlow(accountId, until = '9999-12-31') {
  return sum((D?.investments || []).filter(i => i.accountId === accountId && i.date <= until), i => i.side === 'buy' ? -i.eur : i.eur);
}

/* ---------- Cours du Bitcoin (CoinGecko, appelé directement par le navigateur) ---------- */
const BTC = { state: (() => { try { return JSON.parse(localStorage.getItem('compta:btc')) || null; } catch { return null; } })(), loading: false, err: '' };
async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { cache: 'no-store' }).catch(() => null);
    if (r && r.ok) return r.json();
    await new Promise(res => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error('indisponible');
}
async function refreshBtc(force) {
  const s = BTC.state;
  if (BTC.loading || (!force && s && Date.now() - s.at < 5 * 60e3)) return;
  BTC.loading = true;
  try {
    const needHist = !s || !s.hist?.length || Date.now() - (s.histAt || 0) > 6 * 3600e3;
    const [p, h] = await Promise.all([
      getJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur&include_24hr_change=true'),
      needHist ? getJson('https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=eur&days=365&interval=daily').catch(() => null) : null,
    ]);
    const price = +p?.bitcoin?.eur, ch24 = +p?.bitcoin?.eur_24h_change;
    if (!(price > 100 && price < 1e8)) throw new Error('cours invalide');
    const n = { eur: price, ch24: Number.isFinite(ch24) ? ch24 : null, at: Date.now(), hist: s?.hist || [], histAt: s?.histAt || 0 };
    if (h && Array.isArray(h.prices) && h.prices.length > 30) {
      const byDay = new Map(); h.prices.forEach(([t, v]) => { if (v > 0) byDay.set(new Date(t).toISOString().slice(0, 10), r2(v)); });
      n.hist = [...byDay.entries()]; n.histAt = Date.now();
    }
    BTC.state = n; BTC.err = ''; localStorage.setItem('compta:btc', JSON.stringify(n));
  } catch { BTC.err = 'Cours en direct indisponible pour le moment (CoinGecko). Réessai automatique dans 5 minutes.'; }
  finally { BTC.loading = false; }
  if (D && !$('#modal').open && !editing && (view === 'placements' || view === 'dashboard')) render();
}
setInterval(() => { if (D && (view === 'placements' || view === 'dashboard') && document.visibilityState === 'visible') refreshBtc(); }, 60e3);
// Cours retenu : le plus récent entre le cours automatique et le cours saisi à la main
function btcPrice() {
  const a = BTC.state, m = D?.btcManual;
  if (m && (!a || m.at > a.at)) return { eur: m.eur, ch24: null, at: m.at, src: 'saisi à la main' };
  return a ? { eur: a.eur, ch24: a.ch24, at: a.at, src: 'CoinGecko' } : null;
}

/* ---------- Portefeuille (méthode du prix moyen pondéré) ---------- */
const invSorted = list => [...list].sort((a, b) => a.date.localeCompare(b.date) || (a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1));
function ledgerOk(list) { // une vente ne peut jamais dépasser ce que l'on détient à sa date
  let q = 0; for (const i of invSorted(list)) { q = Math.round((q + (i.side === 'buy' ? i.btc : -i.btc)) * SATS) / SATS; if (q < 0) return i; } return null;
}
function portfolio() {
  let qty = 0, cost = 0, realized = 0, invested = 0;
  for (const i of invSorted(D.investments || [])) {
    if (i.side === 'buy') { qty += i.btc; cost += i.eur; invested += i.eur; }
    else { const avg = qty > 0 ? cost / qty : 0, part = avg * i.btc; realized += i.eur - part; cost -= part; qty -= i.btc; }
    qty = Math.round(qty * SATS) / SATS; if (qty <= 0) { qty = 0; cost = 0; }
  }
  const p = btcPrice(), value = p ? qty * p.eur : null;
  return { qty, cost: r2(cost), realized: r2(realized), invested: r2(invested), value: value == null ? null : r2(value), gain: value == null ? null : r2(value - cost), pct: value != null && cost > 0 ? (value - cost) / cost * 100 : null, avg: qty > 0 ? cost / qty : 0, price: p };
}

/* ---------- Instantané pour les alertes (partagé avec le workflow) ---------- */
function snapshotOf(d, name) {
  const prev = D; D = d; // les fonctions de calcul lisent D
  try {
    const today = todayStr(), from = ComptaAlerts.addDays(today, -400), ym = today.slice(0, 7), pf = portfolio();
    return {
      v: 1, name, currency: d.currency || 'EUR', at: new Date().toISOString(), today,
      total: r2(totalBalance()), lowCash: d.lowCash || 0,
      accounts: d.accounts.filter(a => !a.excluded).map(a => ({ name: a.name, balance: r2(balanceOf(a)) })),
      tx: d.transactions.filter(t => t.date >= from && (t.type === 'income' || (t.type === 'expense' && !t.paidBy))).map(t => ({ date: t.date, type: t.type, amount: r2(t.amount), label: t.label || '', category: t.category || '' })),
      subs: d.subscriptions.filter(s => s.active).map(s => ({ name: s.name, amount: r2(s.amount), next: s.next, freq: s.freq, auto: !!s.auto })),
      plans: (d.plans || []).map(p => ({ label: p.label, type: p.type, min: r2(p.min), max: r2(p.max || p.min), date: p.date })),
      budgets: d.categories.filter(c => c.type === 'expense' && c.budget > 0).map(c => ({ name: c.name, budget: c.budget, spent: r2(catSpend(c.name, ym)) })),
      btc: { qty: pf.qty, cost: pf.cost },
    };
  } finally { D = prev; }
}
const currentAlerts = () => { const p = btcPrice(); return ComptaAlerts.compute(snapshotOf(D, ''), { btc: p && p.ch24 != null ? p : null }); };

/* ---------- Envoi du résumé chiffré pour les alertes Telegram ---------- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function sealDigest(keyB64, obj) {
  const key = await crypto.subtle.importKey('raw', unb64(keyB64), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}
const digestState = { at: 0, err: '', timers: {} };
function scheduleDigest(key) { clearTimeout(digestState.timers[key]); digestState.timers[key] = setTimeout(() => pushDigest(key), 4000); }
async function pushDigest(key) {
  const holder = key === 'perso' ? personal : opened[key], k = personal?.D?.alertKey;
  if (!me || !holder || !k || holder.D.telegram === false) return;
  const name = key === 'perso' ? 'Perso' : (spaceList.find(s => s.id === key)?.name || 'Espace');
  try {
    const box = await sealDigest(k, snapshotOf(holder.D, name));
    const { error } = await sb.from('alert_digests').upsert({ user_id: me.uid, space: key, box, updated_at: new Date().toISOString() }, { onConflict: 'user_id,space' });
    if (error) throw error;
    digestState.at = Date.now(); digestState.err = '';
  } catch (e) { digestState.err = /relation|does not exist|schema cache/i.test(e.message || '') ? 'La table des alertes n\'existe pas encore dans Supabase.' : (e.message || 'Envoi impossible'); }
}
async function dropDigest(key) { try { await sb.from('alert_digests').delete().eq('user_id', me.uid).eq('space', key); } catch {} }

/* ---------- Navigation ---------- */
NAV.splice(NAV.findIndex(n => n[0] === 'settings'), 0,
  ['placements', 'Placements', svg('<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>')]);

/* ---------- Widgets ---------- */
const LV = { danger: ['#fb7185', 'Urgent'], warn: ['#fbbf24', 'À surveiller'], good: ['#34d399', 'Bonne nouvelle'], info: ['#22d3ee', 'Info'] };
const alertItem = a => `<div class="item alert-item" style="cursor:default"><div class="bubble" style="--c:${LV[a.level][0]}">${a.icon}</div><div class="main"><div class="t">${esc(a.title)}</div>${a.text ? `<div class="s">${esc(a.text)}</div>` : ''}</div></div>`;
const planAmt = p => p.max && p.max !== p.min ? `${fmt0(p.min)} – ${fmt0(p.max)}` : fmt0(p.min);
Object.assign(WIDGETS, {
  alerts: { title: 'Alertes', w: 4, render() {
    const A = currentAlerts();
    return `<div class="card"><div class="card-h"><h3>🔔 Alertes</h3>${A.length ? `<span class="tag" style="--c:${LV[A[0].level][0]}">${A.length}</span>` : ''}</div><div class="list">${A.slice(0, 6).map(alertItem).join('') || empty('✅', 'Rien à signaler')}</div>${A.length > 6 ? `<p class="muted tiny" style="margin:10px 0 0">+ ${A.length - 6} autre(s)</p>` : ''}</div>`; } },
  plans: { title: 'Rentrées et dépenses prévues', w: 4, render() {
    const list = [...(D.plans || [])].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5).map(p => `<div class="item" data-plan="${p.id}"><div class="bubble" style="--c:${p.type === 'income' ? '#34d399' : '#fb7185'}">${p.type === 'income' ? '📥' : '📤'}</div><div class="main"><div class="t">${esc(p.label)}</div><div class="s">${dateLabel(p.date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${relDay(p.date)}</div></div><div class="amt ${p.type === 'income' ? 'pos' : 'neg'}">${p.type === 'income' ? '+' : '−'}${planAmt(p)}</div></div>`).join('');
    return `<div class="card"><div class="card-h"><h3>🗓️ Prévu</h3><button class="link" data-act="new-plan">＋ Ajouter</button></div><div class="list">${list || empty('🗓️', 'Rien de prévu', '<button class="btn sm" data-act="new-plan">＋ Une rentrée ou dépense prévue</button>')}</div></div>`; } },
  forecast: { title: 'Trésorerie prévue', w: 8, render() {
    const S = snapshotOf(D, ''), au = ComptaAlerts.autonomy(S);
    return `<div class="card"><div class="card-h"><h3>🔮 Trésorerie prévue (6 mois)</h3><span class="muted small">Autonomie : <b class="${au < 3 ? 'warn' : ''}">${Number.isFinite(au) ? au.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' mois' : '∞'}</b></span></div><div class="chart-box short"><canvas id="c-fc"></canvas></div><p class="muted tiny" style="margin:10px 0 0">Estimation prudente : abonnements déduits à chaque échéance, rentrées prévues au minimum, dépenses prévues au maximum, aucun autre revenu supposé.</p></div>`; },
    after() {
      const c = chartDefaults(), f = ComptaAlerts.forecast(snapshotOf(D, ''), 6);
      mk('c-fc', { type: 'line', data: { labels: f.map(x => monthLabel(x.ym, { month: 'short', year: '2-digit' })), datasets: [{ label: 'Trésorerie fin de mois', data: f.map(x => x.balance), borderColor: c.a1, borderWidth: 3, fill: true, backgroundColor: ctx => grad(ctx.chart.ctx, '#7c5cff', .3), tension: .35, pointRadius: 4, pointBackgroundColor: c.card, pointBorderWidth: 2, segment: { borderColor: x => x.p1.parsed.y < 0 ? c.neg : c.a1 } }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ' ' + fmt(x.raw), afterLabel: x => { const m = f[x.dataIndex]; return [m.subs ? `Abonnements : −${fmt(m.subs)}` : '', m.plansIn ? `Rentrées prévues : +${fmt(m.plansIn)}` : '', m.plansOut ? `Dépenses prévues : −${fmt(m.plansOut)}` : ''].filter(Boolean); } } } }, scales: { x: { grid: { display: false } }, y: { ...moneyAxis } } } });
    } },
  invest: { title: 'Placements', w: 4, render() {
    const pf = portfolio(), p = pf.price;
    const body = pf.qty > 0
      ? `<div class="kpi" style="padding:0;border:0;background:none"><div class="lbl">Valeur de ton Bitcoin</div><div class="val">${pf.value == null ? '—' : eur(pf.value)}</div>${pf.gain == null ? '' : `<span class="delta ${pf.gain >= 0 ? 'pos' : 'neg'}">${pf.gain >= 0 ? '▲' : '▼'} ${eur(Math.abs(pf.gain))}${pf.pct != null ? ` (${pf.pct >= 0 ? '+' : ''}${pf.pct.toFixed(1).replace('.', ',')} %)` : ''}</span>`}</div><p class="muted small" style="margin:10px 0 0">${fmtBtc(pf.qty)} · coût ${eur(pf.cost)}</p>`
      : `<p class="muted small" style="margin:0">Aucun Bitcoin pour l'instant.</p>`;
    return `<div class="card click" data-go="placements"><div class="card-h"><h3>₿ Bitcoin</h3><span class="small ${p?.ch24 > 0 ? 'pos' : p?.ch24 < 0 ? 'neg' : 'muted'}">${p ? eur(p.eur, 0) : '…'}${p?.ch24 != null ? ` · ${p.ch24 >= 0 ? '+' : ''}${p.ch24.toFixed(1).replace('.', ',')} % 24 h` : ''}</span></div>${body}</div>`; },
    after() { refreshBtc(); } },
});
const NEW_WIDGETS = ['alerts', 'plans', 'invest', 'forecast'];
DEFAULT_WIDGETS.splice(1, 0, 'alerts', 'plans', 'invest');
DEFAULT_WIDGETS.push('forecast');

/* ---------- Vue Placements ---------- */
let btcRange = 90;
VIEWS.placements = {
  title: 'Placements', sub: () => { const p = btcPrice(); return p ? `Bitcoin : ${eur(p.eur, 0)} · ${p.src}, ${new Date(p.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Suivi de tes placements en Bitcoin'; },
  actions: () => `<button class="btn" data-act="btc-manual">✏️ Cours manuel</button><button class="btn" data-act="new-inv" data-id="sell">Vente</button><button class="btn primary" data-act="new-inv" data-id="buy">＋ Achat</button>`,
  render() {
    const pf = portfolio(), p = pf.price, list = invSorted(D.investments || []).reverse();
    const kpi = (lbl, val, cls = '', sub = '', c = 'var(--a1)') => `<div class="card kpi" style="--c:${c}"><div class="lbl">${lbl}</div><div class="val ${cls}">${val}</div>${sub ? `<span class="delta">${sub}</span>` : ''}</div>`;
    const rows = list.map(i => { const a = acc(i.accountId); return `<tr data-inv="${i.id}" style="cursor:pointer"><td>${dateLabel(i.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td><td><span class="tag" style="--c:${i.side === 'buy' ? '#34d399' : '#fb7185'}">${i.side === 'buy' ? 'Achat' : 'Vente'}</span></td><td class="r nowrap">${fmtBtc(i.btc)}</td><td class="r nowrap">${eur(i.eur)}</td><td class="r nowrap muted hide-m">${eur(i.eur / i.btc, 0)}</td><td class="muted small hide-m">${a ? esc(a.emoji + ' ' + a.name) : '—'}${i.note ? ' · ' + esc(i.note) : ''}</td></tr>`; }).join('');
    const upcoming = (D.plans || []).filter(x => x.type === 'income' && x.date >= todayStr()).sort((a, b) => a.date.localeCompare(b.date));
    const simDefault = D.simAmt || (upcoming[0] ? upcoming[0].min : 1000);
    return `${BTC.err && !p ? `<div class="card" style="margin-bottom:18px;border-color:var(--warn)"><p class="small" style="margin:0">⚠️ ${BTC.err} Tu peux saisir un cours à la main.</p></div>` : BTC.err ? `<p class="muted tiny" style="margin:0 0 12px">⚠️ ${BTC.err}</p>` : ''}
      <div class="kpis" style="margin-bottom:18px">
        ${kpi('Valeur actuelle', pf.value == null ? '—' : eur(pf.value), '', fmtBtc(pf.qty), 'var(--a1)')}
        ${kpi('Plus ou moins-value', pf.gain == null || !pf.qty ? '—' : (pf.gain >= 0 ? '+' : '−') + eur(Math.abs(pf.gain)), pf.gain > 0 ? 'pos' : pf.gain < 0 ? 'neg' : '', pf.pct != null ? `${pf.pct >= 0 ? '+' : ''}${pf.pct.toFixed(1).replace('.', ',')} % sur le coût` : 'latente, si tu vendais maintenant', pf.gain >= 0 ? 'var(--pos)' : 'var(--neg)')}
        ${kpi("Coût d'achat", eur(pf.cost), '', pf.qty ? `Prix moyen ${eur(pf.avg, 0)} / BTC` : 'Ce que tu as payé', 'var(--a2)')}
        ${kpi('Cours du Bitcoin', p ? eur(p.eur, 0) : '…', '', p?.ch24 != null ? `<span class="${p.ch24 >= 0 ? 'pos' : 'neg'}">${p.ch24 >= 0 ? '▲' : '▼'} ${Math.abs(p.ch24).toFixed(1).replace('.', ',')} % en 24 h</span>` : (p ? p.src : 'chargement…'), 'var(--warn)')}
      </div>
      ${pf.realized ? `<p class="muted small" style="margin:-6px 0 16px">Gains déjà réalisés par des ventes : <b class="${pf.realized >= 0 ? 'pos' : 'neg'}">${pf.realized >= 0 ? '+' : '−'}${eur(Math.abs(pf.realized))}</b></p>` : ''}
      <div class="grid">
        <div class="card w-8"><div class="card-h"><h3>📈 Cours du Bitcoin</h3><div class="seg mini">${[[30, '1 M'], [90, '3 M'], [365, '1 A']].map(([d, l]) => `<label><input type="radio" name="btcr" value="${d}" ${btcRange === d ? 'checked' : ''}>${l}</label>`).join('')}</div></div>
          <div class="chart-box">${BTC.state?.hist?.length ? '<canvas id="c-btc"></canvas>' : empty('📈', BTC.loading ? 'Chargement du cours…' : 'Historique indisponible pour le moment')}</div>
          <p class="muted tiny" style="margin:10px 0 0">Données <a href="https://www.coingecko.com/fr/pi%C3%A8ces/bitcoin" target="_blank" rel="noopener">CoinGecko</a>, mises à jour toutes les 5 minutes quand la page est ouverte.${pf.qty ? ' Ligne pointillée : ton prix moyen d\'achat.' : ''}</p></div>
        <div class="card w-4"><div class="card-h"><h3>🧮 Simulateur</h3></div>
          <label class="field"><span>Si j'investis</span><input id="sim-amt" type="text" inputmode="decimal" value="${String(simDefault).replace('.', ',')}" class="amount-input"></label>
          <div id="sim-out"></div>
          ${upcoming.length ? `<div class="p-sec">Rentrées prévues</div><div class="row" style="justify-content:flex-start;gap:6px">${upcoming.slice(0, 3).map(x => `<button class="chip" data-sim="${x.min}" title="${esc(x.label)}">${fmt0(x.min)}</button>${x.max && x.max !== x.min ? `<button class="chip" data-sim="${x.max}" title="${esc(x.label)}">${fmt0(x.max)}</button>` : ''}`).join('')}</div>` : ''}
        </div>
        <div class="card w-12"><div class="card-h"><h3>🧾 Achats et ventes</h3><button class="link" data-act="new-inv" data-id="buy">＋ Achat</button></div>
          ${rows ? `<div style="overflow-x:auto"><table class="inv-table"><thead><tr><th>Date</th><th>Type</th><th class="r">Quantité</th><th class="r">Montant</th><th class="r hide-m">Prix / BTC</th><th class="hide-m">Compte</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('₿', "Aucun achat pour l'instant. Ajoute ton premier achat quand tu investis.", '<button class="btn sm primary" data-act="new-inv" data-id="buy">＋ Premier achat</button>')}
          <p class="muted tiny" style="margin:12px 0 0">Un achat lié à un compte en retire le montant ; une vente l'y ajoute. Plus-value calculée au prix moyen pondéré. Ce suivi n'est pas un conseil en investissement.</p></div>
      </div>`;
  },
  after() {
    refreshBtc();
    $$('input[name="btcr"]').forEach(r => r.onchange = () => { btcRange = +r.value; render(); });
    const sim = () => {
      const v = parseFloat(String($('#sim-amt').value).replace(/\s|€/g, '').replace(',', '.')), p = btcPrice();
      if (!(v > 0) || !p) { $('#sim-out').innerHTML = '<p class="muted small">Indique un montant.</p>'; return; }
      const q = v / p.eur;
      $('#sim-out').innerHTML = `<p class="small" style="margin:4px 0 10px">≈ <b>${fmtBtc(Math.round(q * SATS) / SATS)}</b> au cours actuel</p><table><tbody>${[-50, -20, -10, 10, 20, 50].map(x => `<tr><td class="muted small">Bitcoin ${x > 0 ? '+' : ''}${x} %</td><td class="r ${x > 0 ? 'pos' : 'neg'}">${eur(v * (1 + x / 100), 0)}</td><td class="r small ${x > 0 ? 'pos' : 'neg'}">${x > 0 ? '+' : '−'}${eur(Math.abs(v * x / 100), 0)}</td></tr>`).join('')}</tbody></table>`;
    };
    $('#sim-amt').oninput = () => { sim(); const v = parseFloat(String($('#sim-amt').value).replace(/\s|€/g, '').replace(',', '.')); if (v > 0) D.simAmt = v; };
    $$('[data-sim]').forEach(b => b.onclick = () => { $('#sim-amt').value = String(b.dataset.sim).replace('.', ','); $('#sim-amt').oninput(); });
    sim();
    const h = BTC.state?.hist || []; if (!h.length) return;
    const c = chartDefaults(), from = ComptaAlerts.addDays(todayStr(), -btcRange), pts = h.filter(x => x[0] >= from), pf = portfolio();
    const vals = pts.map(x => x[1]), lo = Math.min(...vals), hi = Math.max(...vals);
    const showAvg = pf.qty > 0 && pf.avg > lo * 0.7 && pf.avg < hi * 1.3;
    mk('c-btc', { type: 'line', data: { labels: pts.map(x => dateLabel(x[0], btcRange > 120 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })), datasets: [
      { label: 'Cours', data: vals, borderColor: '#f7931a', borderWidth: 2.5, fill: true, backgroundColor: ctx => grad(ctx.chart.ctx, '#f7931a', .25), tension: .25, pointRadius: 0, pointHoverRadius: 5 },
      ...(showAvg ? [{ label: "Ton prix moyen d'achat", data: vals.map(() => r2(pf.avg)), borderColor: c.a2, borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0, fill: false }] : []),
    ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: showAvg, position: 'top', align: 'end' }, tooltip: { callbacks: { title: x => dateLabel(pts[x[0].dataIndex][0], { day: 'numeric', month: 'long', year: 'numeric' }), label: x => ` ${x.dataset.label} : ${eur(x.raw, 0)}` } } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7, autoSkip: true } }, y: { ticks: { callback: v => eur(v, 0) } } } } });
  },
};

/* ---------- Formulaires ---------- */
function invForm(i, side = 'buy') {
  const isNew = !i;
  const v0 = i ? { ...i, btc: String(i.btc).replace('.', ',') } : { side, date: todayStr(), eur: '', btc: '', accountId: '', note: '' };
  const p = btcPrice();
  openForm({ title: isNew ? (side === 'buy' ? 'Achat de Bitcoin' : 'Vente de Bitcoin') : 'Modifier le mouvement', icon: '₿', values: v0,
    fields: [
      { name: 'side', type: 'seg', options: [['buy', '↗ Achat'], ['sell', '↘ Vente']] },
      { type: 'row', fields: [{ name: 'eur', label: 'Montant (€)', type: 'number', required: true, big: true }, { name: 'btc', label: 'Quantité de BTC', required: true, placeholder: '0,0025' }] },
      { type: 'html', html: () => `<p class="hint" id="inv-hint">${p ? `Cours actuel : ${eur(p.eur, 0)} / BTC` : ''}</p>` },
      { type: 'row', fields: [{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'accountId', label: 'Compte', type: 'select', options: [['', '— Non lié à un compte —'], ...accOpts()] }] },
      { name: 'note', label: 'Note (plateforme…)', placeholder: 'Ex. : Binance, Ledger' },
    ],
    onChange(v, form) {
      const q = parseQty(v.btc), h = form.querySelector('#inv-hint');
      if (h) h.textContent = q > 0 && v.eur > 0 ? `Prix payé : ${eur(v.eur / q, 0)} / BTC${p ? ` (cours actuel ${eur(p.eur, 0)})` : ''}` : p ? `Cours actuel : ${eur(p.eur, 0)} / BTC. Astuce : laisse la quantité vide puis tape « = » pour la calculer.` : '';
      const qEl = form.elements.btc; if (qEl.value.trim() === '=' && p && v.eur > 0) qEl.value = String(Math.round(v.eur / p.eur * SATS) / SATS).replace('.', ',');
    },
    onSave(v) {
      const q = parseQty(v.btc);
      if (!(v.eur > 0)) return 'Indique le montant en euros.';
      if (!(q > 0)) return 'Quantité invalide (nombre positif, 8 décimales maximum).';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || v.date > todayStr()) return 'La date ne peut pas être dans le futur.';
      const rec = { side: v.side === 'sell' ? 'sell' : 'buy', date: v.date, eur: r2(v.eur), btc: q, accountId: v.accountId || '', note: (v.note || '').trim().slice(0, 120) };
      const next = isNew ? [...D.investments, { id: uid(), ...rec }] : D.investments.map(x => x.id === i.id ? { ...x, ...rec } : x);
      const bad = ledgerOk(next); if (bad) return `Impossible : au ${dateLabel(bad.date, { day: 'numeric', month: 'long', year: 'numeric' })}, tu vendrais plus de Bitcoin que tu n'en détiens.`;
      D.investments = next; commit(isNew ? (rec.side === 'buy' ? '₿ Achat enregistré' : '₿ Vente enregistrée') : 'Mouvement mis à jour');
    },
    onDelete: isNew ? null : () => {
      const next = D.investments.filter(x => x.id !== i.id), bad = ledgerOk(next);
      if (bad) return toast('⚠️ Suppression impossible : une vente dépasserait alors ce que tu détiens.');
      D.investments = next; commit('Mouvement supprimé');
    } });
}
function priceForm() {
  const p = btcPrice();
  openForm({ title: 'Cours du Bitcoin saisi à la main', icon: '✏️', values: { eur: D.btcManual?.eur || p?.eur || '' },
    fields: [{ type: 'html', html: () => '<p class="hint" style="margin-top:0">À utiliser si le cours en direct ne répond pas. Le cours le plus récent (automatique ou manuel) est toujours retenu.</p>' },
      { name: 'eur', label: 'Cours (€ pour 1 BTC)', type: 'number', required: true, big: true }],
    onSave(v) { if (!(v.eur >= 100 && v.eur < 1e8)) return 'Cours invalide.'; D.btcManual = { eur: r2(v.eur), at: Date.now() }; commit('Cours enregistré'); },
    onDelete: D.btcManual ? () => { delete D.btcManual; commit('Cours manuel supprimé'); } : null });
}
function planForm(p) {
  const isNew = !p;
  const v0 = p ? { ...p } : { type: 'income', label: '', min: '', max: '', date: ComptaAlerts.addMonths(todayStr(), 1), note: '' };
  openForm({ title: isNew ? 'Rentrée ou dépense prévue' : 'Modifier la prévision', icon: '🗓️', values: v0,
    fields: [
      { name: 'type', type: 'seg', options: [['income', '📥 Rentrée'], ['expense', '📤 Dépense']] },
      { name: 'label', label: 'Libellé', required: true, placeholder: 'Ex. : Gain attendu, achat matériel…' },
      { type: 'row', fields: [{ name: 'min', label: 'Montant (ou minimum)', type: 'number', required: true }, { name: 'max', label: 'Maximum (facultatif)', type: 'number' }] },
      { name: 'date', label: 'Date prévue (approximative)', type: 'date', required: true },
      { name: 'note', label: 'Note', placeholder: 'Ex. : à placer en Bitcoin' },
    ],
    onSave(v) {
      const label = (v.label || '').trim().slice(0, 80);
      if (!label) return 'Indique un libellé.';
      if (!(v.min > 0)) return 'Indique un montant.';
      if (v.max && v.max < v.min) return 'Le maximum doit être supérieur au minimum.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return 'Date invalide.';
      const rec = { type: v.type === 'expense' ? 'expense' : 'income', label, min: r2(v.min), max: r2(v.max > 0 ? v.max : v.min), date: v.date, note: (v.note || '').trim().slice(0, 160) };
      if (isNew) D.plans.push({ id: uid(), ...rec }); else Object.assign(p, rec);
      commit(isNew ? '🗓️ Prévision ajoutée' : 'Prévision mise à jour');
    },
    onDelete: isNew ? null : () => { D.plans = D.plans.filter(x => x.id !== p.id); commit('Prévision supprimée'); } });
}
document.addEventListener('click', e => {
  if (editing) return;
  const i = e.target.closest('[data-inv]'); if (i) return invForm(D.investments.find(x => x.id === i.dataset.inv));
  const p = e.target.closest('[data-plan]'); if (p) return planForm(D.plans.find(x => x.id === p.dataset.plan));
});
Object.assign(ACTIONS, {
  'new-inv': side => invForm(null, side === 'sell' ? 'sell' : 'buy'),
  'btc-manual': () => priceForm(),
  'new-plan': () => planForm(),
  'tg-on': async () => {
    if (active !== 'perso' && !personal.D.alertKey) return toast('Active d\'abord les alertes depuis ton espace 👤 Personnel.');
    if (!personal.D.alertKey) { personal.D.alertKey = b64(crypto.getRandomValues(new Uint8Array(32))); }
    D.telegram = true; await commit('📣 Alertes Telegram activées'); pushDigest(active).then(() => render());
  },
  'tg-off': async () => { D.telegram = false; await commit('Alertes Telegram désactivées pour cet espace'); dropDigest(active); },
  'tg-key': async (_, el) => { const k = personal.D.alertKey; const box = el.closest('.code-box').querySelector('code'); box.textContent = k; try { await navigator.clipboard.writeText(k); toast('📋 Clé copiée'); } catch {} },
  'tg-send': async () => { await pushDigest(active); render(); toast(digestState.err ? '⚠️ ' + digestState.err : '✅ Résumé chiffré envoyé'); },
  'low-cash': () => openForm({ title: 'Seuil de trésorerie basse', icon: '🚨', values: { v: D.lowCash || '' }, fields: [{ name: 'v', label: 'Me prévenir si la trésorerie passe sous (€, 0 = jamais)', type: 'number' }], onSave(v) { if (v.v < 0) return 'Montant invalide.'; D.lowCash = r2(v.v); commit('Seuil enregistré'); } }),
});

/* ---------- Réglages : alertes Telegram + import de l'ancienne application ---------- */
const settingsRender = VIEWS.settings.render, settingsAfter = VIEWS.settings.after;
VIEWS.settings.render = function () {
  const key = personal.D.alertKey, on = !!key && D.telegram !== false;
  const tg = `<div class="card w-6"><div class="card-h"><h3>📣 Alertes Telegram</h3>${on ? '<span class="tag" style="--c:#34d399">actives</span>' : ''}</div>
    <p class="muted small" style="margin-top:0">Chaque jour, un robot GitHub lit un <b>résumé chiffré</b> de ${active === 'perso' ? 'ton espace' : 'cet espace'} (soldes, échéances, prévisions) et envoie les alertes dans ton groupe Telegram. Le résumé ne se lit qu'avec la clé ci-dessous, gardée dans les secrets GitHub.</p>
    ${on ? `<div class="p-sec">Clé des alertes (secret GitHub <code>ALERT_KEY</code>)</div><div class="code-box"><code>••••••••••••••••</code><button class="btn sm" data-act="tg-key">Afficher et copier</button></div>
      <p class="muted tiny">${digestState.err ? `<span class="neg">⚠️ ${esc(digestState.err)}</span>` : digestState.at ? `Dernier envoi : ${new Date(digestState.at).toLocaleTimeString('fr-FR')}` : 'Le résumé est envoyé à chaque modification.'}</p>
      <div class="row" style="justify-content:flex-start"><button class="btn sm" data-act="tg-send">Envoyer maintenant</button><button class="btn sm" data-act="low-cash">🚨 Seuil : ${D.lowCash ? fmt0(D.lowCash) : 'aucun'}</button><button class="btn sm ghost" data-act="tg-off">Désactiver</button></div>`
      : `<button class="btn primary" data-act="tg-on">Activer les alertes${active === 'perso' ? '' : ' pour cet espace'}</button>`}</div>`;
  const imp = `<div class="card w-6"><div class="card-h"><h3>📥 Reprendre des données</h3></div>
    <p class="muted small" style="margin-top:0">Ajoute à ${active === 'perso' ? 'ton espace perso' : 'cet espace'} les données exportées de l'ancienne application (fichier <code>.json</code> « compta-import »). Rien n'est effacé, les doublons sont ignorés.</p>
    <label class="btn">⬆ Choisir le fichier<input type="file" id="s-import-old" accept=".json,application/json" hidden></label></div>`;
  return settingsRender.call(this).replace(/<\/div>\s*$/, `${tg}${imp}</div>`);
};
VIEWS.settings.after = function (el) {
  settingsAfter.call(this, el);
  const f = $('#s-import-old'); if (f) f.onchange = async e => { const file = e.target.files[0]; if (!file) return; try { const n = importOld(JSON.parse(await file.text())); toast(n ? `✅ ${n} élément(s) importé(s)` : 'Rien de nouveau à importer'); } catch (err) { toast('⚠️ ' + err.message); } e.target.value = ''; };
};

/* ---------- Import de l'ancienne application (artifact) ---------- */
function importOld(o) {
  if (!o || o.format !== 'compta-import') throw new Error('Ce fichier n\'est pas un export « compta-import ».');
  { // contrôle des placements AVANT toute modification
    const cand = [...D.investments, ...(o.investments || []).filter(i => !D.investments.some(x => x.importId === i.id)).map(i => ({ ...i, btc: parseQty(String(i.btc)) })).filter(i => i.btc > 0)];
    if (ledgerOk(cand)) throw new Error('Import refusé : les ventes de Bitcoin dépasseraient les achats.');
  }
  const str = (x, n = 120) => String(x ?? '').trim().slice(0, n), num = x => Number.isFinite(+x) ? r2(+x) : 0, okDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x);
  let n = 0;
  (o.categories || []).forEach(c => { const name = str(c.name, 40); if (name && !D.categories.some(x => x.name === name)) { D.categories.push({ id: uid(), name, type: c.type === 'income' ? 'income' : 'expense', emoji: str(c.emoji, 8) || '📦', color: COLORS[D.categories.length % COLORS.length], budget: 0 }); n++; } });
  const accMap = {};
  (o.accounts || []).forEach(a => { const name = str(a.name, 40); if (!name) return; const ex = D.accounts.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (ex) { accMap[a.id] = ex.id; return; }
    const id = uid(); accMap[a.id] = id; D.accounts.push({ id, name, kind: str(a.kind, 20) || 'Courant', initial: num(a.initial), emoji: str(a.emoji, 8) || '💳', color: COLORS[D.accounts.length % COLORS.length] }); n++; });
  const fallback = () => D.accounts[0]?.id;
  const has = (list, id) => list.some(x => x.importId === id || x.id === id);
  (o.subscriptions || []).forEach(s => { if (!okDate(s.next) || has(D.subscriptions, s.id)) return; D.subscriptions.push({ id: uid(), importId: s.id, name: str(s.name, 60), amount: num(s.amount), freq: ['weekly', 'monthly', 'quarterly', 'yearly'].includes(s.freq) ? s.freq : 'monthly', next: s.next, category: str(s.category, 40) || 'Autre', accountId: accMap[s.accountId] || fallback(), active: s.active !== false, auto: !!s.auto, emoji: str(s.emoji, 8) || '🔁' }); n++; });
  const subId = imp => D.subscriptions.find(x => x.importId === imp)?.id;
  (o.transactions || []).forEach(t => { if (!okDate(t.date) || !['income', 'expense'].includes(t.type) || has(D.transactions, t.id)) return; D.transactions.push({ id: uid(), importId: t.id, type: t.type, date: t.date, label: str(t.label, 80), category: str(t.category, 40) || 'Autre', amount: num(t.amount), accountId: accMap[t.accountId] || fallback(), note: str(t.note, 160), ...(t.subId && subId(t.subId) ? { subId: subId(t.subId) } : {}) }); n++; });
  (o.plans || []).forEach(p => { if (!okDate(p.date) || has(D.plans, p.id)) return; D.plans.push({ id: uid(), importId: p.id, type: p.type === 'expense' ? 'expense' : 'income', label: str(p.label, 80), min: num(p.min), max: num(p.max || p.min), date: p.date, note: str(p.note, 160) }); n++; });
  (o.investments || []).forEach(i => { const q = parseQty(String(i.btc)); if (!okDate(i.date) || !(q > 0) || has(D.investments, i.id)) return; D.investments.push({ id: uid(), importId: i.id, side: i.side === 'sell' ? 'sell' : 'buy', date: i.date, eur: num(i.eur), btc: q, accountId: accMap[i.accountId] || '', note: str(i.note) }); n++; });
  if (o.lowCash && !D.lowCash) D.lowCash = num(o.lowCash);
  if (n) commit();
  return n;
}
