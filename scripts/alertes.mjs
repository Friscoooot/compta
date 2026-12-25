// =====================================================================
// Alertes Telegram de l'application Compta (exécuté par GitHub Actions)
// 1. Lit les résumés chiffrés (table alert_digests) avec la clé service Supabase.
// 2. Les déchiffre avec ALERT_KEY (AES-256-GCM) : Supabase ne voit que du chiffré.
// 3. Calcule les alertes avec le même module que l'application (alerts.js).
// 4. Envoie un message dans le groupe Telegram, sans renvoyer 2 fois la même alerte.
// MODE : daily (alertes + bilans du lundi / du 1er), btc (variation du Bitcoin), test.
// =====================================================================
import { createRequire } from 'node:module';
import { webcrypto as crypto } from 'node:crypto';
const require = createRequire(import.meta.url);
const A = require('../alerts.js');

const env = k => (process.env[k] || '').trim();
const MODE = env('MODE') || 'daily';
const SB_URL = env('SUPABASE_URL') || 'https://tzubjxfswhqnlswvxwke.supabase.co';
const SB_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const ALERT_KEY = env('ALERT_KEY');
const TG_TOKEN = env('TELEGRAM_BOT_TOKEN');
const TG_CHAT = env('TELEGRAM_CHAT_ID') || '-5389013831';
const APP_URL = env('APP_URL') || 'https://friscoooot.github.io/compta/';
const DRY = env('DRY_RUN') === '1';

const missing = ['SUPABASE_SERVICE_ROLE_KEY', 'ALERT_KEY', 'TELEGRAM_BOT_TOKEN'].filter(k => !env(k));
if (missing.length && !DRY) { console.error(`Secrets GitHub manquants : ${missing.join(', ')}`); process.exit(1); }

