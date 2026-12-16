/* =========================================================
   Nex Pay — core do painel
   Cliente da API, formatadores e primitivos de UI reutilizáveis.
   ========================================================= */

/* ------------------------------ API ------------------------------ */
async function req(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error((data && data.error) || `Erro ${res.status}`);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const API = {
  get: (p) => req('GET', p),
  post: (p, b = {}) => req('POST', p, b),
  put: (p, b = {}) => req('PUT', p, b),
  patch: (p, b = {}) => req('PATCH', p, b),
  del: (p) => req('DELETE', p),
  download(path) {
    const a = document.createElement('a');
    a.href = path;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
};

/* --------------------------- Formatadores --------------------------- */
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const fmt = {
  money(n, compact = false) {
    const v = Number(n) || 0;
    if (compact && Math.abs(v) >= 1000) {
      return 'R$ ' + v.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
    }
    return BRL.format(v);
  },
  num(n) { return (Number(n) || 0).toLocaleString('pt-BR'); },
  pct(n) { return `${(Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`; },
  dt(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  },
  date(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  },
  rel(iso) {
    if (!iso) return '—';
    const diff = Date.now() - Date.parse(iso);
    const min = Math.round(diff / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return `${min} min atrás`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h atrás`;
    const d = Math.round(h / 24);
    if (d < 30) return `${d} d atrás`;
    return fmt.dt(iso);
  },
  initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }
};

/* ------------------------------ Helpers ------------------------------ */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  const append = (node) => {
    if (node == null || node === false) return;
    if (Array.isArray(node)) return node.forEach(append);
    el.appendChild(node.nodeType ? node : document.createTextNode(String(node)));
  };
  children.forEach(append);
  return el;
}

export function debounce(fn, ms = 300) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const icon = (name, cls = '') => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ''}></i>`;
export function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }

export const avatarHtml = (name, avatar = null) => avatar
  ? `<span class="avatar"><img src="${esc(avatar)}" alt=""></span>`
  : `<span class="avatar">${esc(fmt.initials(name))}</span>`;

/* ------------------------------ Toasts ------------------------------ */
export function toast(type, title, message = '') {
  let host = document.querySelector('.toasts');
  if (!host) { host = h('div', { class: 'toasts' }); document.body.appendChild(host); }
  const ic = { success: 'check-circle', error: 'x-circle', warn: 'alert-triangle', info: 'info' }[type] || 'info';
  const el = h('div', { class: `toast ${type === 'success' ? '' : type}`, html: `<span class="ti">${icon(ic)}</span><div><b>${esc(title)}</b>${message ? `<span>${esc(message)}</span>` : ''}</div>` });
  host.appendChild(el);
  refreshIcons();
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 240); };
  setTimeout(kill, 4200);
  el.addEventListener('click', kill);
}

/* ------------------------------ Backdrop ------------------------------ */
let backdrop = null;
function showBackdrop(onClick) {
  if (!backdrop) { backdrop = h('div', { class: 'drawer-backdrop' }); document.body.appendChild(backdrop); }
  backdrop.onclick = onClick;
  const current = backdrop;
  requestAnimationFrame(() => current.classList.add('show'));
}
function hideBackdrop() {
  if (!backdrop) return;
  const current = backdrop;
  backdrop = null;
  current.classList.remove('show');
  current.style.pointerEvents = 'none';
  setTimeout(() => current.remove(), 240);
}

/* ------------------------------ Modal ------------------------------ */
const modalStack = [];
let modalSequence = 0;
export function openModal({ title, body, footer, width = 560, onClose }) {
  const previousFocus = document.activeElement;
  const titleId = `modal-title-${++modalSequence}`;
  const layer = h('div', { class: 'modal-layer' });
  const shade = h('div', { class: 'modal-backdrop', 'aria-hidden': 'true' });
  const el = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', style: `width:min(${width}px,94vw)` });
  const closeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', html: icon('x'), onclick: () => close() });
  const bodyEl = h('div', { class: 'modal-body' });
  bodyEl.appendChild(typeof body === 'string' ? h('div', { html: body }) : body);
  el.append(
    h('div', { class: 'modal-head' }, h('h3', { id: titleId, text: title }), closeBtn),
    bodyEl
  );
  if (footer) { const f = h('div', { class: 'modal-foot' }); (Array.isArray(footer) ? footer : [footer]).forEach((n) => f.appendChild(n)); el.appendChild(f); }
  layer.append(shade, el);
  document.body.appendChild(layer);
  modalStack.push(layer);
  let closed = false;
  shade.addEventListener('click', close);
  requestAnimationFrame(() => {
    if (closed) return;
    shade.classList.add('show');
    el.classList.add('show');
    (bodyEl.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') || closeBtn).focus();
  });
  refreshIcons();
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    const index = modalStack.indexOf(layer);
    if (index !== -1) modalStack.splice(index, 1);
    layer.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
    onClose?.();
  }
  const onKey = (e) => {
    if (modalStack.at(-1) !== layer) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const focusable = [...el.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter((node) => node.getClientRects().length);
    if (!focusable.length) { e.preventDefault(); el.focus(); return; }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  return { el, body: bodyEl, close };
}

export function confirmDialog({ title = 'Confirmar ação', message, confirmText = 'Confirmar', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const btn = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: confirmText, onclick: () => { done(true); m.close(); } });
    const m = openModal({
      title,
      width: 440,
      onClose: () => done(false),
      body: h('p', { style: 'margin:0;color:var(--muted);font-size:14px', text: message }),
      footer: [
        h('button', { class: 'btn btn-ghost', text: 'Cancelar', onclick: () => { done(false); m.close(); } }),
        btn
      ]
    });
    m.el.addEventListener('animationend', () => {});
  });
}

/* ------------------------------ Drawer ------------------------------ */
export function openDrawer({ title, body, footer }) {
  const el = h('div', { class: 'drawer' });
  const bodyEl = h('div', { class: 'drawer-body' });
  bodyEl.appendChild(typeof body === 'string' ? h('div', { html: body }) : body);
  el.append(h('div', { class: 'drawer-head' }, h('h3', { text: title }), h('button', { class: 'icon-btn', html: icon('x'), onclick: () => close() })), bodyEl);
  if (footer) { const f = h('div', { class: 'drawer-foot' }); (Array.isArray(footer) ? footer : [footer]).forEach((n) => f.appendChild(n)); el.appendChild(f); }
  document.body.appendChild(el);
  showBackdrop(() => close());
  requestAnimationFrame(() => el.classList.add('show'));
  refreshIcons();
  function close() { el.classList.remove('show'); setTimeout(() => el.remove(), 300); hideBackdrop(); }
  const onKey = (e) => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
  return { el, body: bodyEl, close };
}

/* ------------------------------ Menu ------------------------------ */
export function openMenu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const menu = h('div', { class: 'menu' });
  items.forEach((it) => {
    if (it.sep) return menu.appendChild(h('div', { class: 'sep' }));
    if (it.label) return menu.appendChild(h('div', { class: 'lbl', text: it.label }));
    const b = h('button', { class: it.danger ? 'danger' : '', html: `${it.icon ? icon(it.icon) : ''}<span>${esc(it.text)}</span>`, onclick: () => { close(); it.onClick?.(); } });
    menu.appendChild(b);
  });
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${Math.min(window.innerHeight - menu.offsetHeight - 12, r.bottom + 6)}px`;
  menu.style.left = `${Math.max(10, Math.min(window.innerWidth - menu.offsetWidth - 10, r.right - menu.offsetWidth))}px`;
  requestAnimationFrame(() => menu.classList.add('show'));
  refreshIcons();
  const close = () => menu.remove();
  setTimeout(() => document.addEventListener('click', close, { once: true }), 0);
  return { close };
}

/* ------------------------------ Chips / badges ------------------------------ */
const STATUS = {
  approved: ['ok', 'Aprovada'], paid: ['ok', 'Pago'], active: ['ok', 'Ativa'], connected: ['ok', 'Conectado'],
  pending: ['warn', 'Pendente'], processing: ['warn', 'Processando'], requested: ['warn', 'Solicitado'], received: ['warn', 'Recebido'], contested: ['info', 'Em contestação'],
  refused: ['bad', 'Recusada'], canceled: ['neutral', 'Cancelada'], denied: ['bad', 'Negado'], lost: ['bad', 'Perdido'],
  refunded: ['info', 'Reembolsado'], won: ['ok', 'Ganho'], disconnected: ['neutral', 'Desconectado']
};
export function statusBadge(status) {
  const [cls, label] = STATUS[status] || ['neutral', status || '—'];
  return `<span class="badge ${cls}"><i></i>${esc(label)}</span>`;
}

/* ------------------------------ Gráficos ------------------------------ */
export function sparkline(values, { w = 84, h = 30 } = {}) {
  const vals = (values && values.length ? values : [0, 0]).map(Number);
  const max = Math.max(...vals, 1); const min = Math.min(...vals, 0);
  const span = (max - min) || 1;
  const step = w / Math.max(1, vals.length - 1);
  const pts = vals.map((v, i) => [i * step, h - ((v - min) / span) * (h - 6) - 3]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L ${w} ${h} L 0 ${h} Z`;
  const gid = `sg${Math.random().toString(36).slice(2, 8)}`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(0,229,138,.34)"/><stop offset="100%" stop-color="rgba(0,229,138,0)"/>
    </linearGradient></defs>
    <path class="area" d="${area}" fill="url(#${gid})"/>
    <path class="line" d="${line}"/>
  </svg>`;
}

/** Gráfico de linha interativo com animação e tooltip. */
export function renderChart(container, { labels, current, previous, formatter = fmt.money }) {
  const draw = () => {
    const W = container.clientWidth || 640;
    const H = container.clientHeight || 260;
    const padL = 14; const padR = 14; const padT = 18; const padB = 22;
    const vals = current;
    const all = previous && previous.length ? [...current, ...previous] : current;
    const max = Math.max(...all, 1);
    const min = 0;
    const span = (max - min) || 1;
    const n = vals.length;
    const stepX = n > 1 ? (W - padL - padR) / (n - 1) : 0;
    const toPts = (arr) => arr.map((v, i) => [padL + i * stepX, padT + (1 - (v - min) / span) * (H - padT - padB)]);
    const pts = toPts(vals);
    const prevPts = previous && previous.length === n ? toPts(previous) : null;
    const path = (p) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ');
    const line = path(pts);
    const area = `${line} L ${pts[n - 1][0].toFixed(1)} ${H - padB} L ${pts[0][0].toFixed(1)} ${H - padB} Z`;
    let grid = '';
    for (let g = 0; g <= 4; g++) {
      const gy = padT + (g / 4) * (H - padT - padB);
      grid += `<line x1="0" y1="${gy.toFixed(1)}" x2="${W}" y2="${gy.toFixed(1)}"/>`;
    }
    const dots = pts.map((p, i) => (i === n - 1 ? `<circle class="chart-dot pop" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4.5"/>` : '')).join('');

    container.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(0,229,138,.28)"/><stop offset="100%" stop-color="rgba(0,229,138,0)"/>
        </linearGradient></defs>
        <g class="chart-grid">${grid}</g>
        ${prevPts ? `<path class="chart-line prev" d="${path(prevPts)}"/>` : ''}
        <path class="chart-area" d="${area}"/>
        <path class="chart-line anim" pathLength="1" d="${line}"/>
        <line class="chart-hover-line" x1="0" y1="${padT}" x2="0" y2="${H - padB}" style="display:none"/>
        ${dots}
      </svg>
      <div class="chart-tip"></div>`;

    const svgEl = container.querySelector('svg');
    const anim = container.querySelector('.chart-line.anim');
    const dash = anim.getTotalLength ? anim.getTotalLength() : 1000;
    anim.style.strokeDasharray = dash;
    anim.style.strokeDashoffset = dash;
    requestAnimationFrame(() => { anim.style.transition = 'stroke-dashoffset 1.05s cubic-bezier(.22,.61,.36,1)'; anim.style.strokeDashoffset = 0; });

    const hoverLine = container.querySelector('.chart-hover-line');
    const tip = container.querySelector('.chart-tip');
    svgEl.addEventListener('mousemove', (e) => {
      const rect = svgEl.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      let idx = Math.round((x - padL) / (stepX || 1));
      idx = Math.max(0, Math.min(n - 1, idx));
      hoverLine.style.display = '';
      hoverLine.setAttribute('x1', pts[idx][0]); hoverLine.setAttribute('x2', pts[idx][0]);
      const relX = (pts[idx][0] / W) * rect.width;
      tip.style.opacity = 1;
      tip.style.left = `${Math.max(6, Math.min(rect.width - 150, relX - 70))}px`;
      tip.style.top = `${Math.max(4, (pts[idx][1] / H) * rect.height - 70)}px`;
      tip.innerHTML = `<span class="t-k">${esc(labels[idx] || '')}</span><b>${formatter(vals[idx])}</b>${previous && previous[idx] != null ? `<span class="t-k">Anterior: ${formatter(previous[idx])}</span>` : ''}`;
    });
    svgEl.addEventListener('mouseleave', () => { hoverLine.style.display = 'none'; tip.style.opacity = 0; });
  };
  draw();
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 160); });
  return { redraw: draw };
}

/* ------------------------------ Skeleton ------------------------------ */
export function skeletonKpis(n = 6) {
  return h('div', { class: 'kpis', html: Array.from({ length: n }, () => '<div class="skel skel-card"></div>').join('') });
}
export function skeletonTable(rows = 6) {
  return h('div', { class: 'card', style: 'padding:20px' }, h('div', { html: Array.from({ length: rows }, () => '<div class="skel skel-line" style="height:14px"></div>').join('') }));
}

/* ------------------------------ Estado global ------------------------------ */
export const state = { user: null, config: null, settings: null };
