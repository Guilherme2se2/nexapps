'use strict';

const element = id => document.getElementById(id);
const samples = [];
let checking = false;
const labels = { operational: 'Operacional', degraded: 'Degradado', unavailable: 'Indisponível' };

function duration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}min` : `${minutes}min`;
}

function renderComponents(components) {
  const list = element('components');
  list.replaceChildren();
  for (const component of components) {
    const row = document.createElement('div');
    row.className = 'component';
    const dot = document.createElement('i');
    dot.className = 'dot ' + component.status;
    const name = document.createElement('b');
    name.textContent = component.name;
    const state = document.createElement('span');
    state.textContent = labels[component.status] || 'Desconhecido';
    row.append(dot, name, state);
    list.append(row);
  }
}

function renderSamples() {
  const chart = element('chart');
  chart.replaceChildren();
  const max = Math.max(1, ...samples.map(s => s.ms || 0));
  for (const sample of samples) {
    const bar = document.createElement('div');
    bar.className = 'bar' + (sample.ok ? '' : ' unavailable');
    bar.style.height = sample.ok ? Math.max(5, sample.ms / max * 100) + '%' : '12%';
    bar.title = sample.ok ? sample.ms + ' ms' : 'Falha na verificação';
    chart.append(bar);
  }
  chart.setAttribute('aria-label', samples.map(s => s.ok ? s.ms + ' ms' : 'Falha').join(', '));
  element('availability').textContent = Math.round(samples.filter(s => s.ok).length / samples.length * 100) + '%';
}

async function check() {
  if (checking) return;
  checking = true;
  element('refresh').disabled = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const start = performance.now();
  try {
    const response = await fetch('/api/status/health', { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('HTTP');
    const health = await response.json();
    if (!Array.isArray(health.components) || !['operational', 'degraded'].includes(health.status) || !Number.isFinite(health.uptimeSeconds)) throw new Error('Resposta inválida');
    const ms = Math.max(1, Math.round(performance.now() - start));
    samples.push({ ok: true, ms });
    element('latency').textContent = ms + ' ms';
    element('uptime').textContent = duration(health.uptimeSeconds);
    element('signal').className = 'signal ' + health.status;
    element('overall').textContent = health.status === 'operational' ? 'Todos os serviços monitorados operacionais' : 'Serviço com atenção necessária';
    renderComponents(health.components);
  } catch {
    samples.push({ ok: false });
    element('latency').textContent = '—';
    element('uptime').textContent = '—';
    element('signal').className = 'signal unavailable';
    element('overall').textContent = 'Não foi possível acessar a API';
    renderComponents([{ name: 'API', status: 'unavailable' }]);
  } finally {
    clearTimeout(timeout);
    if (samples.length > 30) samples.shift();
    renderSamples();
    element('updated').textContent = 'Última verificação às ' + new Date().toLocaleTimeString('pt-BR');
    checking = false;
    element('refresh').disabled = false;
  }
}

element('refresh').addEventListener('click', check);
check();
setInterval(() => { if (!document.hidden) check(); }, 30000);
