// Search logic only. No page code here, so it can be tested on its own.
(function (root) {
  const MAX_QUERY = 120;
  const LEGAL = new Set(['private', 'pvt', 'limited', 'ltd', 'llp']);

  function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = rows.shift();
    return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
  }

  // "Bluepeak Infra (India) Pvt. Ltd." -> ["bluepeak", "infra", "india"]
  function words(text) {
    const all = text.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    const core = all.filter(w => !LEGAL.has(w));
    return core.length ? core : all;
  }

  // Edit distance where swapping two neighbouring letters counts as one mistake.
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  const allowed = w => (w.length <= 3 ? 0 : w.length <= 7 ? 1 : 2);

  // How badly one typed word matches one name word. null = no match.
  function wordCost(q, w) {
    if (q === w) return 0;
    if (w.startsWith(q)) return 0.5;               // still typing
    const max = allowed(q);
    if (!max) return null;
    let best = distance(q, w);
    if (q.length >= 4 && w.length > q.length)      // typo in a half-typed word
      best = Math.min(best, distance(q, w.slice(0, q.length)) + 0.5);
    return best <= max ? 1 + best : null;
  }

  // Compare the typed words with one name. Returns { tier, cost } or null.
  // tier 0 = exact name, 1 = all words found, 2 = close (spelling differs)
  function matchName(q, name) {
    const qJoined = q.join(''), joined = name.join('');
    if (qJoined === joined) return { tier: 0, cost: 0 };

    const used = new Set();
    let cost = 0, found = true;
    for (const qw of q) {
      let best = null, at = -1;
      name.forEach((w, i) => {
        if (used.has(i)) return;
        const c = wordCost(qw, w);
        if (c !== null && (best === null || c < best)) { best = c; at = i; }
      });
      if (best === null) { found = false; break; }
      used.add(at);
      cost += best;
    }
    if (found) {
      const extra = name.length - used.size;       // shorter names rank higher
      return { tier: cost >= 1 ? 2 : 1, cost: cost + extra * 0.1 };
    }

    // Spaces missing or added: "blue peak infra", "bluepeakinfra"
    if (qJoined.length < 5) return null;
    if (joined.startsWith(qJoined)) return { tier: 1, cost: 1 };
    const d = distance(qJoined, joined.slice(0, qJoined.length));
    return d <= allowed(qJoined) ? { tier: 2, cost: 1 + d } : null;
  }

  function looksLikeNumber(query) {
    const s = query.replace(/[\s\-./]/g, '').toUpperCase();
    return /^[A-Z0-9]{5,25}$/.test(s) && (s.match(/\d/g) || []).length >= 4 ? s : null;
  }

  function matchNumber(typed, number) {
    if (typed === number) return { tier: 0, cost: 0 };
    if (number.includes(typed)) return { tier: 1, cost: 1 };
    if (typed.length < 18) return null;            // only near-complete numbers get typo help
    const d = distance(typed, number);
    return d <= 2 ? { tier: 2, cost: d } : null;
  }

  function buildIndex(companies) {
    return companies.map(c => ({ c, name: words(c.name), old: c.old_name ? words(c.old_name) : null }));
  }

  function order(a, b) {
    return a.tier - b.tier
      || (a.via === 'old') - (b.via === 'old')     // current name before old name
      || a.cost - b.cost
      || (b.c.status === 'Active') - (a.c.status === 'Active')
      || a.c.name.localeCompare(b.c.name)
      || a.c.incorporated.localeCompare(b.c.incorporated);
  }

  function search(index, query, filters = {}) {
    const text = (query || '').slice(0, MAX_QUERY).trim();
    const q = words(text);
    const number = looksLikeNumber(text);
    let hits = [];

    if (!text) hits = index.map(e => ({ c: e.c, tier: 1, cost: 0, via: 'name' }));
    else if (q.length) {
      for (const e of index) {
        let best = null;
        const offer = (m, via) => { if (m && (!best || order({ ...m, via, c: e.c }, best) < 0)) best = { ...m, via, c: e.c }; };
        if (number) offer(matchNumber(number, e.c.company_number), 'number');
        else {
          offer(matchName(q, e.name), 'name');
          if (e.old) offer(matchName(q, e.old), 'old');
        }
        if (best) hits.push(best);
      }
    }

    // If something matches properly, do not mix in look-alikes.
    if (hits.some(h => h.tier < 2)) hits = hits.filter(h => h.tier < 2);
    hits.sort(order);

    const results = hits.filter(h =>
      (!filters.state || h.c.state === filters.state) &&
      (!filters.status || h.c.status === filters.status));

    return {
      results,
      closeOnly: results.length > 0 && results[0].tier === 2,
      hiddenByFilters: hits.length - results.length,
      isNumber: !!number,
    };
  }

  const api = { parseCSV, buildIndex, search, MAX_QUERY };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CompanySearch = api;
})(this);
