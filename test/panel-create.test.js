'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPanelCommands } = require('../bot/panel-commands');

test('cria painel após selecionar três produtos e enviar os dados, sem duplicar ao salvar', async () => {
  const instance = { ownerDiscordId: 'owner', products: [{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'}], salesPanels: [] };
  let modal;
  const controller = createPanelCommands({ instance, token: 'x', store: { save() {} },
    callback: async (_i,_t,_kind,data) => { modal = data; },
    reply: async (_i,data) => data, v2: (...components) => ({ components }),
    container: (...components) => ({ type: 17, components }), text: content => ({ type: 10, content }),
    row: (...components) => ({ type: 1, components }), button: () => ({}), editOriginal() {} });
  const user = { user: { id: 'owner' } };
  await controller.command(user, 'criarpainel');
  const id = Object.keys(instance.panelDrafts)[0];
  await controller.handle({ ...user, type: 3, data: { values: ['a','b','c'] } }, `nexpay:pd:select:${id}:0`);
  assert.equal(modal.custom_id, `nexpay:pd:detailsform:${id}`);
  await controller.handle({ ...user, type: 5, message: {}, data: { components: [
    { components: [{custom_id:'name',value:'Minha loja'}] },
    { components: [{custom_id:'description',value:'Descrição de teste'}] },
    { components: [{custom_id:'banner',value:'https://example.com/foto.png'}] }
  ] } }, modal.custom_id);
  assert.equal(instance.salesPanels.length, 1);
  assert.deepEqual(instance.salesPanels[0].productIds, ['a','b','c']);
  assert.equal(instance.salesPanels[0].name, 'Minha loja');
  assert.equal(instance.salesPanels[0].banner, 'https://example.com/foto.png');
  await controller.handle({ ...user, type: 3 }, `nexpay:pd:save:${id}`);
  assert.equal(instance.salesPanels.length, 1);
});
