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
