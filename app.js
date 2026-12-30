// Page code: reads the inputs, asks search.js for results, draws them.
(async function () {
  const { parseCSV, buildIndex, search, MAX_QUERY } = window.CompanySearch;
  const $ = id => document.getElementById(id);
  const box = $('q'), state = $('state'), status = $('status');
  const PAGE = 20;
  let index, shown = PAGE, twins = {};

  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids);                              // strings are added as text, never as HTML
    return n;
  };
  const button = (label, onclick, cls = 'link') => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = onclick;
    return b;
  };
  const key = name => name.toLowerCase().replace(/\b(private|limited|pvt|ltd)\b|[^a-z0-9]/g, '');
  const date = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const money = v => {
    const n = Number(v);
    const f = x => x.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    return n >= 1e7 ? `₹${f(n / 1e7)} crore` : n >= 1e5 ? `₹${f(n / 1e5)} lakh` : `₹${f(n)}`;
  };

  async function copy(text, b) {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; }
    catch { b.textContent = 'Select the number to copy'; }
    setTimeout(() => (b.textContent = 'Copy'), 1800);
  }

  function card(hit) {
    const c = hit.c;
    const badge = el('span', 'status', c.status);
    badge.dataset.s = c.status;
    const li = el('li', '', el('div', 'top', el('h2', '', c.name), badge));
    if (c.old_name) li.append(el('p', hit.via === 'old' ? 'old hit' : 'old',
      (hit.via === 'old' ? 'Matched old name: ' : 'Formerly ') + c.old_name));
    const facts = el('dl');
    for (const [k, v] of [['State', c.state], ['Incorporated', date(c.incorporated)], ['Paid-up capital', money(c.paid_up_capital_inr)]])
      facts.append(el('div', '', el('dt', '', k), el('dd', '', v)));
    const b = button('Copy', () => copy(c.company_number, b), 'copy');
    b.setAttribute('aria-label', 'Copy company number ' + c.company_number);
    const bottom = el('div', 'bottom', el('span', 'num', c.company_number), b);
    const same = twins[key(c.name)];
    if (same > 1) bottom.append(el('span', 'twin', `${same} companies have this or a near-identical name. Check state, date and number.`));
    li.append(facts, bottom);
    return li;
  }

  function reset() { state.value = status.value = ''; update(); }

  function notice(title, tips, actions = []) {
    const n = $('notice');
    n.hidden = false;
    n.replaceChildren(el('p', '', el('strong', '', title)));
    if (tips.length) n.append(el('ul', '', ...tips.map(t => el('li', '', t))));
    actions.forEach(a => n.append(a, ' '));
  }

  function update(keepPage) {
    if (!keepPage) shown = PAGE;
    const q = box.value.trim();
    const out = search(index, q, { state: state.value, status: status.value });
    const n = out.results.length;
    const filtered = state.value || status.value;

    $('reset').hidden = !filtered;
    $('limit').hidden = box.value.length < MAX_QUERY;
    $('notice').hidden = true;
    $('summary').textContent = !q
      ? `${n} companies${filtered ? ' match these filters' : '. Start typing to search'}`
      : `${n} ${n === 1 ? 'result' : 'results'}${out.hiddenByFilters ? `, ${out.hiddenByFilters} more hidden by filters` : ''}`;

    if (!n && out.hiddenByFilters) {
      notice(`Nothing matches with these filters, but ${out.hiddenByFilters} ${out.hiddenByFilters === 1 ? 'company does' : 'companies do'} without them.`, [], [button('Clear filters', reset)]);
    } else if (!n && /^(\W|private|pvt|limited|ltd|llp)+$/i.test(q)) {
      notice('Type part of the company’s own name.', ['Words like “Private Limited” are in almost every name.']);
    } else if (!n) {
      notice(`No company matches “${q}”.`, out.isNumber
        ? ['Check the number. It has 21 characters.', 'Part of the number works too, such as the last 6 digits.', 'Or search by name instead.']
        : ['Try one or two words of the name, without “Private Limited”.', 'The company may have been renamed. Try an older name.', 'If you have the company number, search for that.'],
        [button('Clear search', () => { box.value = ''; update(); box.focus(); })]
          .concat(filtered ? [button('Clear filters', reset)] : []));
    } else if (out.closeOnly) {
      notice(`No exact match for “${q}”. These are the closest.`, []);
    }

    $('results').replaceChildren(...out.results.slice(0, shown).map(card));
    $('more').hidden = n <= shown;

    // Keep the search in the address bar, so it can be shared or reloaded.
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (state.value) p.set('state', state.value);
    if (status.value) p.set('status', status.value);
    history.replaceState(null, '', p.size ? `?${p}` : location.pathname);
  }

  function fromAddress() {
    const p = new URLSearchParams(location.search);
    box.value = (p.get('q') || '').slice(0, MAX_QUERY);
    for (const [s, k] of [[state, 'state'], [status, 'status']]) {
      s.value = p.get(k) || '';
      if (s.selectedIndex < 0) s.value = '';
    }
  }

  $('form').onsubmit = e => { e.preventDefault(); if (index) { update(); box.blur(); } };

  try {
    const res = await fetch('data/companies.csv');
    if (!res.ok) throw new Error(res.status);
    const companies = parseCSV(await res.text());
    index = buildIndex(companies);
    for (const c of companies) twins[key(c.name)] = (twins[key(c.name)] || 0) + 1;
    for (const [select, field] of [[state, 'state'], [status, 'status']])
      for (const v of [...new Set(companies.map(c => c[field]))].sort()) select.add(new Option(v));
  } catch {
    $('summary').textContent = '';
    notice('The company list did not load.', ['Check your internet connection.'], [button('Reload page', () => location.reload())]);
    return;
  }

  let timer;
  box.oninput = () => { clearTimeout(timer); timer = setTimeout(update, 120); };
  state.onchange = status.onchange = () => update();
  $('reset').onclick = reset;
  $('more').onclick = () => { shown += PAGE; update(true); };
  fromAddress();
  update();
})();
