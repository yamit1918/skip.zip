<?php
/**
 * skip.zip — PHP side. MIT License.
 *
 * Two ways to use this one file:
 *
 * 1) As a tiny JSON endpoint your forms call (keeps lookups on your own
 *    server, adds caching, avoids third-party calls from your visitors' browsers):
 *
 *      GET /skip-zip.php?c=us&z=90210
 *
 *    and point the JS at it:
 *
 *      <form data-skip-zip data-skip-endpoint="/skip-zip.php?c={country}&z={zip}">
 *
 *    The response has the same shape as the upstream API, so the JS needs no changes.
 *
 * 2) As a library, e.g. in server-side validation or when a form was posted
 *    with only a ZIP:
 *
 *      require 'skip-zip.php';
 *      $hit = skip_zip_lookup('US', $_POST['zip']);
 *      if ($hit) { $city = $hit['places'][0]['place name']; }
 */

if (!defined('SKIP_ZIP_UPSTREAM'))     define('SKIP_ZIP_UPSTREAM', 'https://api.zippopotam.us/%s/%s');
if (!defined('SKIP_ZIP_CACHE_DIR'))    define('SKIP_ZIP_CACHE_DIR', sys_get_temp_dir() . '/skip-zip-cache');
if (!defined('SKIP_ZIP_CACHE_TTL'))    define('SKIP_ZIP_CACHE_TTL', 60 * 60 * 24 * 30);  // found codes: 30 days
if (!defined('SKIP_ZIP_MISS_TTL'))     define('SKIP_ZIP_MISS_TTL', 60 * 60 * 24);        // unknown codes: 1 day
if (!defined('SKIP_ZIP_TIMEOUT'))      define('SKIP_ZIP_TIMEOUT', 4);                    // seconds
if (!defined('SKIP_ZIP_ALLOW_ORIGIN')) define('SKIP_ZIP_ALLOW_ORIGIN', '');              // e.g. 'https://example.com' for cross-origin use

/**
 * Look up a postal code. Returns the decoded upstream array
 * (keys: "post code", "country", "country abbreviation", "places"[]) or null.
 */
function skip_zip_lookup($country, $zip)
{
    $country = strtolower(trim((string) $country));
    $zip     = trim((string) $zip);

    if (!preg_match('/^[a-z]{2}$/', $country)) return null;
    if (!preg_match('/^[A-Za-z0-9][A-Za-z0-9 \-]{1,9}$/', $zip)) return null;

    $key  = sha1($country . '|' . strtoupper($zip));
    $file = rtrim(SKIP_ZIP_CACHE_DIR, '/') . '/' . $key . '.json';

    $cached = skip_zip_cache_read($file);
    if ($cached !== false) return $cached ?: null;   // [] = cached miss

    $url  = sprintf(SKIP_ZIP_UPSTREAM, rawurlencode($country), rawurlencode($zip));
    $resp = skip_zip_http_get($url);

    if ($resp === null) return null;                 // network problem: don't cache
    if ($resp['status'] === 404) {
        skip_zip_cache_write($file, []);             // remember the miss
        return null;
    }
    if ($resp['status'] !== 200) return null;

    $data = json_decode($resp['body'], true);
    if (!is_array($data) || empty($data['places'])) return null;

    skip_zip_cache_write($file, $data);
    return $data;
}

function skip_zip_cache_read($file)
{
    if (!is_file($file)) return false;
    $raw = @file_get_contents($file);
    if ($raw === false) return false;
    $data = json_decode($raw, true);
    if (!is_array($data)) return false;
    $ttl = empty($data) ? SKIP_ZIP_MISS_TTL : SKIP_ZIP_CACHE_TTL;
    if (time() - (int) @filemtime($file) > $ttl) return false;
    return $data;
}

function skip_zip_cache_write($file, array $data)
{
    $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) return;
    $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, json_encode($data), LOCK_EX) !== false) {
        @rename($tmp, $file);
    }
}

function skip_zip_http_get($url)
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => SKIP_ZIP_TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => SKIP_ZIP_TIMEOUT,
            CURLOPT_HTTPHEADER     => ['Accept: application/json'],
            CURLOPT_USERAGENT      => 'skip.zip/1.0',
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return $body === false ? null : ['status' => $code, 'body' => (string) $body];
    }

    $ctx = stream_context_create(['http' => [
        'timeout'       => SKIP_ZIP_TIMEOUT,
        'ignore_errors' => true,
        'header'        => "Accept: application/json\r\nUser-Agent: skip.zip/1.0\r\n",
    ]]);
    $body = @file_get_contents($url, false, $ctx);
    if ($body === false) return null;
    $code = 0;
    if (!empty($http_response_header[0]) && preg_match('#\s(\d{3})\s#', $http_response_header[0], $m)) {
        $code = (int) $m[1];
    }
    return ['status' => $code, 'body' => $body];
}

/* ---- endpoint mode: only runs when this file itself is requested ---- */
if (PHP_SAPI !== 'cli'
    && isset($_SERVER['SCRIPT_FILENAME'])
    && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {

    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    if (SKIP_ZIP_ALLOW_ORIGIN !== '') {
        header('Access-Control-Allow-Origin: ' . SKIP_ZIP_ALLOW_ORIGIN);
    }

    $hit = skip_zip_lookup($_GET['c'] ?? 'us', $_GET['z'] ?? '');
    if ($hit === null) {
        http_response_code(404);
        echo '{}';
    } else {
        header('Cache-Control: public, max-age=86400');
        echo json_encode($hit);
    }
}
