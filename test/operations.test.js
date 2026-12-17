'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ticketMetrics, botHealth, channelPermissions, availableAssignees } = require('../src/operations');
const { delegatedAreas, canDelegate } = require('../bot/management-roles');

test('calcula indicadores de atendimento e distribuição por carga', () => {
  const tickets = [
    { status: 'closed', createdAt: '2026-01-01T00:00:00Z', closedAt: '2026-01-01T00:10:00Z', rating: 4, assignedUserId: 'a' },
    { status: 'open', assignedUserId: 'a' }
  ];
  const metrics = ticketMetrics(tickets);
  assert.equal(metrics.averageMs, 600000);
  assert.equal(metrics.averageRating, 4);
  assert.deepEqual(availableAssignees(['a', 'b'], tickets), ['b', 'a']);
});

test('aplica sobrescritas de canal na ordem do Discord', () => {
  const guild = { id: 'g' }, member = { roles: ['r'] };
  const roles = [{ id: 'g', permissions: '3072' }, { id: 'r', permissions: '0' }];
  const channel = { permission_overwrites: [
    { id: 'g', type: 0, deny: '2048', allow: '0' },
    { id: 'r', type: 0, deny: '0', allow: '2048' },
    { id: 'bot', type: 1, deny: '2048', allow: '0' }
  ] };
  assert.equal(channelPermissions(guild, member, roles, channel, 'bot') & 2048n, 0n);
});

test('delegação exige servidor e área correspondentes', () => {
  const bot = { settings: { guildId: 'g', managementRoles: { products: ['r'] } } };
  const interaction = { guild_id: 'g', member: { roles: ['r'] }, data: { custom_id: 'nexpay:pm:edit:1' } };
  assert.deepEqual(delegatedAreas(interaction, bot), ['products']);
  assert.equal(canDelegate(interaction, bot), true);
  assert.equal(canDelegate({ ...interaction, guild_id: 'other' }, bot), false);
  assert.equal(canDelegate({ ...interaction, data: { custom_id: 'nexpay:hub:pagamentos' } }, bot), false);
});

test('diagnóstico identifica estoque e falhas de entrega', () => {
  const health = botHealth({ status: 'offline', subscriptionStatus: 'active', products: [
    { stockMode: 'finite', stockItems: [] }
  ] }, [], [{ status: 'approved', deliveryStatus: 'failed' }]);
  assert.deepEqual(health.alerts.map(a => a.key), ['offline', 'stock', 'delivery']);
});
