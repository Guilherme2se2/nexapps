'use strict';

const fs = require('fs');
const path = require('path');

// Unicode keys are normalized so variation selectors do not affect lookup.
const definitions = [
  ['💠','gem'], ['📱','smartphone'],
  ['📦','package'], ['🔒','lock-keyhole'], ['🎫','ticket'], ['⚠','triangle-alert'],
  ['⚙','settings'], ['🛍','shopping-bag'], ['✅','circle-check'], ['❌','circle-x'],
  ['🛒','shopping-cart'], ['💳','credit-card'], ['🧾','receipt-text'], ['👥','users'],
  ['👤','user-round'], ['📂','folder-open'], ['↗','arrow-up-right'], ['⚡','zap'],
  ['✏','pencil'], ['📊','chart-no-axes-column'], ['🎨','palette'], ['🟢','circle-check'],
  ['⭐','star'], ['📢','megaphone'], ['⏳','hourglass'], ['💵','banknote'],
  ['📝','file-pen-line'], ['🤖','bot'], ['🔎','search'], ['🏆','trophy'],
  ['🏷','tag'], ['📜','scroll-text'], ['🔵','circle-dot'], ['🟠','circle-alert'],
  ['🔴','circle-x'], ['💰','coins'], ['◀','chevron-left'], ['▶','chevron-right'],
  ['🔐','shield-check'], ['🔓','lock-keyhole-open'], ['➕','plus'], ['🏓','activity'],
  ['🔌','plug'], ['🏠','house'], ['⏸','pause'], ['📭','inbox'], ['✨','sparkles'],
  ['🧭','compass'], ['🎛','sliders-horizontal'], ['👋','hand'], ['📌','pin'],
  ['🔔','bell'], ['➖','minus'], ['📚','library'], ['🆔','badge'],
  ['↩','undo-2'], ['🛠','wrench'], ['⛔','ban'], ['🙏','hand-heart'],
  ['📄','file-text'], ['🚚','truck'], ['🕒','clock'], ['🥇','medal'],
  ['🥈','medal'], ['🥉','medal'], ['🏅','award'], ['💾','save'], ['📋','clipboard-list'], ['🎁','gift'],
  ['⏯','play'], ['🖼','image']
];
const normalize = s => String(s).replace(/\uFE0F/g, '');
const icons = new Map(definitions.map(([symbol, icon]) => [normalize(symbol), 'nex_' + icon.replace(/-/g, '_')]));
const registry = new Map();
const segmenter = new Intl.Segmenter('pt', { granularity: 'grapheme' });
const symbols = new RegExp([...icons.keys()].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\uFE0F?').join('|'), 'gu');

function register(token, entries = []) {
  registry.set(token, new Map(entries.filter(e => e?.id && e?.name).map(e => [e.name, e])));
}
function lookup(token, symbol) {
  return registry.get(token)?.get(icons.get(normalize(symbol)));
}
function replaceText(token, value) {
  if (!registry.get(token)?.size) return value;
  // Preserve custom emojis already encoded by Discord.
  return value.split(/(<a?:[\w]+:\d+>)/g).map(part => {
    if (/^<a?:[\w]+:\d+>$/.test(part)) return part;
    return part.replace(symbols, symbol => {
      const e = lookup(token, symbol);
      return e ? '<' + (e.animated ? 'a' : '') + ':' + e.name + ':' + e.id + '>' : symbol;
    });
  }).join('');
}
function serialize(token, data) {
  if (!registry.get(token)?.size || !data || typeof data !== 'object') return data;
  function visit(value, key) {
    if (typeof value === 'string') {
      if (['content', 'title', 'description', 'text', 'value', 'name'].includes(key)) return replaceText(token, value);
      return value;
    }
    if (Array.isArray(value)) return value.map(v => visit(v, key));
    if (!value || typeof value !== 'object') return value;
    if (key === 'emoji' && !value.id && value.name) {
      const custom = lookup(token, value.name);
      if (custom) return { id: custom.id, name: custom.name, animated: Boolean(custom.animated) };
    }
    const result = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, k)]));
    if (typeof value.label === 'string') {
      const first = Array.from(segmenter.segment(value.label))[0]?.segment;
      const custom = first && lookup(token, first);
      if (custom) {
        result.label = value.label.slice(first.length).trim() || value.label;
        result.emoji ||= { id: custom.id, name: custom.name, animated: Boolean(custom.animated) };
      }
    }
    return result;
  }
  return visit(data, '');
}
async function syncApplicationEmojis(token, applicationId, instance, save) {
  const route = 'https://discord.com/api/v10/applications/' + applicationId + '/emojis';
  async function request(method, body) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await fetch(route, { method, headers: { Authorization: 'Bot ' + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
      const result = await response.json().catch(() => ({}));
      if (response.status === 429) {
        await new Promise(resolve => setTimeout(resolve, Math.min(60000, Math.max(1000, Number(result.retry_after || 1) * 1000))));
        continue;
      }
      if (!response.ok) throw Error('Discord HTTP ' + response.status + ': ' + (result.message || 'falha ao sincronizar emojis'));
      return result;
    }
    throw Error('Limite de requisições de emojis atingido.');
  }
  const existing = await request('GET');
  const entries = new Map((existing.items || []).map(e => [e.name, e]));
  const update = () => {
    instance.customEmojis = [...entries.values()].filter(e => e.name.startsWith('nex_')).map(({ id, name, animated }) => ({ id, name, animated }));
    register(token, instance.customEmojis); save();
  };
  update();
  for (const name of new Set(icons.values())) {
    if (entries.has(name)) continue;
    const file = path.join(__dirname, '..', 'bot', 'assets', 'emoji', name + '.png');
    const image = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
    const created = await request('POST', { name, image });
    entries.set(name, created); update();
  }
}
module.exports = { definitions, register, serialize, syncApplicationEmojis };
