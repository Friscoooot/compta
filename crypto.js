// =====================================================================
// Synchronisation (Supabase) + chiffrement de bout en bout
// - Espace perso : table `vaults`, chiffré avec une clé dérivée du mot de passe.
// - Espaces partagés : table `spaces`, chiffrés avec une clé dérivée du « code secret » de l'espace.
//   Seuls les membres (table `space_members`, RLS) peuvent lire la ligne ; le serveur ne voit que du chiffré.
// - Écritures optimistes (colonne `rev`) + fusion élément par élément en cas de modifications simultanées.
// =====================================================================
const SUPABASE_URL = 'https://tzubjxfswhqnlswvxwke.supabase.co';
const SUPABASE_KEY = 'sb_publishable_3y1Qswwa1LHkWDx5wW5J8A_hUpefyWh'; // clé publique, prévue pour le navigateur

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, detectSessionInUrl: false } });

const Vault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder(), ITER = 250000;
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const clone = o => JSON.parse(JSON.stringify(o));
  const randSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

  async function deriveKey(secret, saltB64) {
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(saltB64), iterations: ITER, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decrypt(key, box) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  }
  const frErr = m => /invalid login/i.test(m) ? 'Email ou mot de passe incorrect.'
    : /not confirmed/i.test(m) ? 'Email pas encore confirmé.'
    : /should be different/i.test(m) ? "Le nouveau mot de passe doit être différent de l'ancien."
    : /password/i.test(m) && /least|short|weak|character/i.test(m) ? 'Mot de passe trop faible.'
    : /rate limit/i.test(m) ? 'Trop de tentatives, réessayez dans quelques minutes.'
    : m;
  const fail = (error, prefix = '') => { if (error) throw new Error(prefix + frErr(error.message)); };

  /* ---------- Fusion à trois voies (base = dernière version synchronisée) ---------- */
  const isIdList = a => Array.isArray(a) && a.length > 0 && a.every(x => x && typeof x === 'object' && 'id' in x);
  function merge3(base, local, server) {
    base = base || {};
    const out = {};
    for (const k of new Set([...Object.keys(local || {}), ...Object.keys(server || {})])) {
      const b = base[k], l = local?.[k], s = server?.[k];
      const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
      if ((isIdList(l) || isIdList(s) || isIdList(b)) && (Array.isArray(l) || l === undefined) && (Array.isArray(s) || s === undefined)) {
        const bm = new Map((b || []).map(x => [x.id, x])), lm = new Map((l || []).map(x => [x.id, x]));
        const res = (s || []).filter(x => !(bm.has(x.id) && !lm.has(x.id)) || !same(bm.get(x.id), x)) // supprimé localement (sauf si modifié côté serveur)
          .map(x => lm.has(x.id) && !same(bm.get(x.id), lm.get(x.id)) ? lm.get(x.id) : x);
        const ids = new Set(res.map(x => x.id));
        (l || []).forEach(x => { if (!ids.has(x.id) && (!bm.has(x.id) || !same(bm.get(x.id), x))) res.push(x); });
        out[k] = res;
      } else out[k] = same(l, b) ? s : l;
      if (out[k] === undefined) delete out[k];
    }
    return out;
  }

  /* ---------- Stockage générique (une ligne chiffrée) ---------- */
  // store = { table, idCol, id, key, salt, rev, base, exists }
  async function fetchRow(store) {
    const { data, error } = await sb.from(store.table).select('vault, rev').eq(store.idCol, store.id).maybeSingle();
    fail(error, 'Erreur serveur : ');
    return data;
  }
  async function save(store, data) {
    let snapshot = clone(data), merged = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const vault = { v: 3, salt: store.salt, box: await encrypt(store.key, snapshot) };
      if (!store.exists) {
        const { error } = await sb.from(store.table).insert({ [store.idCol]: store.id, vault, rev: 1 });
        if (!error) { store.exists = true; store.rev = 1; store.base = clone(snapshot); return { merged }; }
        if (error.code !== '23505') fail(error, 'Synchronisation impossible : ');
        store.exists = true; // la ligne existe déjà : on passe par la fusion
      } else {
        const { data: rows, error } = await sb.from(store.table).update({ vault, rev: store.rev + 1 }).eq(store.idCol, store.id).eq('rev', store.rev).select('rev');
        fail(error, 'Synchronisation impossible : ');
        if (rows && rows.length) { store.rev = rows[0].rev; store.base = clone(snapshot); return { merged }; }
      }
      // Conflit : quelqu'un a modifié entre-temps → on fusionne et on réessaie
      const row = await fetchRow(store);
      if (!row) { store.exists = false; continue; }
      const server = await decrypt(store.key, row.vault.box);
      snapshot = merge3(store.base, snapshot, server);
      store.rev = row.rev; store.base = clone(server); merged = snapshot;
    }
    throw new Error('Synchronisation impossible (trop de modifications simultanées), réessayez.');
  }
  async function pull(store) {
    const row = await fetchRow(store);
    if (!row || row.rev === store.rev) return null;
    const data = await decrypt(store.key, row.vault.box);
    store.rev = row.rev; store.base = clone(data);
    return data;
  }

  /* ---------- Espace personnel ---------- */
  async function openPersonal(uid, password, emptyData) {
    const store = { table: 'vaults', idCol: 'user_id', id: uid, rev: 0, exists: false };
    const row = await fetchRow(store);
    if (!row) {
      store.salt = randSalt(); store.key = await deriveKey(password, store.salt);
      const d = emptyData(); await save(store, d); return { store, data: d };
    }
    store.salt = row.vault.salt; store.key = await deriveKey(password, store.salt); store.rev = row.rev; store.exists = true;
    try { const d = await decrypt(store.key, row.vault.box); store.base = clone(d); return { store, data: d }; }
    catch { const e = new Error('Vos données personnelles ont été chiffrées avec un autre mot de passe.'); e.code = 'DECRYPT'; throw e; }
  }

  return {
    merge3,
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password }); fail(error);
      return { user: data.user.email, uid: data.user.id };
    },
    openPersonal,
    async resetPersonal(uid, password, emptyData) {
      const store = { table: 'vaults', idCol: 'user_id', id: uid, salt: randSalt(), exists: true };
      store.key = await deriveKey(password, store.salt);
      const row = await fetchRow(store); store.rev = row ? row.rev : 0; store.exists = !!row;
      const d = emptyData(); store.base = null;
      const { error } = row ? await sb.from('vaults').update({ vault: { v: 3, salt: store.salt, box: await encrypt(store.key, d) }, rev: store.rev + 1 }).eq('user_id', uid) : { error: null };
      fail(error); if (row) { store.rev++; store.base = clone(d); } else await save(store, d);
      return { store, data: d };
    },
    save, pull,

    /* ----- Espaces partagés ----- */
    async listSpaces() {
      const { data, error } = await sb.from('spaces').select('id, name, owner, created_at').order('created_at'); fail(error);
      return data;
    },
    async createSpace(name, code, data) {
      const salt = randSalt(), key = await deriveKey(code, salt);
      const vault = { v: 3, salt, box: await encrypt(key, data) };
      const { data: row, error } = await sb.from('spaces').insert({ name, vault, rev: 1 }).select('id, name, owner, created_at').single(); fail(error);
      return { meta: row, store: { table: 'spaces', idCol: 'id', id: row.id, key, salt, rev: 1, base: clone(data), exists: true } };
    },
    async openSpace(id, code) {
      const { data: row, error } = await sb.from('spaces').select('vault, rev').eq('id', id).single(); fail(error);
      const key = await deriveKey(code, row.vault.salt);
      let data; try { data = await decrypt(key, row.vault.box); } catch { throw new Error('Code secret incorrect.'); }
      return { store: { table: 'spaces', idCol: 'id', id, key, salt: row.vault.salt, rev: row.rev, base: clone(data), exists: true }, data };
    },
    async renameSpace(id, name) { const { error } = await sb.from('spaces').update({ name }).eq('id', id); fail(error); },
    async deleteSpace(id) { const { error } = await sb.from('spaces').delete().eq('id', id); fail(error); },
    async members(id) { const { data, error } = await sb.from('space_members').select('user_id, email, role').eq('space_id', id); fail(error); return data; },
    async addMember(id, email) { const { error } = await sb.rpc('add_space_member', { p_space: id, p_email: email }); fail(error); },
    async removeMember(id, userId) { const { error } = await sb.from('space_members').delete().eq('space_id', id).eq('user_id', userId); fail(error); },

    /* ----- Sauvegarde / mot de passe ----- */
    async exportRecord(store) { return JSON.stringify((await fetchRow(store)).vault); },
    async importRecord(secret, text) { const rec = JSON.parse(text); return decrypt(await deriveKey(secret, rec.salt), rec.box); },
    async changePassword(store, password, data) {
      const { error } = await sb.auth.updateUser({ password }); fail(error);
      const salt = randSalt(), key = await deriveKey(password, salt);
      const { data: rows, error: e2 } = await sb.from('vaults').update({ vault: { v: 3, salt, box: await encrypt(key, data) }, rev: store.rev + 1 }).eq('user_id', store.id).select('rev'); fail(e2);
      Object.assign(store, { salt, key, rev: rows[0].rev, base: clone(data) });
    },
    /* ----- Liens reçus par email (invitation / mot de passe oublié) ----- */
    async sessionFromLink(params) {
      const { data, error } = await sb.auth.setSession({ access_token: params.get('access_token'), refresh_token: params.get('refresh_token') }); fail(error);
      return { user: data.user.email, uid: data.user.id };
    },
    async setPassword(password) { const { error } = await sb.auth.updateUser({ password }); fail(error); },
    async sendReset(email) { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }); fail(error); },
    signOut: () => sb.auth.signOut(),
  };
})();
