'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function inlineScriptHashes(directory, recursive = false) {
  const hashes = new Set();
  if (!fs.existsSync(directory)) return [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (recursive && entry.isDirectory()) {
      for (const hash of inlineScriptHashes(file, true)) hashes.add(hash);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const html = fs.readFileSync(file, 'utf8');
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (/\bsrc\s*=/i.test(match[1]) || !match[2].trim()) continue;
      const source = match[2].replace(/\r\n?/g, '\n');
      hashes.add("'sha256-" + crypto.createHash('sha256').update(source).digest('base64') + "'");
    }
  }
  return [...hashes];
}

function createRateLimit({ windowMs, max, key = req => req.ip }) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [id, bucket] of buckets) if (bucket.until <= now) buckets.delete(id);
  }, Math.min(windowMs, 60000));
  cleanup.unref();
  return (req, res, next) => {
    const now = Date.now(), id = String(key(req) || 'unknown');
    let bucket = buckets.get(id);
    if (!bucket || bucket.until <= now) {
      if (buckets.size >= 50000) return res.status(429).json({ error: 'Muitas solicitações. Tente novamente mais tarde.' });
      bucket = { count: 0, until: now + windowMs }; buckets.set(id, bucket);
    }
    if (++bucket.count > max) {
      res.set('Retry-After', String(Math.ceil((bucket.until - now) / 1000)));
      return res.status(429).json({ error: 'Muitas solicitações. Tente novamente mais tarde.' });
    }
    next();
  };
}

function trustedOrigin(value, appUrl) {
  try { return new URL(value).origin === new URL(appUrl).origin; } catch { return false; }
}

function browserMutationGuard(appUrl) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin'), referer = req.get('referer');
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && !trustedOrigin(origin, appUrl)) ||
        (!origin && referer && !trustedOrigin(referer, appUrl)) ||
        (/(?:^|;\s*)pc_sid=/.test(req.get('cookie') || '') && !origin && !referer)) {
      return res.status(403).json({ error: 'Origem da solicitação não autorizada.' });
    }
    next();
  };
}

function securityHeaders(appUrl, scriptHashes = []) {
  const https = String(appUrl).startsWith('https://');
  const csp = [
    "default-src 'self'", "script-src 'self' " + scriptHashes.join(' '), "script-src-attr 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob: https:",
    "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
    "form-action 'self' https://discord.com"
  ].join('; ');
  return (req, res, next) => {
    res.set({
      'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Cross-Origin-Opener-Policy': 'same-origin'
    });
    if (https) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (!req.path.startsWith('/assets/'))
      res.set('Cache-Control', 'no-store');
    next();
  };
}
function constantEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
module.exports = { createRateLimit, browserMutationGuard, securityHeaders, trustedOrigin, constantEqual, inlineScriptHashes };
