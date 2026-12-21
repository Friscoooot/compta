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

const HELP = `🤖 <b>Commandes du bot Compta</b>
/treso — récap de la trésorerie (soldes, prélèvements, prévision)
/bitcoin — cours du Bitcoin et valeur de ton placement
/prevu — rentrées et dépenses prévues
/abos — prochains prélèvements
/alertes — alertes du moment
/commandes — cette liste

Tu peux aussi écrire « @AlertesComptaTresorerie_bot recap ».`;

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
  if (!list.length) return "Aucune donnée pour l'instant : active les alertes dans Réglages de l'appli.";
  const d = today(), m = (S: any, n: number) => A.money(n, S.currency);
  const parts = list.map((S0: any) => {
    const S = { ...S0, today: d }, L: string[] = [`📁 <b>${esc(S.name || 'Compta')}</b> <i>(données du ${new Date(S0.at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })})</i>`];
    if (cmd === 'treso') {
      L.push(`💶 Argent sur les comptes : <b>${m(S, S.total)}</b>`);
      S.accounts.forEach((a: any) => L.push(`   • ${esc(a.name)} : ${m(S, a.balance)}`));
      const next = S.subs.filter((s: any) => A.diffDays(s.next, d) >= 0 && A.diffDays(s.next, d) <= 31);
      if (next.length) L.push(`🔁 Prélèvements sous 31 jours : ${m(S, next.reduce((t: number, s: any) => t + s.amount, 0))}`);
      const f = A.forecast(S, 4); L.push(`🔮 Prévision fin ${f[3].label} : ${m(S, f[3].balance)} (si les rentrées prévues arrivent)`);
      const au = A.autonomy(S); if (Number.isFinite(au)) L.push(`⏳ Autonomie : ${au.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois sans aucune rentrée`);
      if (S.btc?.qty > 0 && price) L.push(`🪙 Bitcoin : ${m(S, S.btc.qty * price.eur)}`);
    }
    if (cmd === 'btc') {
      if (price) L.push(`🪙 1 BTC = <b>${A.money(price.eur)}</b> (${pct(price.ch24)} en 24 h)`); else L.push('🪙 Cours indisponible pour le moment.');
      if (S.btc?.qty > 0 && price) { const v = S.btc.qty * price.eur; L.push(`Ton Bitcoin vaut ${m(S, v)} pour ${m(S, S.btc.cost)} payés, soit ${v - S.btc.cost >= 0 ? '+' : ''}${m(S, v - S.btc.cost)}.`); }
      else L.push("Pas encore de Bitcoin dans l'appli.");
    }
    if (cmd === 'prevu') {
      const p = S.plans.filter((x: any) => x.date >= d).sort((a: any, b: any) => a.date.localeCompare(b.date));
      L.push(...(p.length ? p.map((x: any) => `${x.type === 'income' ? '📥' : '📤'} ${esc(x.label)} : ${x.max && x.max !== x.min ? `${m(S, x.min)} à ${m(S, x.max)}` : m(S, x.min)}, vers le ${new Date(x.date + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`) : ['Rien de prévu.']));
    }
    if (cmd === 'abos') {
      const s = [...S.subs].sort((a: any, b: any) => a.next.localeCompare(b.next));
      L.push(...(s.length ? s.map((x: any) => `🔁 ${esc(x.name)} : ${m(S, x.amount)} le ${new Date(x.next + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`) : ['Aucun abonnement actif.']));
    }
    if (cmd === 'alertes') {
      const al = A.compute(S, { btc: price, staleDays: A.diffDays(d, new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(S0.at))) });
      L.push(...(al.length ? al.map((a: any) => `${a.icon} <b>${esc(a.title)}</b>${a.text ? ` — ${esc(a.text)}` : ''}`) : ['✅ Rien à signaler.']));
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
