'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Z = require('../src/skip-zip.js');

// Shape documented by the upstream API (Zippopotam.us)
const BEVERLY_HILLS = {
  'post code': '90210',
  country: 'United States',
  'country abbreviation': 'US',
  places: [{
    'place name': 'Beverly Hills',
    longitude: '-118.4065',
    state: 'California',
    'state abbreviation': 'CA',
    latitude: '34.0901'
  }]
};

function mockFetch(table) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    const body = table[url];
    return body
      ? { ok: true, status: 200, json: async () => body }
      : { ok: false, status: 404, json: async () => ({}) };
  };
  f.calls = calls;
  return f;
}

// Minimal fake DOM element, enough for skip.zip.
function el(tag, attrs = {}, value = '', options = null) {
  const listeners = {};
  const attributes = Object.assign({}, attrs);
  const node = {
    tagName: tag.toUpperCase(),
    type: attrs.type || (tag === 'select' ? 'select-one' : 'text'),
    name: attrs.name || '',
    id: attrs.id || '',
    value,
    options: options ? options.map(([v, t]) => ({ value: v, text: t })) : [],
    events: [],
    getAttribute: (k) => (k in attributes ? attributes[k] : null),
    setAttribute: (k, v) => { attributes[k] = String(v); },
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener: (t, fn) => { listeners[t] = (listeners[t] || []).filter((x) => x !== fn); },
    dispatchEvent: (ev) => { node.events.push(ev.type); (listeners[ev.type] || []).forEach((fn) => fn(ev)); return true; }
  };
  return node;
}
const form = (...els) => ({ getAttribute: () => null, querySelectorAll: () => els });
const US_STATES = [['', 'Select'], ['CA', 'California'], ['TX', 'Texas']];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('normalizeZip', () => {
  assert.equal(Z.normalizeZip('US', ' 90210-1234 '), '90210');
  assert.equal(Z.normalizeZip('CA', 'k1a 0b1'), 'K1A');
  assert.equal(Z.normalizeZip('GB', 'sw1a 1aa'), 'SW1A');
  assert.equal(Z.normalizeZip('BR', '01310-100'), '01310100');
  assert.equal(Z.normalizeZip('DE', ' 10115 '), '10115');
});

test('looksComplete waits for a full code', () => {
  assert.equal(Z.looksComplete('US', '9021'), false);
  assert.equal(Z.looksComplete('US', '90210'), true);
  assert.equal(Z.looksComplete('US', '9021a'), false);
  assert.equal(Z.looksComplete('CA', 'K1A'), true);
});

test('buildUrl', () => {
  assert.equal(Z.buildUrl('https://x.test/{country}/{zip}', 'US', '90210'), 'https://x.test/us/90210');
  assert.equal(Z.buildUrl('/skip-zip.php?c={country}&z={zip}', 'GB', 'SW1A'), '/skip-zip.php?c=gb&z=SW1A');
});

test('parse flattens the upstream shape; empty/invalid -> null', () => {
  const r = Z.parse(BEVERLY_HILLS);
  assert.equal(r.city, 'Beverly Hills');
  assert.equal(r.stateAbbr, 'CA');
  assert.equal(r.state, 'California');
  assert.equal(r.countryCode, 'US');
  assert.equal(Z.parse({}), null);
  assert.equal(Z.parse(null), null);
});

test('lookup: found, not found, and cached', async () => {
  Z._clearCache();
  const f = mockFetch({ 'https://api.zippopotam.us/us/90210': BEVERLY_HILLS });
  const hit = await Z.lookup('US', '90210', { fetch: f });
  assert.equal(hit.city, 'Beverly Hills');
  await Z.lookup('US', '90210', { fetch: f });
  assert.equal(f.calls.length, 1, 'second call served from cache');
  assert.equal(await Z.lookup('US', '00000', { fetch: f }), null);
});

test('findFields: autocomplete attributes', () => {
  const zip = el('input', { autocomplete: 'postal-code' });
  const city = el('input', { autocomplete: 'address-level2' });
  const state = el('select', { autocomplete: 'address-level1' }, '', US_STATES);
  const country = el('select', { autocomplete: 'country' }, '', [['US', 'United States']]);
  const f = Z.findFields(form(zip, city, state, country));
  assert.equal(f.zip, zip); assert.equal(f.city, city);
  assert.equal(f.state, state); assert.equal(f.country, country);
});

