// Synchronisation en ligne (Supabase) + chiffrement de bout en bout.
// - Connexion : Supabase Auth (email + mot de passe).
// - Données : chiffrées dans le navigateur (AES-256-GCM, clé dérivée du mot de passe par PBKDF2)
//   puis stockées dans la table `vaults`. Supabase ne voit jamais les données en clair.
const SUPABASE_URL = 'https://tzubjxfswhqnlswvxwke.supabase.co';
const SUPABASE_KEY = 'sb_publishable_3y1Qswwa1LHkWDx5wW5J8A_hUpefyWh'; // clé publique « publishable » : prévue pour être dans le navigateur

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

const Vault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 250000;
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveKey(password, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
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
    : /not confirmed/i.test(m) ? "Email pas encore confirmé : cliquez sur le lien reçu par email."
    : /already registered|already exists/i.test(m) ? 'Un compte existe déjà avec cet email.'
    : /password/i.test(m) && /least|short|weak/i.test(m) ? 'Mot de passe trop faible (6 caractères minimum).'
    : /signups? not allowed|disabled/i.test(m) ? 'Les inscriptions sont fermées.'
    : m;

  async function fetchRow(uid) {
    const { data, error } = await sb.from('vaults').select('vault, updated_at').eq('user_id', uid).maybeSingle();
    if (error) throw new Error('Erreur serveur : ' + error.message);
    return data;
  }
  async function writeRow(session, data) {
    const rec = { v: 2, user: session.user, salt: session.salt, box: await encrypt(session.key, data) };
    const { data: row, error } = await sb.from('vaults')
      .upsert({ user_id: session.uid, vault: rec, updated_at: new Date().toISOString() })
      .select('updated_at').single();
    if (error) throw new Error('Synchronisation impossible : ' + error.message);
    session.updatedAt = row.updated_at;
    return rec;
  }
  async function newSession(user, uid, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { user, uid, salt: b64(salt), key: await deriveKey(password, salt) };
  }

  return {
    async create(email, password, data) {
      const { data: r, error } = await sb.auth.signUp({ email, password });
      if (error) throw new Error(frErr(error.message));
      if (!r.session) throw new Error('Compte créé : confirmez votre email (lien reçu), puis connectez-vous.');
      const session = await newSession(email, r.user.id, password);
      await writeRow(session, data);
      return session;
    },
    async open(email, password, emptyData) {
      const { data: r, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(frErr(error.message));
      const row = await fetchRow(r.user.id);
      if (!row) { const s = await newSession(email, r.user.id, password); const d = emptyData(); await writeRow(s, d); return { session: s, data: d }; }
      const rec = row.vault;
      const key = await deriveKey(password, unb64(rec.salt));
      try {
        return { session: { user: email, uid: r.user.id, key, salt: rec.salt, updatedAt: row.updated_at }, data: await decrypt(key, rec.box) };
      } catch { throw new Error('Impossible de déchiffrer les données avec ce mot de passe.'); }
    },
    save: writeRow,
    // Renvoie les données si une version plus récente existe sur le serveur (modifiée depuis un autre appareil).
    async pullIfNewer(session) {
      const row = await fetchRow(session.uid);
      if (!row || row.updated_at === session.updatedAt) return null;
      const data = await decrypt(session.key, row.vault.box);
      session.updatedAt = row.updated_at;
      return data;
    },
    async exportRecord(session) { return JSON.stringify((await fetchRow(session.uid)).vault); },
    async importRecord(session, password, text) {
      const rec = JSON.parse(text);
      return decrypt(await deriveKey(password, unb64(rec.salt)), rec.box);
    },
    async changePassword(session, password, data) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw new Error(frErr(error.message));
      const s = await newSession(session.user, session.uid, password);
      await writeRow(s, data);
      return s;
    },
    signOut: () => sb.auth.signOut(),
  };
})();
