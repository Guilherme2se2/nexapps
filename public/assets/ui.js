/* =========================================================
   Nex Pay — componentes de UI do painel
   ========================================================= */
import { h, icon, esc, fmt, statusBadge, refreshIcons } from './core.js';

export function pageHead({ title, subtitle, actions = [] }) {
  return h('div', { class: 'page-head' },
    h('div', {}, h('h1', { text: title }), subtitle ? h('p', { text: subtitle }) : null),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null
  );
}

export function btn({ text, icon: ic, variant = 'ghost', onClick, size = '', id, disabled }) {
  return h('button', {
    class: `btn btn-${variant}${size ? ` btn-${size}` : ''}`, id, disabled,
    html: `${ic ? icon(ic) : ''}${text ? `<span>${esc(text)}</span>` : ''}`,
    onclick: onClick
  });
}

export function card({ title, subtitle, actions = [], body, padded = true }) {
  const el = h('section', { class: 'card' });
  if (title) {
    el.appendChild(h('div', { class: 'card-head' },
      h('div', {}, h('h3', { text: title }), subtitle ? h('p', { text: subtitle }) : null),
      actions.length ? h('div', { class: 'flex' }, actions) : null
    ));
  }
  const b = h('div', { class: padded ? 'card-body' : '' });
  b.appendChild(typeof body === 'string' ? h('div', { html: body }) : body);
  el.appendChild(b);
  return el;
}

export function seg({ options, value, onChange }) {
  const el = h('div', { class: 'seg' });
  options.forEach((o) => {
    el.appendChild(h('button', { class: o.value === value ? 'on' : '', text: o.label, onclick: () => onChange(o.value) }));
  });
  return el;
}

export function tabs({ items, value, onChange }) {
  const el = h('div', { class: 'tabs' });
  items.forEach((it) => {
    el.appendChild(h('button', {
      class: `tab${it.value === value ? ' on' : ''}`,
      html: `${esc(it.label)}${it.count != null ? `<span class="c">${esc(it.count)}</span>` : ''}`,
      onclick: () => onChange(it.value)
    }));
  });
  return el;
}

export function searchInput({ placeholder = 'Pesquisar…', value = '', onInput }) {
  const input = h('input', { class: 'input', placeholder, value });
  input.addEventListener('input', () => onInput(input.value));
  return h('div', { class: 'grow' }, h('span', { html: icon('search') }), input);
}

export function select({ options, value, onChange, width }) {
  const el = h('select', { class: 'input', style: width ? `width:${width}` : '' });
  options.forEach((o) => el.appendChild(h('option', { value: o.value, text: o.label, selected: o.value === value })));
  el.value = value;
  if (typeof onChange === 'function') el.addEventListener('change', () => onChange(el.value));
  return el;
}

export function emptyState({ icon: ic = 'inbox', title = 'Nada por aqui', text = '', action = null }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'ic', html: icon(ic) }),
    h('h4', { text: title }),
    text ? h('p', { text }) : null,
    action || null
  );
}

export function pager({ page, pages, total, pageSize, onPage }) {
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const el = h('div', { class: 'pager' });
  el.appendChild(h('div', { class: 'info', text: total ? `Mostrando ${from}–${to} de ${total}` : 'Nenhum registro' }));
  const nav = h('div', { class: 'pages' });
  nav.appendChild(h('button', { html: icon('chevron-left'), disabled: page <= 1, onclick: () => onPage(page - 1) }));
  const list = [];
  for (let i = 1; i <= pages; i++) { if (i === 1 || i === pages || Math.abs(i - page) <= 1) list.push(i); else if (list[list.length - 1] !== '…') list.push('…'); }
  list.forEach((i) => {
    if (i === '…') nav.appendChild(h('button', { text: '…', disabled: true }));
    else nav.appendChild(h('button', { class: i === page ? 'on' : '', text: String(i) , onclick: () => onPage(i) }));
  });
  nav.appendChild(h('button', { html: icon('chevron-right'), disabled: page >= pages, onclick: () => onPage(page + 1) }));
  el.appendChild(nav);
  return el;
}

