'use strict';

/*
 * Integração com o Discord:
 *  - OAuth2 (login no site): /oauth2/authorize + /oauth2/token + /users/@me
 *  - guilds.join: adiciona o usuário autenticado ao servidor (usa o DTOKEN do bot)
 *  - Bot: cliente mínimo de gateway (WebSocket) usando apenas a dependência `ws`
 *  - REST: identidade do bot, checagem de acesso a um servidor, envio de mensagens
 */

const crypto = require('crypto');
const REST = 'https://discord.com/api/v10';
const { discordFetch } = require('./discord-http');

const SCOPES = ['identify', 'email', 'guilds.join'];

function clientId() { return String(process.env.DISCORD_CLIENT_ID || '').trim(); }
function clientSecret() { return String(process.env.DISCORD_CLIENT_SECRET || '').trim(); }
function botToken() { return String(process.env.DISCORD_TOKEN || '').trim(); }
function oauthConfigured() { return Boolean(clientId() && clientSecret()); }
function botConfigured() { return Boolean(botToken() && /^\d{17,20}$/.test(clientId())); }

/* ----------------------------- OAuth2 ----------------------------- */

function authorizeUrl({ redirectUri, state, prompt = 'consent' }) {
  const params = new URLSearchParams({
    client_id: clientId(),
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    prompt,
    state
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

async function exchangeCode({ code, redirectUri }) {
  const form = new URLSearchParams({
    client_id: clientId(),
    client_secret: clientSecret(),
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri
  });
  const response = await fetch(`${REST}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.error_description || 'Falha ao trocar o código do Discord.');
  return data;
}

async function fetchUser(accessToken) {
  const response = await fetch(`${REST}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(12000)
  });
  const user = await response.json().catch(() => ({}));
  if (!response.ok || !/^\d{17,20}$/.test(String(user.id || ''))) throw new Error('Não foi possível obter o perfil do Discord.');
  return user;
}

/** Adiciona um usuário a um servidor usando o token do bot + escopo guilds.join. */
async function addUserToGuild({ guildId, userId, accessToken }) {
  const token = botToken();
  if (!token || !/^\d{17,20}$/.test(String(guildId || ''))) return 'skipped';
  const response = await fetch(`${REST}/guilds/${guildId}/members/${userId}`, {
    method: 'PUT',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_token: accessToken }),
    signal: AbortSignal.timeout(12000)
  });
  if (response.status === 201) return 'joined';
  if (response.status === 204) return 'already';
  const payload = await response.json().catch(() => ({}));
  throw new Error(payload.message || `Discord respondeu com HTTP ${response.status}.`);
}

/* ------------------------------ REST ------------------------------ */

