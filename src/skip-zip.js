/*!
 * skip.zip — type a ZIP / postal code, skip the rest of the address.
 * MIT License. Zero dependencies. One file.
 *
 * Drop it on any page with a web form:
 *   <script src="skip-zip.js" defer></script>
 *
 * It finds the postal-code, city, state and country fields on its own
 * (via standard autocomplete="" attributes, data-skip="" attributes, or
 * common name/id patterns) and fills them when a valid code is typed.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var api = factory();
    root.SkipZip = api;
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { api.auto(); });
      } else {
        api.auto();
      }
    }
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    // Where lookups go. Use your own server (see php/skip-zip.php) by setting
    // endpoint to e.g. "/skip-zip.php?c={country}&z={zip}".
    endpoint: 'https://api.zippopotam.us/{country}/{zip}',
    country: 'US',          // used when the form has no country field value
    stateFormat: 'abbr',    // 'abbr' (CA) or 'name' (California) for text inputs
    debounce: 250,          // ms to wait after typing stops
    overwrite: false        // true = replace values the visitor typed themselves
  };

  // Countries the default (Zippopotam.us / GeoNames) data covers.
  var SUPPORTED = ('AD AR AS AT AU BD BE BG BR CA CH CZ DE DK DO ES FI FO FR GB GF GG GL GP GT GU ' +
    'HR HU IE IM IN IS IT JE JP LI LK LT LU LV MC MD MH MK MP MQ MT MX MY NL NO NZ PH PK PL PM PR ' +
    'PT RE RO RU SE SI SJ SK SM TH TR UA US VA VI YT ZA').split(' ');

  // Cheap client-side shape checks so we don't fire requests for half-typed codes.
  var FORMATS = {
    US: /^\d{5}$/, CA: /^[A-Za-z]\d[A-Za-z]$/, GB: /^[A-Za-z]{1,2}\d[A-Za-z\d]?$/,
    DE: /^\d{5}$/, FR: /^\d{5}$/, ES: /^\d{5}$/, IT: /^\d{5}$/, MX: /^\d{5}$/,
    AU: /^\d{4}$/, NL: /^\d{4}$/, BE: /^\d{4}$/, AT: /^\d{4}$/, CH: /^\d{4}$/,
    DK: /^\d{4}$/, NO: /^\d{4}$/, NZ: /^\d{4}$/, PT: /^\d{4}$/, SE: /^\d{3} ?\d{2}$/,
    JP: /^\d{3}-?\d{4}$/, BR: /^\d{5}-?\d{3}$/, IN: /^\d{6}$/, PL: /^\d{2}-?\d{3}$/
  };

  /* ---------- pure helpers (unit tested) ---------- */

  function normalizeZip(country, raw) {
    var z = String(raw == null ? '' : raw).trim();
    country = String(country || '').toUpperCase();
    if (country === 'US') return z.slice(0, 5);          // ZIP+4 -> ZIP
    if (country === 'CA') return z.replace(/\s+/g, '').slice(0, 3).toUpperCase(); // free data = FSA only
    if (country === 'GB') return z.split(/\s+/)[0].toUpperCase();                 // outward code
    if (country === 'BR') return z.replace('-', '');
    return z.replace(/\s+/g, ' ');
  }

  function looksComplete(country, zip) {
    var fmt = FORMATS[String(country).toUpperCase()];
    return fmt ? fmt.test(zip) : zip.length >= 3;
  }

  function buildUrl(endpoint, country, zip) {
    return endpoint
      .replace('{country}', encodeURIComponent(String(country).toLowerCase()))
      .replace('{zip}', encodeURIComponent(zip));
  }

  // Turns Zippopotam-shaped JSON into a flat, friendly object.
  function parse(json) {
    if (!json || !json.places || !json.places.length) return null;
    var places = json.places.map(function (p) {
      return {
        city: p['place name'] || '',
        state: p['state'] || '',
        stateAbbr: p['state abbreviation'] || '',
        lat: p['latitude'] || '',
        lng: p['longitude'] || ''
      };
    });
    return {
      zip: json['post code'] || '',
      country: json['country'] || '',
      countryCode: (json['country abbreviation'] || '').toUpperCase(),
      places: places,
      city: places[0].city,
      state: places[0].state,
      stateAbbr: places[0].stateAbbr
    };
  }

  var cache = {};
  function lookup(country, zip, opts) {
    opts = assign({}, DEFAULTS, opts);
    var key = String(country).toUpperCase() + ':' + zip;
    if (cache[key]) return Promise.resolve(cache[key]);
    var f = opts.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!f) return Promise.reject(new Error('skip.zip: fetch is not available'));
    return f(buildUrl(opts.endpoint, country, zip)).then(function (res) {
      if (!res.ok) return null;          // 404 = unknown code
      return res.json().then(parse);
    }).then(function (result) {
      if (result) cache[key] = result;
      return result;
    });
  }

  /* ---------- field discovery ---------- */

  var ROLES = {
    zip: {
      ac: ['postal-code'],
      name: /(^|[^a-z])(zip|zipcode|postal|postcode|post_code|postalcode)([^a-z]|$)/i
    },
    city: {
      ac: ['address-level2'],
      name: /(^|[^a-z])(city|town|locality|suburb)([^a-z]|$)/i
    },
    state: {
      ac: ['address-level1'],
      name: /(^|[^a-z])(state|province|region)([^a-z]|$)/i
    },
    country: {
      ac: ['country', 'country-name'],
      name: /(^|[^a-z])(country)([^a-z]|$)/i
    }
  };

  function matchesRole(el, role) {
    var spec = ROLES[role];
    var explicit = el.getAttribute && el.getAttribute('data-skip');
    if (explicit) return explicit === role;
    var ac = (el.getAttribute && el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
    for (var i = 0; i < ac.length; i++) if (spec.ac.indexOf(ac[i]) !== -1) return true;
    // split camelCase so "shippingZip" and "billingCity" are recognised
    var label = ((el.name || '') + ' ' + (el.id || '')).replace(/([a-z])([A-Z])/g, '$1 $2');
    return spec.name.test(label);
  }

  function findFields(form) {
    var els = Array.prototype.slice.call(form.querySelectorAll('input, select'));
    var out = {};
    ['zip', 'country', 'city', 'state'].forEach(function (role) {
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.type === 'hidden' || el.type === 'submit' || el.type === 'checkbox' || el.type === 'radio') continue;
        if (Object.keys(out).some(function (k) { return out[k] === el; })) continue;
        if (matchesRole(el, role)) { out[role] = el; break; }
      }
    });
    return out;
  }

  /* ---------- filling ---------- */

  function fire(el, type) {
    var ev;
    if (typeof Event === 'function') ev = new Event(type, { bubbles: true });
    else { ev = document.createEvent('Event'); ev.initEvent(type, true, true); }
    el.dispatchEvent(ev);
  }

  function norm(s) { return String(s).trim().toLowerCase(); }

  function setSelect(el, candidates) {
    var wanted = candidates.filter(Boolean).map(norm);
    for (var i = 0; i < el.options.length; i++) {
      var o = el.options[i];
      if (wanted.indexOf(norm(o.value)) !== -1 || wanted.indexOf(norm(o.text)) !== -1) {
        el.value = o.value;
        return true;
      }
    }
    return false;
  }

  function setValue(el, candidates, textValue, overwrite) {
    if (!el) return false;
    var typedByUser = el.value && el.getAttribute('data-skip-filled') !== el.value;
    if (typedByUser && !overwrite) return false;
    var ok;
    if (el.tagName === 'SELECT') {
      ok = setSelect(el, candidates);
    } else {
      el.value = textValue;
      ok = true;
    }
    if (ok) {
      el.setAttribute('data-skip-filled', el.value);
      fire(el, 'input');
      fire(el, 'change');
    }
    return ok;
  }

  function fill(fields, result, opts) {
    opts = assign({}, DEFAULTS, opts);
    var stateText = opts.stateFormat === 'name' ? result.state : (result.stateAbbr || result.state);
    setValue(fields.city, [result.city], result.city, opts.overwrite);
    setValue(fields.state, [result.stateAbbr, result.state], stateText, opts.overwrite);
    if (fields.country) {
      setValue(fields.country, [result.countryCode, result.country], result.countryCode, opts.overwrite);
    }
  }

  /* ---------- country resolution ---------- */

  var nameToCode = null;
  function countryCodeFrom(value) {
    var v = String(value || '').trim();
    if (!v) return '';
    if (/^[A-Za-z]{2}$/.test(v)) return v.toUpperCase();
    if (!nameToCode) {
      nameToCode = {};
      try {
        var dn = new Intl.DisplayNames(['en'], { type: 'region' });
        SUPPORTED.forEach(function (c) { nameToCode[norm(dn.of(c))] = c; });
        nameToCode['usa'] = 'US'; nameToCode['uk'] = 'GB'; nameToCode['england'] = 'GB';
      } catch (e) { /* old browser: two-letter codes still work */ }
    }
    return nameToCode[norm(v)] || '';
  }

  /* ---------- wiring ---------- */

  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }

  function readOptions(form, base) {
    var o = assign({}, DEFAULTS, base);
    var d = form.getAttribute ? form : null;
    if (d) {
      if (d.getAttribute('data-skip-country')) o.country = d.getAttribute('data-skip-country');
      if (d.getAttribute('data-skip-endpoint')) o.endpoint = d.getAttribute('data-skip-endpoint');
      if (d.getAttribute('data-skip-state')) o.stateFormat = d.getAttribute('data-skip-state');
    }
    return o;
  }

  function attach(form, options) {
    var opts = readOptions(form, options);
    var fields = findFields(form);
    if (!fields.zip) return null;

    var timer = null;
    var seq = 0;

    function run() {
      var country = countryCodeFrom(fields.country && fields.country.value) || String(opts.country).toUpperCase();
      var zip = normalizeZip(country, fields.zip.value);
      if (!zip || !looksComplete(country, zip)) return;
      var mine = ++seq;
      lookup(country, zip, opts).then(function (result) {
        if (mine !== seq) return;                       // a newer request superseded this one
        if (!result) { fire(fields.zip, 'skipzip:notfound'); return; }
        if (!result.countryCode) result.countryCode = country;
        fill(fields, result, opts);
        var ev = typeof CustomEvent === 'function'
          ? new CustomEvent('skipzip:result', { bubbles: true, detail: result })
          : null;
        if (ev) fields.zip.dispatchEvent(ev);
      }).catch(function () { /* network failure: stay out of the visitor's way */ });
    }

    function onInput() {
      clearTimeout(timer);
      timer = setTimeout(run, opts.debounce);
    }

    fields.zip.addEventListener('input', onInput);
    if (fields.country) fields.country.addEventListener('change', onInput);
    return { fields: fields, run: run, destroy: function () {
      fields.zip.removeEventListener('input', onInput);
      if (fields.country) fields.country.removeEventListener('change', onInput);
    } };
  }

  // Attach to every <form> on the page (or only forms marked data-skip-zip).
  function auto(options) {
    var forms = document.querySelectorAll('form');
    var marked = document.querySelectorAll('form[data-skip-zip]');
    var list = marked.length ? marked : forms;
    var handles = [];
    for (var i = 0; i < list.length; i++) {
      var h = attach(list[i], options);
      if (h) handles.push(h);
    }
    return handles;
  }

  return {
    auto: auto, attach: attach, lookup: lookup, fill: fill, findFields: findFields,
    normalizeZip: normalizeZip, looksComplete: looksComplete, buildUrl: buildUrl,
    parse: parse, countryCodeFrom: countryCodeFrom, SUPPORTED: SUPPORTED,
    _clearCache: function () { cache = {}; }
  };
});
