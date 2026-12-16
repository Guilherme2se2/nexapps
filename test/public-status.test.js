'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { publicHealth } = require('../src/public-status');

test('reports operational services when storage is accessible', () => {
  const result = publicHealth({}, () => true);
  assert.equal(result.status, 'operational');
  assert.ok(result.uptimeSeconds >= 0);
  assert.equal(result.components.length, 3);
  assert.ok(!Number.isNaN(Date.parse(result.checkedAt)));
});

test('reports degraded storage without exposing errors or paths', () => {
  const result = publicHealth({}, () => { throw new Error('private path'); });
  assert.equal(result.status, 'degraded');
  assert.equal(result.components[2].status, 'degraded');
  assert.ok(!JSON.stringify(result).includes('private path'));
});
