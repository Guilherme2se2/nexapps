'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { discordFetch } = require('../src/discord-http');

test('repete somente respostas 429 com prazo informado', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => ++calls === 1
    ? new Response(JSON.stringify({ retry_after: 0 }), { status: 429 })
    : new Response('{}', { status: 200 });
  try {
    assert.equal((await discordFetch('https://discord.com/api/v10/test', {})).status, 200);
    assert.equal(calls, 2);
  } finally { global.fetch = original; }
});

test('não atrasa callbacks além da janela do Discord', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; return new Response(JSON.stringify({ retry_after: 2 }), { status: 429 }); };
  try {
    assert.equal((await discordFetch('https://discord.com/api/v10/interactions/x/y/callback', {})).status, 429);
    assert.equal(calls, 1);
  } finally { global.fetch = original; }
});
