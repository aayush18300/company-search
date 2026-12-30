const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../search.js');

const all = S.parseCSV(fs.readFileSync(path.join(__dirname, '../data/companies.csv'), 'utf8'));
const index = S.buildIndex(all);
const run = (q, f) => S.search(index, q, f);

test('loads 600 companies', () => assert.equal(all.length, 600));
test('spelling mistake', () => {
  const r = run('manthn logistcs');
  assert.ok(r.closeOnly);
  assert.match(r.results[0].c.name, /^Manthan Logistics/);
});
test('swapped letters and missing space', () => {
  assert.match(run('bleupeak').results[0].c.name, /^Bluepeak/);
  assert.match(run('bluepeakinfra').results[0].c.name, /^Bluepeak Infra/);
});
test('old name is found', () => {
  const r = run('everline foods');
  assert.ok(r.results.some(h => h.via === 'old' && h.c.name.startsWith('Quillon Agro')));
});
test('current name ranks above old name', () => {
  const r = run('harbourly electricals').results;
  assert.equal(r[0].via, 'name');
  assert.ok(r.some(h => h.via === 'old'));
});
test('company number: exact, lower case with spaces, part, one wrong digit', () => {
  const n = all[0].company_number;
  for (const q of [n, ' ' + n.toLowerCase().slice(0, 6) + ' ' + n.slice(6), n.slice(-6), n.slice(0, -1) + '9'])
    assert.equal(run(q).results[0].c.company_number, n, q);
});
test('filters, and how many they hide', () => {
  const r = run('manthan logistics', { state: 'Kerala' });
  assert.equal(r.results.length, 1);
  assert.ok(r.hiddenByFilters > 0);
});
test('empty shows all; junk and very long input show none', () => {
  assert.equal(run('').results.length, 600);
  for (const q of ['zzzzqqq', '!!!', 'x'.repeat(5000)]) assert.equal(run(q).results.length, 0, q.slice(0, 10));
});

// Catches a typo that would stop the page from loading at all.
test('page scripts have no syntax errors', () => {
  for (const file of ['app.js', 'search.js'])
    new (require('vm').Script)(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { filename: file });
});
