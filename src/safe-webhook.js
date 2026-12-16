'use strict';
const dns = require('dns').promises;
const https = require('https');
const net = require('net');

function webhookUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443') ||
        !url.hostname || url.hostname.includes(':') || url.hostname === 'localhost' || url.hostname.endsWith('.local')) return null;
    return url;
  } catch { return null; }
}
function publicIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const [a, b, c] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)) || (b === 88 && c === 99))) ||
    (a === 198 && ([18, 19].includes(b) || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
}
async function postWebhook(value, payload) {
  const url = webhookUrl(value);
  if (!url) throw new Error('URL de webhook HTTPS inválida.');
  const addresses = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(item => !publicIPv4(item.address))) throw new Error('Destino de webhook não permitido.');
  const address = addresses[0].address;
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', agent: false,
      lookup: (hostname, options, callback) => options.all ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4),
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-PurinCash-Event': payload.event }
    }, res => { res.resume(); resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300 }); });
    req.setTimeout(8000, () => req.destroy(new Error('Tempo limite do webhook.')));
    req.on('error', reject); req.end(body);
  });
}
module.exports = { webhookUrl, publicIPv4, postWebhook };