const sbHeaders = () => ({ apikey: SB_KEY, 'Content-Type': 'application/json', ...(SB_KEY.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${SB_KEY}` }) });
async function sb(path, opts = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...opts, headers: { ...sbHeaders(), ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${r.status} : ${(await r.text()).slice(0, 200)}`);
  const t = await r.text(); // un upsert (POST) répond 201 sans contenu
  return t ? JSON.parse(t) : null;
}
async function open(box) {
  const raw = Uint8Array.from(Buffer.from(ALERT_KEY, 'base64'));
  if (raw.length !== 32) throw new Error('ALERT_KEY invalide (32 octets en base64 attendus)');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(box.iv, 'base64') }, key, Buffer.from(box.ct, 'base64'));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function btcPrice() {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur&include_24hr_change=true');
      if (r.ok) { const j = await r.json(); const eur = +j.bitcoin?.eur, ch24 = +j.bitcoin?.eur_24h_change; if (eur > 100) return { eur, ch24: Number.isFinite(ch24) ? ch24 : null }; }
    } catch {}
    await new Promise(res => setTimeout(res, 3000 * (i + 1)));
  }
  return null;
}
const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Telegram refuse les messages de plus de 4096 caractères : découpage par lignes
function chunks(text, max = 3900) {
  const out = []; let cur = '';
  for (const line of text.split('\n')) {
    const l = line.length > max ? line.slice(0, max - 1) + '…' : line;
    if (cur && cur.length + l.length + 1 > max) { out.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + l;
  }
  if (cur) out.push(cur);
  return out;
}
async function telegram(text) {
  for (const part of chunks(text)) await sendOne(part);
}
async function sendOne(text) {
  if (DRY) { console.log('--- message (essai) ---\n' + text); return; }
  const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: TG_CHAT, text, parse_mode: 'HTML', disable_web_page_preview: true }) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram : ${j.description || r.status}`);
}

const parisDay = d => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const today = parisDay(new Date());
const weekday = new Date(today + 'T12:00:00Z').getUTCDay(); // 1 = lundi
// « Libellé : valeur » → puce avec la valeur en gras
const bullet = l => {
  const i = l.indexOf(' : '); if (i < 0) return '• ' + escHtml(l);
  const v = l.slice(i + 3), p = v.indexOf(' (');
  return `• ${escHtml(l.slice(0, i))} : <b>${escHtml(p < 0 ? v : v.slice(0, p))}</b>${p < 0 ? '' : ` <i>${escHtml(v.slice(p + 1))}</i>`}`;
};
const ICON = { danger: '🔴', warn: '🟠', good: '🟢', info: '🔵' };

async function main() {
  const rows = DRY ? JSON.parse(env('DRY_DIGESTS') || '[]') : await sb('alert_digests?select=user_id,space,box,updated_at');
  const state = DRY ? {} : ((await sb('alert_state?k=eq.sent&select=v'))[0]?.v || {});
  const price = await btcPrice();
  let sent = 0, failed = 0; const done = new Set();
  try {
  for (const row of rows) {
   try {
    let S; try { S = row.box ? await open(row.box) : row.snapshot; } catch (e) { console.log(`Résumé ignoré (${row.space}) : ${e.message}`); continue; }
    const staleDays = A.diffDays(today, parisDay(new Date(S.at)));
    S = { ...S, today }; // les alertes se calculent à la date du jour
    const all = A.compute(S, { btc: price, staleDays });
    // un seul envoi par espace, même si plusieurs associés l'ont activé
    const id = row.space === 'perso' ? `${row.user_id || 'u'}:perso` : row.space;
    if (done.has(id)) continue; done.add(id);
    const mine = state[id] ||= {};
    const fresh = all.filter(a => {
      if (MODE === 'test') return true;
      if (MODE === 'btc') return a.key.startsWith('btc:') && !mine[a.key];
      if (weekday !== 1 && a.level !== 'danger') return false; // alertes groupées le lundi ; seules les urgences (découvert…) partent tout de suite
      const last = mine[a.key]; return !last || A.diffDays(today, last) >= A.repeatDays(a.key);
    });
    const parts = [];
    if (fresh.length) parts.push(`<b><u>Alertes</u></b>\n${fresh.map(a => `${ICON[a.level] || '•'} <b>${escHtml(a.title)}</b>${a.text ? `\n<i>${escHtml(a.text)}</i>` : ''}`).join('\n\n')}`);
    if (MODE === 'daily' || MODE === 'test') {
      for (const kind of [weekday === 1 || MODE === 'test' ? 'week' : null, today.endsWith('-01') ? 'month' : null].filter(Boolean)) {
        const s = A.summary(S, kind, { btc: price }); parts.push(`<b><u>${escHtml(s.title)}</u></b>\n${s.lines.map(bullet).join('\n')}`);
      }
    }
    if (!parts.length) continue;
    const head = `<b>Compta · ${escHtml(S.name || row.space)}</b>${MODE === 'test' ? '\n<i>Message de test</i>' : ''}`;
    await telegram(`${head}\n\n${parts.join('\n\n')}\n\n<a href="${APP_URL}">Ouvrir l'appli</a>`);
    if (MODE !== 'test') fresh.forEach(a => mine[a.key] = today);
    sent++;
   } catch (e) { failed++; console.error(`Espace ${row.space} : ${e.message}`); }
  }
  } finally {
  // Nettoyage : on oublie les alertes envoyées il y a plus de 60 jours
  for (const id of Object.keys(state)) for (const k of Object.keys(state[id])) if (A.diffDays(today, state[id][k]) > 60) delete state[id][k];
  if (!DRY && MODE !== 'test') await sb('alert_state', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ k: 'sent', v: state, updated_at: new Date().toISOString() }) });
  }
  if (MODE === 'test' && !rows.length) await telegram("<b>Compta</b>\n<i>Message de test</i>\n\nLe robot fonctionne, mais aucun résumé n'est encore enregistré : active les alertes dans Réglages de l'appli.");
  console.log(`${MODE} : ${rows.length} résumé(s), ${sent} message(s) envoyé(s), ${failed} échec(s), Bitcoin ${price ? price.eur + ' €' : 'indisponible'}`);
  if (failed) process.exitCode = 1;
}
main().catch(e => { console.error(e.message); process.exit(1); });
