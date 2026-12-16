'use strict';

// Run only while the application is stopped.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ownerDiscordId = process.argv[2];
if (!/^\d{17,20}$/.test(ownerDiscordId || '')) throw new Error('Informe um ID Discord válido.');
const file = path.join(__dirname, '..', 'data', 'store.json');
const original = fs.readFileSync(file);
const state = JSON.parse(original);
const plan = (state.products || []).find((p) => p.id === 'nexpay-bot-enterprise');
if (!plan) throw new Error('Plano Enterprise não encontrado.');
const now = Date.now();
const instance = {
  id: 'bot_' + crypto.randomBytes(8).toString('hex'),
  ownerDiscordId, planId: plan.id, planName: plan.name,
  status: 'offline', subscriptionStatus: 'active',
  createdAt: new Date(now).toISOString(),
  expiresAt: new Date(now + (Number(plan.durationDays) || 30) * 86400000).toISOString(),
  grantType: 'admin', products: [], settings: {}
};
state.botInstances = [instance, ...(state.botInstances || [])];
fs.copyFileSync(file, file + '.' + now + '.bak');
const temporary = file + '.grant.tmp';
fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
fs.renameSync(temporary, file);
console.log(instance.id);