test('findFields: name/id heuristics incl. camelCase and snake_case', () => {
  const zip = el('input', { name: 'shippingZip' });
  const city = el('input', { name: 'billing_city' });
  const state = el('input', { id: 'state' });
  const f = Z.findFields(form(zip, city, state));
  assert.equal(f.zip, zip); assert.equal(f.city, city); assert.equal(f.state, state);
});

test('findFields: data-skip wins and ignores hidden inputs', () => {
  const hidden = el('input', { type: 'hidden', name: 'zip' });
  const zip = el('input', { name: 'weird_name', 'data-skip': 'zip' });
  const f = Z.findFields(form(hidden, zip));
  assert.equal(f.zip, zip);
});

test('fill: text inputs, select by abbreviation, events fire', () => {
  const city = el('input');
  const state = el('select', {}, '', US_STATES);
  const country = el('select', {}, '', [['', 'Select'], ['US', 'United States']]);
  Z.fill({ city, state, country }, Z.parse(BEVERLY_HILLS));
  assert.equal(city.value, 'Beverly Hills');
  assert.equal(state.value, 'CA');
  assert.equal(country.value, 'US');
  assert.deepEqual(city.events, ['input', 'change']);
});

test('fill: text state respects stateFormat', () => {
  const state = el('input');
  Z.fill({ state }, Z.parse(BEVERLY_HILLS), { stateFormat: 'name' });
  assert.equal(state.value, 'California');
});

test('fill: never clobbers what the visitor typed, but updates its own fills', () => {
  const city = el('input', {}, 'My Typed Town');
  Z.fill({ city }, Z.parse(BEVERLY_HILLS));
  assert.equal(city.value, 'My Typed Town');

  const city2 = el('input');
  Z.fill({ city: city2 }, Z.parse(BEVERLY_HILLS));
  assert.equal(city2.value, 'Beverly Hills');
  const next = Z.parse({ 'post code': '10001', country: 'United States', 'country abbreviation': 'US',
    places: [{ 'place name': 'New York', state: 'New York', 'state abbreviation': 'NY' }] });
  Z.fill({ city: city2 }, next);
  assert.equal(city2.value, 'New York', 'auto-filled values are replaced when ZIP changes');
});

test('countryCodeFrom accepts codes and English names', () => {
  assert.equal(Z.countryCodeFrom('us'), 'US');
  assert.equal(Z.countryCodeFrom('United States'), 'US');
  assert.equal(Z.countryCodeFrom('Germany'), 'DE');
  assert.equal(Z.countryCodeFrom(''), '');
});

test('attach: typing a ZIP fills the form end to end', async () => {
  Z._clearCache();
  const zip = el('input', { autocomplete: 'postal-code' });
  const city = el('input', { autocomplete: 'address-level2' });
  const state = el('select', { autocomplete: 'address-level1' }, '', US_STATES);
  const country = el('select', { autocomplete: 'country' }, '', [['', 'Select'], ['US', 'United States']]);
  const f = mockFetch({ 'https://api.zippopotam.us/us/90210': BEVERLY_HILLS });
  const h = Z.attach(form(zip, city, state, country), { fetch: f, debounce: 0 });

  zip.value = '9021';                       // incomplete: no request
  zip.dispatchEvent(new Event('input'));
  await sleep(20);
  assert.equal(f.calls.length, 0);

  zip.value = '90210';
  zip.dispatchEvent(new Event('input'));
  await sleep(30);
  assert.equal(city.value, 'Beverly Hills');
  assert.equal(state.value, 'CA');
  assert.equal(country.value, 'US');
  h.destroy();
});

test('attach: stale responses are dropped', async () => {
  Z._clearCache();
  const zip = el('input', { autocomplete: 'postal-code' });
  const city = el('input', { autocomplete: 'address-level2' });
  const slowThenFast = async (url) => {
    if (url.endsWith('/us/90210')) await sleep(40);   // first request is slow
    const body = url.endsWith('/us/90210') ? BEVERLY_HILLS : {
      'post code': '10001', country: 'United States', 'country abbreviation': 'US',
      places: [{ 'place name': 'New York', state: 'New York', 'state abbreviation': 'NY' }] };
    return { ok: true, status: 200, json: async () => body };
  };
  Z.attach(form(zip, city), { fetch: slowThenFast, debounce: 0 });
  zip.value = '90210'; zip.dispatchEvent(new Event('input'));
  await sleep(5);
  zip.value = '10001'; zip.dispatchEvent(new Event('input'));
  await sleep(100);
  assert.equal(city.value, 'New York');
});
