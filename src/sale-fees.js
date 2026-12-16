'use strict';

const PLATFORM_FEE_RATE = 0.05;
const cents = value => Math.round((Number(value) + Number.EPSILON) * 100);
const reais = value => value / 100;

function saleFees(amount, providerNet) {
  const gross = cents(amount);
  const platform = Math.round(gross * PLATFORM_FEE_RATE);
  const supplied = providerNet !== null && providerNet !== undefined && Number.isFinite(Number(providerNet));
  const provider = supplied && cents(providerNet) >= 0 && cents(providerNet) <= gross ? gross - cents(providerNet) : 0;
  const fee = Math.min(gross, platform + provider);
  return { platformFee: reais(platform), providerFee: reais(provider), fee: reais(fee), net: reais(gross - fee) };
}

// Only update orders created under the platform fee policy.
function reconcileSaleFees(order, payment) {
  if (order.platformFeeRate !== PLATFORM_FEE_RATE || payment.netAmount == null) return false;
  const next = saleFees(order.amount, payment.netAmount);
  if (order.fee === next.fee && order.net === next.net && order.providerFee === next.providerFee) return false;
  Object.assign(order, next);
  return true;
}

module.exports = { PLATFORM_FEE_RATE, saleFees, reconcileSaleFees };
