'use strict';

const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');
const { definitions } = require('../src/discord-emoji');
const output = path.join(__dirname, '..', 'bot', 'assets', 'emoji');
fs.mkdirSync(output, { recursive: true });
for (const icon of new Set(definitions.map(([, name]) => name))) {
  const source = fs.readFileSync(require.resolve('lucide-static/icons/' + icon + '.svg'), 'utf8');
  const inner = source.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/)[1];
  const color = ['circle-x', 'ban', 'lock-keyhole'].includes(icon) ? '#ff777d'
    : ['triangle-alert', 'hourglass', 'circle-alert', 'coins', 'trophy', 'award', 'medal'].includes(icon) ? '#ffc46b'
    : ['circle-dot', 'credit-card', 'search'].includes(icon) ? '#79b8ff' : '#4af0ad';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
    '<defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#18352b"/><stop offset="1" stop-color="#091712"/></linearGradient></defs>' +
    '<rect x="3" y="3" width="122" height="122" rx="32" fill="url(#bg)" stroke="' + color + '" stroke-opacity=".65" stroke-width="3"/>' +
    '<g transform="translate(24 24) scale(3.3333)" fill="none" stroke="' + color + '" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round">' + inner + '</g></svg>';
  const png = new Resvg(svg).render().asPng();
  fs.writeFileSync(path.join(output, 'nex_' + icon.replace(/-/g, '_') + '.png'), png);
}
fs.copyFileSync(require.resolve('lucide-static/LICENSE'), path.join(output, 'LUCIDE-LICENSE.txt'));
