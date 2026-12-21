// @ts-nocheck
// Fichier généré : alerts.js (module partagé) + bot.ts. Ne pas modifier à la main.
// =====================================================================
// Alertes et prévisions de trésorerie — module partagé
// Utilisé par l'application (navigateur) ET par le workflow GitHub Actions
// (scripts/alertes.mjs), pour que les alertes soient identiques partout.
// Entrée : un « instantané » (snapshot) sans aucune donnée inutile :
// { name, currency, at, today, total, lowCash, accounts:[{name,balance}],
//   tx:[{date,type,amount,label,category}], subs:[{name,amount,next,freq,auto}],
//   plans:[{label,type,min,max,date}], budgets:[{name,budget,spent}],
//   btc:{qty,cost} }
// Montants en euros (nombres à 2 décimales), dates « AAAA-MM-JJ ».
// =====================================================================
(function (root) {
  const r2 = x => Math.round((x || 0) * 100) / 100;
  const pad = n => String(n).padStart(2, '0');
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const str = t => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const addDays = (s, n) => str(parse(s) + n * 864e5);
  const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 864e5); // a - b
  function addMonths(s, n) {
    let [y, m, d] = s.split('-').map(Number); m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    d = Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate()); return `${y}-${pad(m)}-${pad(d)}`;
  }
  const NEXT = { weekly: s => addDays(s, 7), monthly: s => addMonths(s, 1), quarterly: s => addMonths(s, 3), yearly: s => addMonths(s, 12) };
  const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
  const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
  const shiftYm = (ym, n) => addMonths(ym + '-01', n).slice(0, 7);
  const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const monthName = ym => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
  const dayName = s => `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]}`;

  function money(n, cur = 'EUR') {
    const v = r2(n); return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur || 'EUR' }).format(Object.is(v, -0) ? 0 : v);
  }
  const rel = n => n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n > 0 ? `dans ${n} jours` : n === -1 ? 'hier' : `il y a ${-n} jours`;

  // Occurrences d'un abonnement entre deux dates incluses
  function occurrences(sub, from, to) {
    const out = []; let d = sub.next, guard = 0; const step = NEXT[sub.freq] || NEXT.monthly;
    while (d < from && guard++ < 400) d = step(d);
    while (d <= to && guard++ < 400) { out.push(d); d = step(d); }
    return out;
  }
  // Dépenses moyennes des 3 derniers mois complets
  function avgExpense(S) {
    const ym = S.today.slice(0, 7);
    return sum([1, 2, 3], i => { const m = shiftYm(ym, -i); return sum(S.tx.filter(t => t.type === 'expense' && t.date.slice(0, 7) === m), t => t.amount); }) / 3;
  }
  const subsMonthly = S => sum(S.subs, s => s.amount * (PER_MONTH[s.freq] || 1));
  // Dépenses mensuelles de référence (prudent : le plus élevé des deux)
  const burn = S => Math.max(avgExpense(S), subsMonthly(S));
  function autonomy(S) { const b = burn(S); return b > 0 ? S.total / b : Infinity; }

  // Trésorerie prévue en fin de mois, sur n mois (prudent : rentrées prévues au minimum, dépenses prévues au maximum,
  // aucun revenu « habituel » supposé ; les abonnements actifs sont retirés à chaque échéance).
  function forecast(S, n = 6) {
    const out = []; let bal = S.total; const ym0 = S.today.slice(0, 7);
    for (let i = 0; i < n; i++) {
      const ym = shiftYm(ym0, i), from = i === 0 ? S.today : ym + '-01', to = monthEnd(ym);
      const subs = sum(S.subs, s => occurrences(s, i > 0 ? from : '0000-01-01', to).length * s.amount); // mois en cours : échéances déjà passées mais pas encore enregistrées incluses
      // rentrées : seulement à venir ; dépenses prévues dépassées depuis moins de 15 jours : encore dues (mois en cours)
      const plans = S.plans.filter(p => (p.date >= S.today && p.date >= from && p.date <= to) || (i === 0 && p.type === 'expense' && p.date < S.today && diffDays(S.today, p.date) <= 15));
      const pin = sum(plans.filter(p => p.type === 'income'), p => p.min), pout = sum(plans.filter(p => p.type === 'expense'), p => Math.max(p.min, p.max || 0));
      bal = r2(bal - subs + pin - pout);
      out.push({ ym, balance: bal, subs: r2(subs), plansIn: r2(pin), plansOut: r2(pout), label: monthName(ym) });
    }
    return out;
  }

  // Alertes : { key (stable, pour ne pas renvoyer 2 fois), level: danger|warn|info|good, icon, title, text }
  function compute(S, opt = {}) {
    const A = [], cur = S.currency, today = S.today, m = n => money(n, cur);
    const push = (key, level, icon, title, text = '') => A.push({ key, level, icon, title, text });
    // 1. Comptes à découvert / trésorerie sous le seuil
    S.accounts.filter(a => a.balance < -0.004).forEach(a => push(`neg:${a.name}`, 'danger', '🚨', `${a.name} est à découvert`, `Solde : ${m(a.balance)}`));
    if (S.lowCash > 0 && S.total < S.lowCash) push('low', 'danger', '🚨', 'Trésorerie sous ton seuil', `${m(S.total)} pour un seuil de ${m(S.lowCash)}`);
    // 2. Prélèvements des 3 prochains jours, et ceux en retard (non automatiques)
    // Prélèvements des 3 prochains jours, regroupés par date
    const soon = {}; S.subs.forEach(s => { const n = diffDays(s.next, today); if (n >= 0 && n <= 3) (soon[s.next] ||= []).push(s); });
    Object.entries(soon).forEach(([d, l]) => { const n = diffDays(d, today), tot = sum(l, s => s.amount);
      push(`sub:${d}:${r2(tot)}`, 'warn', '🔁', l.length > 1 ? `${l.length} prélèvements ${rel(n)} : ${m(tot)}` : `Prélèvement ${l[0].name} ${rel(n)}`, l.length > 1 ? l.map(s => `${s.name} ${m(s.amount)}`).join(', ') : `${m(l[0].amount)} le ${dayName(d)}`); });
    // Un compte qui ne couvre pas ses prélèvements des 7 prochains jours
    S.accounts.forEach(a => { const due = sum(S.subs.filter(s => s.account === a.name), s => occurrences(s, today, addDays(today, 7)).length * s.amount);
      if (due > 0 && a.balance < due) push(`cover:${a.name}:${today}`, 'danger', '💸', `${a.name} ne couvre pas les prélèvements à venir`, `${m(due)} à prélever sous 7 jours, solde ${m(a.balance)}`); });
    S.subs.forEach(s => {
      const n = diffDays(s.next, today);
      if (n < 0 && !s.auto) push(`late:${s.name}:${s.next}`, 'warn', '⏰', `${s.name} : échéance passée`, `Prévue le ${dayName(s.next)} (${m(s.amount)}). Pense à cliquer « Payé ».`);
    });
    // 3. Rentrées / dépenses prévues dans les 30 jours, ou dépassées depuis moins de 15 jours
    S.plans.forEach(p => {
      const n = diffDays(p.date, today), amt = p.max && p.max !== p.min ? `${m(p.min)} à ${m(p.max)}` : m(p.min);
      if (n >= 0 && n <= 30) push(`plan${n <= 3 ? '3' : ''}:${p.label}:${p.date}`, 'info', p.type === 'income' ? '📥' : '📤', `${p.type === 'income' ? 'Rentrée' : 'Dépense'} prévue ${rel(n)} : ${p.label}`, `${amt}, vers le ${dayName(p.date)}`);
      else if (n < 0 && n >= -15) push(`planlate:${p.label}:${p.date}`, 'warn', '🗓️', `${p.label} : date prévue dépassée`, `Prévu le ${dayName(p.date)}. Saisis l'opération réelle ou décale la date.`);
    });
    const recent = S.tx.filter(t => diffDays(today, t.date) >= 0 && diffDays(today, t.date) <= 7);
    // 4. Grosse rentrée
    recent.filter(t => t.type === 'income' && t.amount >= 1000).forEach(t => push(`big:${t.label}:${t.date}:${t.amount}`, 'good', '🎉', `Grosse rentrée : ${m(t.amount)}`, `${t.label} (${dayName(t.date)})`));
    // 5. Dépense inhabituelle (≥ 3 fois la médiane de sa catégorie, et au moins 100 €)
    recent.filter(t => t.type === 'expense' && t.amount >= 100).forEach(t => {
      const prev = S.tx.filter(x => x.type === 'expense' && x.category === t.category && x.date < t.date && diffDays(t.date, x.date) <= 120).map(x => x.amount).sort((a, b) => a - b);
      const med = prev.length ? prev[Math.floor(prev.length / 2)] : 0;
      if ((prev.length >= 3 && t.amount >= 3 * med) || (!prev.length && t.amount >= 500)) push(`odd:${t.label}:${t.date}:${t.amount}`, 'warn', '🧐', `Dépense inhabituelle : ${m(t.amount)}`, `${t.label} · ${t.category}${med ? ` (d'habitude ~${m(med)})` : ''}`);
    });
    // 6. Doublons probables (même libellé, même montant, à 2 jours près, sur 14 jours)
    const last14 = S.tx.filter(t => (t.type === 'income' || t.type === 'expense') && diffDays(today, t.date) <= 14 && diffDays(today, t.date) >= 0).sort((a, b) => a.date.localeCompare(b.date));
    const seen = new Set();
    for (let i = 0; i < last14.length; i++) for (let j = i + 1; j < last14.length; j++) {
      const a = last14[i], b = last14[j], lbl = a.label.trim().toLowerCase();
      if (lbl && a.type === b.type && a.amount === b.amount && lbl === b.label.trim().toLowerCase() && Math.abs(diffDays(b.date, a.date)) <= 2) {
        const g = `${a.type}:${lbl}:${a.amount}`; if (seen.has(g)) continue; seen.add(g); // une seule alerte par groupe (libellé, montant)
        push(`dup:${g}:${a.date}`, 'warn', '👯', `Doublon possible : ${a.label}`, `${m(a.amount)} saisi le ${dayName(a.date)} et le ${dayName(b.date)}`);
      }
    }
    // 7. Budgets
    (S.budgets || []).forEach(b => { const p = b.spent / b.budget;
      if (p > 1) push(`bud:${b.name}:${today.slice(0, 7)}`, 'warn', '🎯', `Budget « ${b.name} » dépassé`, `${m(b.spent)} sur ${m(b.budget)}`);
      else if (p >= 0.9) push(`bud90:${b.name}:${today.slice(0, 7)}`, 'info', '🎯', `Budget « ${b.name} » presque atteint`, `${Math.round(p * 100)} % utilisé`); });
    // 8. Autonomie de trésorerie
    const au = autonomy(S);
    if (au < 3 && S.total > 0) push(`auto:${today.slice(0, 7)}`, 'warn', '⏳', `Autonomie : ${au.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois`, `Au rythme de ${m(burn(S))} de dépenses par mois.`);
    // 9. Trésorerie prévue négative dans les 6 mois
    const neg = forecast(S, 6).find(f => f.balance < 0);
    if (neg) push(`fneg:${neg.ym}`, 'danger', '📉', `Trésorerie prévue négative en ${neg.label}`, `Solde estimé fin de mois : ${m(neg.balance)} (estimation prudente).`);
    // 10. Palier de 5 000 € franchi cette semaine
    const weekNet = sum(recent, t => t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), before = S.total - weekNet;
    if (Math.floor(S.total / 5000) > Math.floor(before / 5000) && S.total >= 5000) push(`step:${Math.floor(S.total / 5000)}`, 'good', '🏆', `Palier franchi : ${m(Math.floor(S.total / 5000) * 5000)}`, `Trésorerie : ${m(S.total)}`);
    // 11. Bitcoin : forte variation sur 24 h quand on en détient
    const p = opt.btc;
    if (p && S.btc && S.btc.qty > 0 && Number.isFinite(p.ch24) && Math.abs(p.ch24) >= 7) {
      const val = S.btc.qty * p.eur;
      push(`btc:${today}:${p.ch24 > 0 ? 'up' : 'down'}`, p.ch24 > 0 ? 'good' : 'warn', p.ch24 > 0 ? '🚀' : '🔻', `Bitcoin ${p.ch24 > 0 ? '+' : ''}${p.ch24.toFixed(1).replace('.', ',')} % en 24 h`, `Ton BTC vaut ${m(val)} (coût ${m(S.btc.cost)}, ${val - S.btc.cost >= 0 ? '+' : ''}${m(val - S.btc.cost)}).`);
    }
    // 11 bis. Bitcoin sous le prix payé (une fois par mois)
    if (p && S.btc && S.btc.qty > 0 && S.btc.cost > 0 && S.btc.qty * p.eur < S.btc.cost * 0.9) push(`btcunder:${today.slice(0, 7)}`, 'info', '📉', 'Ton Bitcoin vaut moins que ce que tu as payé', `Valeur ${m(S.btc.qty * p.eur)} pour ${m(S.btc.cost)} payés. Ce n'est une perte que si tu vends.`);
    // 12. Rappel de saisie
    const lastTx = S.tx.reduce((a, t) => t.date > a ? t.date : a, '');
    if (opt.staleDays != null && opt.staleDays >= 7) push(`stale:${S.at.slice(0, 10)}`, 'info', '✍️', `Pas de mise à jour depuis ${opt.staleDays} jours`, "Ouvre l'appli pour saisir tes dernières opérations.");
    else if (lastTx && diffDays(today, lastTx) >= 14) push(`idle:${lastTx}`, 'info', '✍️', 'Aucune opération depuis 2 semaines', `Dernière saisie : ${dayName(lastTx)}. Rien d'oublié ?`);
    const order = { danger: 0, warn: 1, good: 2, info: 3 };
    return A.sort((a, b) => order[a.level] - order[b.level]);
  }

  // Bilans pour Telegram (lundi : 7 derniers jours ; 1er du mois : mois précédent)
  function summary(S, kind, opt = {}) {
    const m = n => money(n, S.currency), lines = [];
    const range = kind === 'month' ? (() => { const ym = shiftYm(S.today.slice(0, 7), -1); return [ym + '-01', monthEnd(ym), monthName(ym)]; })() : [addDays(S.today, -7), addDays(S.today, -1), 'les 7 derniers jours'];
    const tx = S.tx.filter(t => t.date >= range[0] && t.date <= range[1]);
    const inc = sum(tx.filter(t => t.type === 'income'), t => t.amount), exp = sum(tx.filter(t => t.type === 'expense'), t => t.amount);
    lines.push(`Revenus : ${m(inc)}`, `Dépenses : ${m(exp)}`, `Résultat : ${inc - exp >= 0 ? '+' : ''}${m(inc - exp)}`);
    const cats = {}; tx.filter(t => t.type === 'expense').forEach(t => cats[t.category] = (cats[t.category] || 0) + t.amount);
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) lines.push(`Top dépenses : ${top.map(([c, v]) => `${c} ${m(v)}`).join(', ')}`);
    lines.push(`Argent sur les comptes : ${m(S.total)}`);
    const au = autonomy(S); if (Number.isFinite(au)) lines.push(`Autonomie : ${au.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois (sans aucune rentrée)`);
    if (S.btc && S.btc.qty > 0 && opt.btc) { const v = S.btc.qty * opt.btc.eur; lines.push(`Bitcoin : ${m(v)} (${v - S.btc.cost >= 0 ? "+" : ""}${m(v - S.btc.cost)} par rapport au prix payé)`); }
    const f = forecast(S, kind === 'month' ? 4 : 2); lines.push(`Prévision fin ${f[f.length - 1].label} : ${m(f[f.length - 1].balance)}`);
    const next = S.subs.filter(s => diffDays(s.next, S.today) >= 0 && diffDays(s.next, S.today) <= (kind === 'month' ? 31 : 7));
    if (next.length) lines.push(`À venir : ${next.map(s => `${s.name} ${m(s.amount)} le ${dayName(s.next)}`).join(', ')}`);
    return { title: kind === 'month' ? `Bilan de ${range[2]}` : 'Bilan de la semaine', lines };
  }

  // Politique d'envoi Telegram : nombre de jours avant de renvoyer la même alerte (Infinity = une seule fois)
  const REPEAT = { cover: Infinity, neg: 3, low: 3, fneg: 7, late: 7, planlate: 7, bud: 7, bud90: Infinity, auto: 7 };
  const repeatDays = key => REPEAT[key.split(':')[0]] ?? Infinity;
  const api = { repeatDays, compute, forecast, autonomy, burn, summary, money, addDays, addMonths, diffDays, monthName, occurrences };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ComptaAlerts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
// =====================================================================
// Bot Telegram « Alertes Compta » qui répond dans le groupe (Supabase Edge Function)
// Telegram appelle cette fonction (webhook) à chaque commande ou mention du bot.
// Elle lit le résumé chiffré (table alert_digests), le déchiffre avec ALERT_KEY,
// et répond avec le module d'alertes de l'appli (alerts.js, inclus au-dessus).
// Secrets Supabase : TELEGRAM_BOT_TOKEN, ALERT_KEY (+ TELEGRAM_CHAT_ID facultatif).
// Installation du webhook : ouvrir une fois <url de la fonction>?setup=1
// =====================================================================

const A = (globalThis as any).ComptaAlerts;
const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const ALERT_KEY = Deno.env.get('ALERT_KEY') || '';
const CHAT = Deno.env.get('TELEGRAM_CHAT_ID') || '-5389013831';
const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const APP_URL = 'https://friscoooot.github.io/compta/';
const FN_URL = `${SB_URL}/functions/v1/telegram-bot`;

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function secretHeader() { // dérivé du jeton : pas de secret en plus à gérer
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('compta-webhook:' + TOKEN));
  return [...new Uint8Array(h)].slice(0, 24).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function tg(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
async function digests() {
  const r = await fetch(`${SB_URL}/rest/v1/alert_digests?select=user_id,space,box,updated_at`, { headers: { apikey: SB_KEY, ...(SB_KEY.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${SB_KEY}` }) } });
  if (!r.ok) throw new Error('lecture impossible');
  const key = await crypto.subtle.importKey('raw', b64(ALERT_KEY), 'AES-GCM', false, ['decrypt']);
  const out: any[] = [];
  for (const row of await r.json()) {
    try { const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(row.box.iv) }, key, b64(row.box.ct)); out.push(JSON.parse(new TextDecoder().decode(pt))); } catch { /* clé différente : ignoré */ }
  }
  return out;
}
async function btc() {
  try { const j = await (await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur&include_24hr_change=true')).json(); const eur = +j.bitcoin.eur; return eur > 100 ? { eur, ch24: +j.bitcoin.eur_24h_change } : null; } catch { return null; }
}
const today = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const pct = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1).replace('.', ',')} %`;

const HELP = `<b><u>Commandes du bot Compta</u></b>

• /treso : récap de la trésorerie (soldes, prélèvements, prévision)
• /bitcoin : cours du Bitcoin et valeur du placement
• /prevu : rentrées et dépenses prévues
• /abos : prochains prélèvements
• /alertes : alertes du moment
• /commandes : cette liste

<i>Tu peux aussi écrire « @AlertesComptaTresorerie_bot recap ».</i>`;
const DOT: Record<string, string> = { danger: '🔴', warn: '🟠', good: '🟢', info: '🔵' };
const H = (t: string) => `<b><u>${esc(t)}</u></b>`; // titre de section : gras souligné
const li = (label: string, value: string, note = '') => `• ${esc(label)} : <b>${value}</b>${note ? ` <i>${esc(note)}</i>` : ''}`;
const dlong = (iso: string, year = false) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

function cmdOf(text: string) {
  const t = text.toLowerCase();
  const c = t.match(/^\/([a-zé]+)/)?.[1];
  if (c) return ({ start: 'help', aide: 'help', help: 'help', commandes: 'help', commands: 'help', treso: 'treso', tréso: 'treso', recap: 'treso', récap: 'treso', bitcoin: 'btc', btc: 'btc', prevu: 'prevu', prévu: 'prevu', abos: 'abos', alertes: 'alertes' } as Record<string, string>)[c] || 'help';
  if (/command|aide|help|quoi faire/.test(t)) return 'help';
  if (/bitcoin|btc|crypto/.test(t)) return 'btc';
  if (/prévu|prevu|prévision|prevision|gain/.test(t)) return 'prevu';
  if (/abo|prélèvement|prelevement/.test(t)) return 'abos';
  if (/alerte/.test(t)) return 'alertes';
  if (/tr[ée]so|recap|récap|solde|argent|compte/.test(t)) return 'treso';
  return 'help';
}

async function answer(cmd: string) {
  if (cmd === 'help') return HELP;
  const [list, price] = await Promise.all([digests(), btc()]);
  if (!list.length) return "<i>Aucune donnée pour l'instant : active les alertes dans Réglages de l'appli.</i>";
  const d = today(), m = (S: any, n: number) => A.money(n, S.currency);
  const TITLE: Record<string, string> = { treso: 'Trésorerie', btc: 'Bitcoin', prevu: 'Prévu', abos: 'Prélèvements', alertes: 'Alertes' };
  const parts = list.map((S0: any) => {
    const S = { ...S0, today: d }, L: string[] = [H(`${TITLE[cmd]} · ${S.name || 'Compta'}`), `<i>Données du ${new Date(S0.at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}</i>`, ''];
    if (cmd === 'treso') {
      L.push(`Argent sur les comptes : <b>${m(S, S.total)}</b>`);
      S.accounts.forEach((a: any) => L.push(li(a.name, m(S, a.balance))));
      const next = S.subs.filter((s: any) => A.diffDays(s.next, d) >= 0 && A.diffDays(s.next, d) <= 31);
      const f = A.forecast(S, 4), au = A.autonomy(S), ahead: string[] = [];
      if (next.length) ahead.push(li('Prélèvements sous 31 jours', m(S, next.reduce((t: number, s: any) => t + s.amount, 0))));
      ahead.push(li(`Prévision fin ${f[3].label}`, m(S, f[3].balance), '(si les rentrées prévues arrivent)'));
      if (Number.isFinite(au)) ahead.push(li('Autonomie', `${au.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois`, 'sans aucune rentrée'));
      if (S.btc?.qty > 0 && price) ahead.push(li('Bitcoin', m(S, S.btc.qty * price.eur)));
      L.push('', H('À venir'), ...ahead);
    }
    if (cmd === 'btc') {
      if (price) L.push(li('1 BTC', A.money(price.eur), `(${pct(price.ch24)} en 24 h)`)); else L.push('<i>Cours indisponible pour le moment.</i>');
      if (S.btc?.qty > 0 && price) { const v = S.btc.qty * price.eur, g = v - S.btc.cost; L.push(li('Valeur de ton Bitcoin', m(S, v)), li('Prix payé', m(S, S.btc.cost)), li(g >= 0 ? 'Gain si tu vendais' : 'Perte si tu vendais', `${g >= 0 ? '+' : ''}${m(S, g)}`)); }
      else L.push("<i>Pas encore de Bitcoin dans l'appli.</i>");
    }
    if (cmd === 'prevu') {
      const p = S.plans.filter((x: any) => x.date >= d).sort((a: any, b: any) => a.date.localeCompare(b.date));
      const show = (type: string, t: string) => { const q = p.filter((x: any) => (x.type === 'income') === (type === 'income')); if (q.length) L.push(H(t), ...q.map((x: any) => li(x.label, x.max && x.max !== x.min ? `${m(S, x.min)} à ${m(S, x.max)}` : m(S, x.min), `vers le ${dlong(x.date, true)}`)), ''); };
      if (p.length) { show('income', 'Rentrées'); show('expense', 'Dépenses'); L.pop(); } else L.push('<i>Rien de prévu.</i>');
    }
    if (cmd === 'abos') {
      const s = [...S.subs].sort((a: any, b: any) => a.next.localeCompare(b.next));
      L.push(...(s.length ? s.map((x: any) => li(x.name, m(S, x.amount), `le ${dlong(x.next)}`)) : ['<i>Aucun abonnement actif.</i>']));
    }
    if (cmd === 'alertes') {
      const al = A.compute(S, { btc: price, staleDays: A.diffDays(d, new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(S0.at))) });
      L.push(...(al.length ? al.map((a: any) => `${DOT[a.level] || '•'} <b>${esc(a.title)}</b>${a.text ? `\n<i>${esc(a.text)}</i>` : ''}`) : ['<i>Rien à signaler.</i>']));
    }
    return L.join('\n');
  });
  return parts.join('\n\n') + `\n\n<a href="${APP_URL}">Ouvrir l'appli</a>`;
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.searchParams.get('setup') === '1') { // installe le webhook et le menu des commandes
    const w = await tg('setWebhook', { url: FN_URL, secret_token: await secretHeader(), allowed_updates: ['message'] });
    const c = await tg('setMyCommands', { commands: [['treso', 'Récap de la trésorerie'], ['bitcoin', 'Cours et valeur du Bitcoin'], ['prevu', 'Rentrées et dépenses prévues'], ['abos', 'Prochains prélèvements'], ['alertes', 'Alertes du moment'], ['commandes', 'Liste des commandes']].map(([command, description]) => ({ command, description })) });
    return new Response(JSON.stringify({ webhook: w.ok, commands: c.ok, info: w.description }), { headers: { 'Content-Type': 'application/json' } });
  }
  if (req.method !== 'POST' || req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await secretHeader()) return new Response('non', { status: 403 });
  try {
    const u = await req.json(), msg = u.message;
    if (!msg?.text || String(msg.chat?.id) !== CHAT) return new Response('ok'); // uniquement le groupe Alertes Compta
    const me = (await tg('getMe', {})).result?.username || '';
    const text: string = msg.text, mentioned = me && text.toLowerCase().includes('@' + me.toLowerCase());
    if (!text.startsWith('/') && !mentioned) return new Response('ok');
    if (text.startsWith('/') && /@\w+/.test(text.split(/\s/)[0]) && !mentioned) return new Response('ok'); // commande pour un autre bot
    const reply = await answer(cmdOf(text.replace(new RegExp('@' + me, 'ig'), '').trim()));
    await tg('sendMessage', { chat_id: msg.chat.id, text: reply.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true, reply_to_message_id: msg.message_id });
  } catch (e) { console.error(e); }
  return new Response('ok');
});
