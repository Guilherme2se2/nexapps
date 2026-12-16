'use strict';

/*
 * Notificação de saques no Discord via webhook (WITHDRAWAL_WEBHOOK_URL).
 * Usa componentes v2 (cards) com a identidade verde da Nex Pay.
 */

const WEBHOOK_PATTERN = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;

function webhookConfigured() {
  return WEBHOOK_PATTERN.test(String(process.env.WITHDRAWAL_WEBHOOK_URL || '').trim());
}

async function notifyWithdrawal(withdrawal) {
  const url = String(process.env.WITHDRAWAL_WEBHOOK_URL || '').trim();
  if (!WEBHOOK_PATTERN.test(url)) return false;

  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(withdrawal.amount) || 0);
  const lines = [
    `**Valor:** ${money}`,
    `**Status:** ${withdrawal.status || 'pendente'}`,
    `**Destino:** ${String(withdrawal.destination || 'não informado').slice(0, 90)}`,
    `**Solicitação:** \`${String(withdrawal.id || '').slice(0, 64)}\``,
    `**Conta:** \`${String(withdrawal.userId || 'admin').slice(0, 32)}\``
  ].join('\n');

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flags: 32768,
        components: [{
          type: 17,
          accent_color: 0x00e58a,
          components: [
            { type: 10, content: '## Nova solicitação de saque' },
            { type: 14, divider: true, spacing: 1 },
            { type: 10, content: lines.slice(0, 4000) },
            { type: 10, content: `-# Nex Pay · Saques · ${new Date(withdrawal.createdAt || Date.now()).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` }
          ]
        }],
        allowed_mentions: { parse: [] }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error(`[webhook] Saque: HTTP ${response.status}.`);
    return response.ok;
  } catch (error) {
    console.error(`[webhook] Falha ao notificar saque: ${error.message}`);
    return false;
  }
}

module.exports = { notifyWithdrawal, webhookConfigured };
