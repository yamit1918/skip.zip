# skip.zip

**Fill the zip. Skip city, state and maybe even country.**

A tiny, zero-dependency drop-in for any web form: when a visitor types a postal code, the city, state and country fill themselves in. No framework, no build step, no config for most forms.

```html
<script src="skip-zip.js" defer></script>
```

That's the whole install. If your form already uses standard `autocomplete` attributes (and it should), you're done.

---

## Why

Address forms are the most-abandoned part of checkout, and most of the typing is redundant: the ZIP already determines the city and state. Most devs never add the lookup because it's "one more thing". This makes it zero things.

## How it finds your fields

skip.zip looks for fields in this order, per form:

1. `data-skip="zip|city|state|country"` (explicit)
2. Standard autocomplete tokens: `postal-code`, `address-level2` (city), `address-level1` (state), `country`
3. Common `name` / `id` patterns: `zip`, `postal`, `postcode`, `city`, `town`, `state`, `province`, `country` (camelCase and snake_case both work)

```html
<form data-skip-zip>
  <input name="zip"     autocomplete="postal-code">
  <input name="city"    autocomplete="address-level2">
  <select name="state"  autocomplete="address-level1">…</select>
  <select name="country" autocomplete="country">…</select>
</form>
```

`data-skip-zip` on a `<form>` is optional. If no form has it, skip.zip attaches to every form that has a postal-code field.

## Behavior you can count on

- Waits for a complete-looking code before making any request (`9021` does nothing, `90210` does).
- Fills `<input>` values and picks matching `<option>`s in a `<select>` (by abbreviation or full name).
- Never overwrites something the visitor typed. It will replace values it filled itself when the ZIP changes.
- Fires `input` and `change` events on filled fields, so React/Vue/Angular and your own validation see the values.
- Drops stale responses if the visitor keeps typing, caches results in memory, and fails silently on network errors (the form just works like it always did).

## Options

Per form, with attributes:

| Attribute | Default | Meaning |
|---|---|---|
| `data-skip-country="CA"` | `US` | Country to assume when the form has no country value |
| `data-skip-state="name"` | `abbr` | Text-input state format: `CA` vs `California` |
| `data-skip-endpoint="/skip-zip.php?c={country}&z={zip}"` | Zippopotam.us | Where lookups go (see PHP below) |

Or in JavaScript:

```js
SkipZip.attach(document.querySelector('#checkout'), {
  country: 'US',
  stateFormat: 'abbr',
  debounce: 250,
  overwrite: false
});
```

Events (dispatched on the postal-code field, they bubble):

```js
document.addEventListener('skipzip:result', e => console.log(e.detail));
// { zip, country, countryCode, city, state, stateAbbr, places: [...] }
document.addEventListener('skipzip:notfound', () => {});
```

Some ZIP codes span several places. `places` has all of them; the first is used to fill the form.

## PHP

`php/skip-zip.php` is one file with two uses.

**As an endpoint**, so lookups stay on your server and get cached:

```html
<form data-skip-zip data-skip-endpoint="/skip-zip.php?c={country}&z={zip}">
```

The response has the same shape as the upstream API, so the JS needs no changes. Results are cached on disk (30 days for hits, 1 day for unknown codes). Set `SKIP_ZIP_ALLOW_ORIGIN` if the endpoint is called cross-origin.

**As a library**, e.g. when a form is posted with only a ZIP:

```php
require 'skip-zip.php';
$hit = skip_zip_lookup('US', $_POST['zip']);
if ($hit) {
    $city  = $hit['places'][0]['place name'];
    $state = $hit['places'][0]['state abbreviation'];
}
```

Inputs are validated (two-letter country, short alphanumeric code) before anything is sent upstream.

## Data source and privacy

By default, lookups go to the free [Zippopotam.us](https://zippopotam.us) API, which is built on GeoNames data and is provided as-is with no accuracy guarantee. Things to know:

- **The postal code the visitor types is sent to that third-party service** (from their browser, or from your server if you use the PHP endpoint). A postal code is not a full address, but if that matters for your privacy policy, use the PHP endpoint so visitors' browsers never contact a third party, or point `endpoint` at a service you run.
- Coverage varies by country. Per the upstream docs, some countries only have partial codes in the free data (for example Canada, Ireland and Malta have only the first characters). skip.zip trims Canadian and UK input to the part the free data is expected to cover. Check upstream coverage for the countries you care about.
- US results use the USPS recommended city name. One ZIP can legitimately serve several cities.
- No API key, but also no SLA. For high-traffic sites, the PHP endpoint's cache is strongly recommended.

Any service that returns the same JSON shape works as a drop-in `endpoint`.

## Try it

Live demo: https://yamit1918.github.io/skip.zip/ (once GitHub Pages is on)

Or open `index.html` in a browser and type `90210`.

## Tests

```bash
npm test      # Node 18+, no dependencies; uses the built-in test runner
php -l php/skip-zip.php
```

The JS tests run against a fake DOM and mocked responses in the upstream's documented shape.

## Ideas for contributors

- React / Vue / Svelte wrappers
- WordPress and WooCommerce plugin
- Postal-code format validation for more countries
- Alternative data providers behind the same interface
- Address-line autocomplete (a different, larger problem than ZIP lookup)

## License

MIT. Use it, ship it, fork it.
