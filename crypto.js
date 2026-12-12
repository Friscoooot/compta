// Chiffrement côté navigateur : PBKDF2 (SHA-256, 250 000 itérations) -> clé AES-GCM 256 bits.
// Chaque utilisateur a son propre sel ; les données ne sont stockées que chiffrées.
const Vault = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 250000;
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveKey(password, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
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
  const storeKey = u => 'compta:user:' + u.toLowerCase();

  return {
    exists: u => !!localStorage.getItem(storeKey(u)),
    async create(user, password, data) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(password, salt);
      const rec = { v: 1, user, salt: b64(salt), box: await encrypt(key, data) };
      localStorage.setItem(storeKey(user), JSON.stringify(rec));
      return { user, key, salt: rec.salt };
    },
    async open(user, password) {
      const raw = localStorage.getItem(storeKey(user));
      if (!raw) throw new Error('Identifiant ou mot de passe incorrect.');
      const rec = JSON.parse(raw);
      const key = await deriveKey(password, unb64(rec.salt));
      try { return { session: { user: rec.user, key, salt: rec.salt }, data: await decrypt(key, rec.box) }; }
      catch { throw new Error('Identifiant ou mot de passe incorrect.'); }
    },
    async save(session, data) {
      const rec = { v: 1, user: session.user, salt: session.salt, box: await encrypt(session.key, data) };
      localStorage.setItem(storeKey(session.user), JSON.stringify(rec));
    },
    exportRecord: user => localStorage.getItem(storeKey(user)),
    async importRecord(session, password, text) {
      const rec = JSON.parse(text);
      const key = await deriveKey(password, unb64(rec.salt));
      const data = await decrypt(key, rec.box); // lève une erreur si mauvais mot de passe
      return data;
    },
    remove: user => localStorage.removeItem(storeKey(user)),
  };
})();
