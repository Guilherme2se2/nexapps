'use strict';
const { setTimeout: wait } = require('node:timers/promises');

// Discord explicitly rejects rate-limited requests, so only 429 responses are retried.
async function discordFetch(url, options) {
  const callback = String(url).includes('/interactions/') && String(url).includes('/callback');
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, options);
    if (response.status !== 429 || attempt >= 3) return response;
    const payload = await response.clone().json().catch(() => ({}));
    const retryAfter = payload.retry_after ?? response.headers?.get?.('retry-after');
    if (retryAfter == null) return response;
    const seconds = Number(retryAfter);
    const delay = Math.ceil(seconds * 1000);
    if (!Number.isFinite(delay) || delay < 0 || delay > (callback ? 700 : 30000)) return response;
    if (options.signal?.aborted) return response;
    await wait(Math.max(50, delay), undefined, { signal: options.signal });
    if (options.signal?.aborted) return response;
  }
}

module.exports = { discordFetch };
