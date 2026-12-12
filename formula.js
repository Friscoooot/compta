// Moteur de calcul : évalue des formules comme « ([Revenus du mois] - [Dépenses du mois]) / [Revenus du mois] * 100 »
// sans eval(). Variables entre crochets, décimales avec , ou ., arguments séparés par ; .
// Fonctions : min, max, abs, arrondi(x; n), racine, moyenne, somme, si(cond; a; b) (cond ≠ 0 → a).
// Comparaisons : > < >= <= = <> (renvoient 1 ou 0).
const Formula = (() => {
  const FUNCS = {
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a), abs: Math.abs,
    arrondi: (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n, round: (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n,
    racine: Math.sqrt, sqrt: Math.sqrt,
    somme: (...a) => a.reduce((s, x) => s + x, 0), sum: (...a) => a.reduce((s, x) => s + x, 0),
    moyenne: (...a) => a.reduce((s, x) => s + x, 0) / a.length, avg: (...a) => a.reduce((s, x) => s + x, 0) / a.length,
    si: (c, a, b = 0) => (c ? a : b), if: (c, a, b = 0) => (c ? a : b),
  };

  function tokenize(src) {
    const t = []; let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '[') { const j = src.indexOf(']', i); if (j < 0) throw new Error('Crochet « ] » manquant'); t.push({ k: 'var', v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
      const num = /^\d+(?:[.,]\d+)?/.exec(src.slice(i));
      if (num) { t.push({ k: 'num', v: parseFloat(num[0].replace(',', '.')) }); i += num[0].length; continue; }
      const id = /^[a-zA-Zéèàù_]+/.exec(src.slice(i));
      if (id) { t.push({ k: 'id', v: id[0].toLowerCase() }); i += id[0].length; continue; }
      const op = /^(>=|<=|<>|!=|[-+*/^()%;<>=])/.exec(src.slice(i));
      if (op) { t.push({ k: 'op', v: op[0] }); i += op[0].length; continue; }
      throw new Error(`Caractère inattendu « ${c} »`);
    }
    return t;
  }

  function evaluate(src, resolve) {
    const t = tokenize(src); let p = 0;
    const peek = v => t[p] && t[p].k === 'op' && t[p].v === v;
    const eat = v => { if (!peek(v)) throw new Error(`« ${v} » attendu`); p++; };
    function cmp() {
      let l = add();
      while (t[p] && t[p].k === 'op' && ['>', '<', '>=', '<=', '=', '<>', '!='].includes(t[p].v)) {
        const o = t[p++].v, r = add();
        l = { '>': l > r, '<': l < r, '>=': l >= r, '<=': l <= r, '=': l === r, '<>': l !== r, '!=': l !== r }[o] ? 1 : 0;
      }
      return l;
    }
    function add() { let l = mul(); while (peek('+') || peek('-')) { const o = t[p++].v, r = mul(); l = o === '+' ? l + r : l - r; } return l; }
    function mul() { let l = pow(); while (peek('*') || peek('/')) { const o = t[p++].v, r = pow(); l = o === '*' ? l * r : l / r; } return l; }
    function pow() { const b = unary(); if (peek('^')) { p++; return b ** pow(); } return b; }
    function unary() { if (peek('-')) { p++; return -unary(); } if (peek('+')) { p++; return unary(); } return post(); }
    function post() { let v = prim(); while (peek('%')) { p++; v /= 100; } return v; }
    function prim() {
      const tk = t[p++];
      if (!tk) throw new Error('Formule incomplète');
      if (tk.k === 'num') return tk.v;
      if (tk.k === 'var') { const v = resolve(tk.v); if (v === undefined) throw new Error(`Variable inconnue : [${tk.v}]`); return v; }
      if (tk.k === 'id') {
        const f = FUNCS[tk.v]; if (!f) throw new Error(`Fonction inconnue : ${tk.v}`);
        eat('('); const args = [];
        if (!peek(')')) { args.push(cmp()); while (peek(';')) { p++; args.push(cmp()); } }
        eat(')'); return f(...args);
      }
      if (tk.k === 'op' && tk.v === '(') { const v = cmp(); eat(')'); return v; }
      throw new Error(`« ${tk.v} » inattendu`);
    }
    const r = cmp();
    if (p < t.length) throw new Error(`« ${t[p].v} » inattendu`);
    return r;
  }
  return { evaluate, functions: Object.keys(FUNCS) };
})();