/** Tabela com colunas configuráveis. columns: [{ key, label, align, sortable, render(row, i) }] */
function safeCellMarkup(markup) {
  const template = document.createElement('template');
  template.innerHTML = String(markup);
  const allowed = new Set(['DIV', 'SPAN', 'B', 'I', 'SMALL', 'STRONG', 'EM', 'CODE', 'BR']);
  function clean(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createTextNode('');
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG', 'MATH'].includes(node.tagName)) return document.createDocumentFragment();
    const result = allowed.has(node.tagName) ? document.createElement(node.tagName) : document.createDocumentFragment();
    if (result.nodeType === Node.ELEMENT_NODE) {
      if (node.hasAttribute('class')) result.className = node.getAttribute('class').replace(/[^a-zA-Z0-9_ -]/g, '');
      const icon = node.getAttribute('data-lucide');
      if (icon && /^[a-z0-9-]+$/.test(icon)) result.setAttribute('data-lucide', icon);
    }
    for (const child of node.childNodes) result.appendChild(clean(child));
    return result;
  }
  const fragment = document.createDocumentFragment();
  for (const child of template.content.childNodes) fragment.appendChild(clean(child));
  return fragment;
}

export function table({ columns, rows, onRowClick, empty, footer, loading = false }) {
  const wrap = h('div', { class: 'table-wrap' });
  if (loading) {
    wrap.appendChild(h('div', { style: 'padding:18px', html: Array.from({ length: 6 }, () => '<div class="skel skel-line" style="height:16px"></div>').join('') }));
    return wrap;
  }
  if (!rows.length) { wrap.appendChild(empty || emptyState({})); return wrap; }
  const thead = h('tr', {});
  columns.forEach((c) => thead.appendChild(h('th', { class: `${c.align === 'right' ? 'num' : ''}${c.sortable ? ' sortable' : ''}`, text: c.label })));
  const body = h('tbody');
  rows.forEach((row, i) => {
    const tr = h('tr', { class: onRowClick ? 'clickable' : '', onclick: onRowClick ? () => onRowClick(row, i) : undefined });
    columns.forEach((c) => {
      const td = h('td', { class: `${c.align === 'right' ? 'num' : ''}${c.class || ''}` });
      const v = c.render ? c.render(row, i) : row[c.key];
      if (v == null) td.textContent = '—';
      else if (v.nodeType) td.appendChild(v);
      else if (c.render) td.appendChild(safeCellMarkup(v));
      else td.textContent = String(v);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  wrap.appendChild(h('table', { class: 'tbl' }, h('thead', {}, thead), body));
  const res = h('div', {}, wrap);
  if (footer) res.appendChild(footer);
  return res;
}

export function who(row, name, sub) {
  return `<div class="cell-who"><span class="avatar">${esc(fmt.initials(name))}</span><div class="who-meta"><b>${esc(name)}</b><span>${esc(sub || '')}</span></div></div>`;
}

export const badge = statusBadge;

export function dlRow(label, value) {
  return h('div', { class: 'dl-row' }, h('dt', { text: label }), h('dd', {}, safeCellMarkup(value ?? '—')));
}

export function timeline(items) {
  return h('div', { class: 'tl' }, items.map((it) => h('div', { class: 'tl-item' },
    h('span', { class: 'dot' }),
    h('b', { text: it.label }),
    h('span', { text: fmt.dt(it.at) }),
    it.detail ? h('p', { text: it.detail }) : null
  )));
}

export function field({ label, input, hint, error, tip }) {
  const el = h('div', { class: 'field' });
  if (label) el.appendChild(h('label', { html: `${esc(label)}${tip ? ` <span class="tip">${icon('help-circle')}<span class="tip-body">${esc(tip)}</span></span>` : ''}` }));
  el.appendChild(input);
  if (hint) el.appendChild(h('div', { class: 'hint', text: hint }));
  if (error) el.appendChild(h('div', { class: 'err', text: error }));
  return el;
}

export function switchControl({ checked, onChange }) {
  let on = Boolean(checked);
  const el = h('button', { class: `switch${on ? ' on' : ''}`, type: 'button' });
  el.addEventListener('click', () => { on = !on; el.classList.toggle('on', on); if (onChange) onChange(on); });
  return el;
}

export function note(text, { warn = false, icon: ic } = {}) {
  return h('div', { class: `note${warn ? ' warn' : ''}` }, h('span', { html: icon(ic || (warn ? 'alert-triangle' : 'info')) }), h('div', {}, safeCellMarkup(text)));
}

export function afterRender() { refreshIcons(); }
