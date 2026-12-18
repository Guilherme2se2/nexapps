'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserMutationGuard, createRateLimit, trustedOrigin } = require('../src/site-security');
const { webhookUrl, publicIPv4, postWebhook } = require('../src/safe-webhook');

function response() {
  return { code: 200, body: null, headers: {}, status(n) { this.code = n; return this; },
    json(v) { this.body = v; return this; }, set(k, v) { this.headers[k] = v; return this; } };
}
test('bloqueia mutações de outra origem e cookies sem origem', () => {
  const guard = browserMutationGuard('https://example.com');
  const run = headers => {
    const res = response(); let passed = false;
    guard({ method: 'POST', get: k => headers[k] }, res, () => { passed = true; });
    return { res, passed };
  };
  assert.equal(run({ origin: 'https://example.com', cookie: 'pc_sid=abc' }).passed, true);
  assert.equal(run({ origin: 'https://evil.example', cookie: 'pc_sid=abc' }).res.code, 403);
  assert.equal(run({ cookie: 'pc_sid=abc' }).res.code, 403);
  assert.equal(run({ 'sec-fetch-site': 'cross-site' }).res.code, 403);
  assert.equal(trustedOrigin('https://example.com.evil.test', 'https://example.com'), false);
});
test('limita tentativas por endereço', () => {
  const limit = createRateLimit({ windowMs: 60000, max: 2 });
  const req = { ip: 'a' }; let passes = 0;
  limit(req, response(), () => passes++);
  limit(req, response(), () => passes++);
  const res = response(); limit(req, res, () => passes++);
  assert.equal(passes, 2); assert.equal(res.code, 429);
  limit({ ip: 'b' }, response(), () => passes++); assert.equal(passes, 3);
});
test('webhooks recusam destinos locais e protocolos inseguros', async () => {
  assert.equal(webhookUrl('http://example.com'), null);
  assert.equal(webhookUrl('https://user:pass@example.com'), null);
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.0.1', '::1'])
    assert.equal(publicIPv4(ip), false);
  assert.equal(publicIPv4('8.8.8.8'), true);
  await assert.rejects(postWebhook('https://127.0.0.1/', { event: 'ping' }), /não permitido/);
});

test('inclui hashes de scripts inline em páginas exportadas recursivamente', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { inlineScriptHashes } = require('../src/site-security');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-csp-'));
  try {
    fs.mkdirSync(path.join(dir, 'central'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<script>one()</script>');
    fs.writeFileSync(path.join(dir, 'central', 'index.html'), '<script>two()</script><script src="/a.js"></script>');
    assert.equal(inlineScriptHashes(dir).length, 1);
    assert.equal(inlineScriptHashes(dir, true).length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