async function botIdentity(token = botToken()) {
  if (!token) throw new Error('DISCORD_TOKEN não configurado.');
  const response = await fetch(`${REST}/users/@me`, {
    headers: { Authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.id) throw new Error(payload.message || 'Token de bot inválido.');
  return payload;
}

async function botGuild(guildId, token = botToken()) {
  if (!token) throw new Error('DISCORD_TOKEN não configurado.');
  const response = await fetch(`${REST}/guilds/${encodeURIComponent(guildId)}`, {
    headers: { Authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.id !== guildId) throw new Error('O bot não tem acesso a esse servidor.');
  return payload;
}

async function sendChannelMessage(channelId, content) {
  if (!botToken() || !channelId) return false;
  const response = await fetch(`${REST}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${botToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(require('./discord-emoji').serialize(botToken(), typeof content === 'string' ? { content } : content)),
    signal: AbortSignal.timeout(12000)
  });
  return response.ok;
}

/** Envia mensagem privada para uma conta Discord usando o token de uma instância. */
async function sendDirectMessage(token, userId, content) {
  if (!token || !/^\d{17,20}$/.test(String(userId || ''))) throw new Error('Token do bot ou Discord ID do comprador indisponível.');
  const channelResponse = await discordFetch(`${REST}/users/@me/channels`, {
    method: 'POST', headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient_id: String(userId) }), signal: AbortSignal.timeout(12000)
  });
  const channel = await channelResponse.json().catch(() => ({}));
  if (!channelResponse.ok || !channel.id) throw new Error(channel.message || `Discord recusou a conversa privada (HTTP ${channelResponse.status}).`);
  const messageBody = typeof content === 'string' ? { content: String(content || '').slice(0, 2000) } : content;
  const messageResponse = await discordFetch(`${REST}/channels/${encodeURIComponent(channel.id)}/messages`, {
    method: 'POST', headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(require('./discord-emoji').serialize(token, messageBody)), signal: AbortSignal.timeout(12000)
  });
  if (!messageResponse.ok) {
    const payload = await messageResponse.json().catch(() => ({}));
    throw new Error(payload.message || `Discord recusou a mensagem (HTTP ${messageResponse.status}).`);
  }
  return true;
}

/** Concede um cargo com a API oficial; requer Manage Roles e hierarquia compatível. */
async function addGuildRole(token, guildId, userId, roleId) {
  if (!token || !/^\d{17,20}$/.test(String(guildId || '')) || !/^\d{17,20}$/.test(String(userId || '')) || !/^\d{17,20}$/.test(String(roleId || ''))) throw new Error('Servidor, comprador ou cargo Discord inválido.');
  const response = await discordFetch(`${REST}/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
    method: 'PUT', headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.message || `Discord recusou a atribuição do cargo (HTTP ${response.status}).`);
  }
  return true;
}

/* ------------------------------ Bot (gateway) ------------------------------ */

const INTENTS = 1 | 128; // GUILDS and GUILD_VOICE_STATES

async function apiRequest(token, method, route, body, files = []) {
  const serialized = body ? (route.includes('/messages') ? require('./discord-emoji').serialize(token, body) : body) : undefined;
  let requestBody = serialized ? JSON.stringify(serialized) : undefined;
  if (files.length) {
    requestBody = new FormData();
    requestBody.append('payload_json', JSON.stringify(serialized || {}));
    files.forEach((file, index) => requestBody.append(`files[${index}]`, new Blob([file.data], { type: file.contentType || 'application/octet-stream' }), file.filename));
  }
  const response = await discordFetch(`${REST}${route}`, {
    method,
    headers: { Authorization: `Bot ${token}`, ...(body && !files.length ? { 'Content-Type': 'application/json' } : {}) },
    body: requestBody,
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `Discord respondeu com HTTP ${response.status}.`);
    error.status = response.status; error.code = payload.code; throw error;
  }
  return payload;
}

function createBot({ onReady, onInteraction, onMemberAdd, memberEvents = false, token: instanceToken = null, activityName = 'Nex Pay · pagamentos' } = {}) {
  const handledInteractions = new Set();
  const token = String(instanceToken || botToken()).trim();
  const configured = instanceToken ? Boolean(token) : botConfigured();
  let ws = null;
  let heartbeat = null;
  let reconnectTimer = null;
  let heartbeatPending = false;
  let heartbeatSentAt = 0;
  let seq = null;
  let stopped = false;
  let attempts = 0;
  const voiceAdapters = new Map();
  const voiceConnections = new Map();
  let botUserId = null;
  const status = { connected: false, tag: null, guilds: 0, startedAt: null, error: null, latencyMs: null };

  function setPresence() {
    send(3, {
      since: null,
      activities: [{ name: String(activityName || '🛍️ Vendas pelo Discord').slice(0, 128), type: 3 }],
      status: 'online',
      afk: false
    });
  }

  function send(op, d) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ op, d }));
  }

  function startHeartbeat(interval) {
    clearInterval(heartbeat);
    heartbeatPending = false;
    heartbeat = setInterval(() => {
      if (heartbeatPending) {
        status.error = 'Gateway do Discord deixou de confirmar o heartbeat.';
        if (ws) ws.terminate();
        return;
      }
      heartbeatPending = true;
      heartbeatSentAt = Date.now();
      send(1, seq);
    }, interval);
  }

  function connect() {
    if (stopped || !configured) return;
    const { WebSocket } = require('ws');
    ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.s !== null && msg.s !== undefined) seq = msg.s;
      if (msg.op === 10) {
        startHeartbeat(msg.d.heartbeat_interval);
        send(2, {
          token,
          intents: INTENTS | (memberEvents ? 2 : 0),
          properties: { os: process.platform, browser: 'Nex Pay', device: 'Nex Pay' }
        });
      } else if (msg.op === 11) {
        heartbeatPending = false;
        if (heartbeatSentAt) status.latencyMs = Date.now() - heartbeatSentAt;
      } else if (msg.op === 1) {
        heartbeatPending = true;
        send(1, seq);
      } else if (msg.op === 7 || msg.op === 9) {
        seq = null;
        ws.close(4000, 'Reconnect requested');
      } else if (msg.op === 0 && msg.t === 'READY') {
        botUserId = msg.d.user.id;
        attempts = 0;
        status.connected = true;
        status.error = null;
        status.tag = `${msg.d.user.username}${msg.d.user.discriminator && msg.d.user.discriminator !== '0' ? `#${msg.d.user.discriminator}` : ''}`;
        status.guilds = Array.isArray(msg.d.guilds) ? msg.d.guilds.length : 0;
        status.startedAt = new Date().toISOString();
        console.log(`[bot] Conectado como ${status.tag} (${status.guilds} servidor(es)).`);
        setPresence();
        if (typeof onReady === 'function') Promise.resolve().then(() => onReady(msg.d)).catch(error => console.error('[bot] Falha ao inicializar: ' + error.message));
      } else if (msg.op === 0 && msg.t === 'VOICE_SERVER_UPDATE') {
        voiceAdapters.get(msg.d.guild_id)?.onVoiceServerUpdate(msg.d);
      } else if (msg.op === 0 && msg.t === 'VOICE_STATE_UPDATE' && msg.d.user_id === botUserId) {
        voiceAdapters.get(msg.d.guild_id)?.onVoiceStateUpdate(msg.d);
      } else if (msg.op === 0 && msg.t === 'GUILD_MEMBER_ADD' && memberEvents && typeof onMemberAdd === 'function') {
        Promise.resolve().then(() => onMemberAdd(msg.d)).catch(error => console.error('[bot] Falha no evento de membro: ' + error.message));
      } else if (msg.op === 0 && msg.t === 'INTERACTION_CREATE' && typeof onInteraction === 'function') {
        if (msg.d?.id) {
          if (handledInteractions.has(msg.d.id)) return;
          handledInteractions.add(msg.d.id);
          if (handledInteractions.size > 10000) handledInteractions.delete(handledInteractions.values().next().value);
        }
        Promise.resolve().then(() => onInteraction(msg.d)).catch(error => console.error('[bot] Falha na interação: ' + error.message));
      }
    });

    ws.on('close', (code) => {
      for (const connection of voiceConnections.values()) connection.destroy();
      voiceConnections.clear();
      voiceAdapters.clear();
      status.connected = false;
      clearInterval(heartbeat);
      if (stopped) return;
      if ([4004, 4013, 4014].includes(code)) {
        status.error = code === 4004 ? 'Token do bot recusado pelo Discord.' : 'Intents recusados pelo Discord.';
        console.error('[bot] ' + status.error);
        return;
      }
      attempts += 1;
      const delay = Math.min(1000 * 2 ** Math.min(attempts, 5), 30000);
      console.warn(`[bot] Conexão encerrada (código ${code}). Reconectando em ${delay / 1000}s.`);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, delay);
    });

    ws.on('error', (error) => {
      status.error = error.message;
      console.error(`[bot] Erro de gateway: ${error.message}`);
    });
  }

  return {
    disconnectVoice(guildId) {
      const connection = voiceConnections.get(guildId);
      if (!connection) return false;
      connection.destroy();
      return true;
    },
    async connectVoice(guildId, channelId) {
      if (!status.connected || !botUserId) throw new Error('Gateway desconectado.');
      const { joinVoiceChannel, entersState, VoiceConnectionStatus } = require('@discordjs/voice');
      voiceConnections.get(guildId)?.destroy();
      const connection = joinVoiceChannel({
        guildId, channelId, group: botUserId, selfDeaf: true, selfMute: true,
        adapterCreator(methods) {
          voiceAdapters.set(guildId, methods);
          return {
            sendPayload(payload) {
              if (!ws || ws.readyState !== 1) return false;
              ws.send(JSON.stringify(payload));
              return true;
            },
            destroy() { if (voiceAdapters.get(guildId) === methods) voiceAdapters.delete(guildId); }
          };
        }
      });
      voiceConnections.set(guildId, connection);
      connection.on('error', error => console.warn('[voz] ' + error.message));
      connection.on(VoiceConnectionStatus.Destroyed, () => {
        if (voiceConnections.get(guildId) === connection) voiceConnections.delete(guildId);
      });
      try { await entersState(connection, VoiceConnectionStatus.Ready, 15000); }
      catch (error) {
        if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
        throw new Error('Não foi possível conectar ao canal de voz.');
      }
    },
    start() {
      if (!configured) {
        status.error = instanceToken ? 'Token de bot não configurado.' : 'DISCORD_TOKEN/CLIENT_ID não configurados.';
        console.warn('[bot] Bot desativado: credenciais não configuradas.');
        return;
      }
      connect();
    },
    stop() { stopped = true; status.connected = false; for (const connection of voiceConnections.values()) connection.destroy(); voiceConnections.clear(); clearInterval(heartbeat); clearTimeout(reconnectTimer); if (ws) ws.close(); },
    status: () => ({ ...status, configured })
  };
}

module.exports = {
  oauthConfigured, botConfigured, authorizeUrl, exchangeCode, fetchUser,
  addUserToGuild, botIdentity, botGuild, sendChannelMessage, sendDirectMessage, addGuildRole,
  apiRequest, createBot, SCOPES
};
