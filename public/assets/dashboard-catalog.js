(() => {
  const C = window.NexCatalog;
  const page = document.querySelector('[data-view="products"]');
  if (!C || !page) return;
  const $ = id => document.getElementById(id);
  const icon = name => '<i data-lucide="' + name + '"></i>';
  const esc = C.esc;
  const header = page.querySelector('.pageHeader');
  const count = document.createElement('span'); count.className = 'catalogCount'; header.querySelector('h1').append(count);
  const metrics = document.createElement('div'); metrics.className = 'catalogMetrics';
  const tabs = document.createElement('div'); tabs.className = 'catalogTabs'; tabs.setAttribute('aria-label', 'Filtrar produtos');
  const toolbar = page.querySelector('.toolbar');
  page.insertBefore(metrics, toolbar); page.insertBefore(tabs, toolbar);
  toolbar.classList.add('catalogToolbar');
  $('productStatusFilter').hidden = true;
  const states = [['all','Todos os produtos'], ['active','Ativos'], ['paused','Pausados'], ['out','Sem estoque']];
  let units = {}, signature = '', loading = false, summaryReady = false, visible = [], menu;
  const stock = p => p.stockMode === 'finite' ? Number(C.availableStock(p)) : Infinity;
  const status = p => p.active === false ? 'paused' : 'active';
  const sold = p => Number(units[p.id] || 0);
  const stockLabel = p => stock(p) === Infinity ? 'Ilimitado' : String(stock(p));
  function refreshSummary(force = false) {
    const next = JSON.stringify(C.products.map(p => [p.id, p.updatedAt, p.sales, p.stockItems?.length, p.active]));
    if (loading || (!force && next === signature)) return;
    signature = next; loading = true;
    C.request(C.root + '/catalog-summary').then(data => {
      units = data.units || {}; summaryReady = true; C.setRenderer(render);
    }).catch(() => { signature = ''; }).finally(() => { loading = false; });
  }
  function rowActions(p) {
    return '<div class="catalogActions"><button class="button catalogPublish" data-action="publish" title="Publicar no Discord">' + icon('send') + '<span>Publicar</span></button>' +
      '<button class="smallIcon" type="button" data-menu="' + esc(p.id) + '" aria-label="Ações de ' + esc(p.name) + '" title="Mais ações">' + icon('ellipsis') + '</button></div>';
  }
  function badge(p) {
    return '<span class="catalogBadge ' + status(p) + '">' + (p.active === false ? 'Pausado' : 'Ativo') + '</span>';
  }
  function stockBadge(p) {
    const n = stock(p);
    return '<span class="catalogStock ' + (n === 0 ? 'out' : n <= 3 ? 'low' : '') + '">' + stockLabel(p) + '</span>';
  }
  function render() {
    if (!C.bot) {
      $('productsHost').innerHTML = '<div class="catalogSkeleton" aria-label="Carregando produtos"><span></span><span></span><span></span></div>';
      return;
    }
    C.categoryOptions();
    const avatar = document.querySelector('.instanceSelect .botAvatar');
    const avatarUrl = C.bot.settings?.discordBotAvatarUrl;
    if (avatar && avatarUrl && avatar.dataset.url !== avatarUrl) {
      avatar.dataset.url = avatarUrl;
      const img = document.createElement('img'); img.src = avatarUrl; img.alt = '';
      img.onerror = () => { avatar.textContent = 'N'; };
      avatar.replaceChildren(img);
    }
    const all = C.products, term = $('productSearch').value.trim().toLowerCase(), category = $('categoryFilter').value;
    const filter = $('productStatusFilter').value, sort = $('productSort').value;
    count.textContent = String(all.length);
    const finite = all.filter(p => p.stockMode === 'finite').reduce((n,p) => n + stock(p), 0);
    metrics.innerHTML = [['package','Produtos',all.length],['circle-check','Ativos',all.filter(p => p.active !== false).length],
      ['boxes','Estoque',finite + (all.some(p => p.stockMode !== 'finite') ? ' + ilimitado' : '')],
      ['shopping-bag','Unidades vendidas',summaryReady ? all.reduce((n,p) => n + sold(p), 0) : '—']]
      .map(([i,label,value]) => '<div class="catalogMetric"><span>' + icon(i) + '</span><div><small>' + label + '</small><b>' + value + '</b></div></div>').join('');
    tabs.innerHTML = states.map(([key,label]) => '<button type="button" data-filter="' + key + '" class="' + (filter === key ? 'active' : '') + '">' + label + '</button>').join('');
    visible = all.filter(p => (!term || [p.name,p.description,p.category].some(v => String(v || '').toLowerCase().includes(term))) &&
      (!category || p.category === category) && (filter === 'all' || (filter === 'out' ? stock(p) === 0 : status(p) === filter)));
    visible.sort((a,b) => sort === 'priceAsc' ? a.price-b.price : sort === 'priceDesc' ? b.price-a.price : sort === 'sales' ? sold(b)-sold(a) : String(a.name).localeCompare(String(b.name),'pt-BR'));
    $('bulkToolbar').hidden = !C.selected.size;
    $('selectedCount').textContent = C.selected.size + ' selecionado(s)';
    $('selectAll').checked = Boolean(visible.length && visible.every(p => C.selected.has(p.id)));
    const check = p => '<input class="checkbox productCheck" type="checkbox" aria-label="Selecionar ' + esc(p.name) + '" ' + (C.selected.has(p.id) ? 'checked' : '') + '>';
    const image = p => p.imageUrl ? '<span class="catalogImage"><img src="' + esc(p.imageUrl) + '" alt="" loading="lazy"></span>' : '<span class="catalogImage">' + icon('package') + '</span>';
    const host = $('productsHost');
    if (!visible.length) {
      host.innerHTML = '<div class="catalogEmpty">' + icon('package-open') + '<h2>' + (all.length ? 'Nenhum resultado' : 'Seu catálogo começa aqui') + '</h2><p>' +
        (all.length ? 'Experimente outro filtro ou pesquisa.' : 'Crie um produto para começar a vender no Discord.') + '</p>' +
        (all.length ? '' : '<button class="button primary" data-create>' + icon('plus') + 'Criar produto</button>') + '</div>';
    } else if (C.mode === 'grid') {
      host.innerHTML = '<div class="premiumGrid">' + visible.map(p => '<article class="premiumProduct" data-product="' + esc(p.id) + '">' +
        '<div class="cardTop">' + check(p) + image(p) + badge(p) + '</div><div class="cardInfo"><small>' + esc(p.category || 'Sem categoria') + '</small><h3>' + esc(p.name) + '</h3><strong>' + C.brl.format(Number(p.price)||0) + '</strong>' +
        '<div class="cardStats"><span>Estoque ' + stockLabel(p) + '</span><span>' + sold(p) + ' vendidos</span></div>' + rowActions(p) + '</div></article>').join('') + '</div>';
    } else {
      host.innerHTML = '<div class="catalogTable"><table class="table"><thead><tr><th><input type="checkbox" class="checkbox" data-select-visible aria-label="Selecionar resultados" ' + (visible.every(p => C.selected.has(p.id)) ? 'checked' : '') + '></th><th>Produto</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Vendidos</th><th>Status</th><th>Ações</th></tr></thead><tbody>' +
        visible.map(p => '<tr data-product="' + esc(p.id) + '"><td>' + check(p) + '</td><td><div class="catalogCell">' + image(p) + '<span><b>' + esc(p.name) + '</b><small>' + esc(p.description || 'Sem descrição') + '</small></span></div></td><td>' + esc(p.category || '—') + '</td><td class="priceCell">' + C.brl.format(Number(p.price)||0) + '</td><td>' + stockBadge(p) + '</td><td>' + sold(p) + '</td><td>' + badge(p) + '</td><td>' + rowActions(p) + '</td></tr>').join('') + '</tbody></table></div>';
    }
    host.querySelectorAll('.catalogImage img').forEach(img => img.addEventListener('error', () => { img.parentElement.innerHTML = icon('package'); C.icons(); }, { once: true }));
    C.icons(); refreshSummary();
  }
  tabs.addEventListener('click', e => {
    const button = e.target.closest('[data-filter]'); if (!button) return;
    const select = $('productStatusFilter');
    if (![...select.options].some(o => o.value === 'out')) select.add(new Option('Sem estoque','out'));
    select.value = button.dataset.filter; render();
  });
  function closeMenu() { menu?.remove(); menu = null; }
  function showMenu(anchor, p) {
    closeMenu(); menu = document.createElement('div'); menu.className = 'catalogMenu'; menu.setAttribute('role','menu');
    const options = [['edit','Editar produto','pencil'],['publish','Publicar no Discord','send'],['stock','Gerenciar estoque','boxes'],
      ['publications','Gerenciar publicações','panels-top-left'],['duplicate','Duplicar produto','copy'],
      ['toggle',p.active === false ? 'Ativar produto' : 'Pausar produto','pause'],['copy-link','Copiar link','link-2'],['delete','Excluir produto','trash-2']];
    menu.innerHTML = options.map(([action,label,i]) => '<button type="button" role="menuitem" data-choice="' + action + '" class="' + (action === 'delete' ? 'danger' : '') + '">' + icon(i) + label + '</button>').join('');
    document.body.append(menu); const rect = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.right - 210, innerWidth - 218)) + 'px';
    menu.style.top = Math.max(8, Math.min(rect.bottom + 5, innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.addEventListener('click', e => {
      const action = e.target.closest('[data-choice]')?.dataset.choice; if (!action) return;
      closeMenu();
      if (action === 'publications') return openPublications(p);
      if (action === 'publish') return window.nexPayPublish('product', p.id);
      const row = [...$('productsHost').querySelectorAll('[data-product]')].find(r => r.dataset.product === p.id);
      const trigger = document.createElement('button'); trigger.dataset.action = action; trigger.hidden = true; row.append(trigger); trigger.click(); trigger.remove();
    });
    C.icons(); menu.querySelector('button')?.focus();
  }
  async function openPublications(p) {
    const drawer = document.createElement('dialog'); drawer.className = 'publicationDrawer';
    drawer.innerHTML = '<div class="drawerHeader"><div><small>Produto</small><h2>Publicações</h2><p>' + esc(p.name) + '</p></div><button class="smallIcon" data-dismiss aria-label="Fechar">' + icon('x') + '</button></div><div class="drawerBody"></div><div class="drawerFooter"><button class="button primary" data-new>' + icon('plus') + 'Nova publicação</button></div>';
    document.body.append(drawer); const body = drawer.querySelector('.drawerBody');
    drawer.querySelector('[data-dismiss]').onclick = () => drawer.close();
    drawer.querySelector('[data-new]').onclick = () => { drawer.close(); window.nexPayPublish('product', p.id); };
    drawer.addEventListener('close', () => drawer.remove(), { once: true });
    async function load() {
      body.textContent = 'Carregando publicações…';
      try {
        const data = await C.request(C.root + '/publications?productId=' + encodeURIComponent(p.id));
        body.replaceChildren();
        if (!data.rows.length) body.textContent = 'Nenhuma publicação neste servidor.';
        const groups = new Map();
        for (const pub of data.rows) {
          const key = pub.guildId + '/' + pub.channelId;
          if (!groups.has(key)) groups.set(key, []); groups.get(key).push(pub);
        }
        for (const entries of groups.values()) {
          const group = document.createElement('section'); group.className = 'drawerGroup';
          const title = document.createElement('h3'); title.textContent = '#' + entries[0].channelName;
          const sub = document.createElement('small'); sub.textContent = entries[0].guildName + ' · ' + entries.length + ' publicação(ões)';
          group.append(title, sub);
          for (const pub of entries) {
            const item = document.createElement('div'); item.className = 'drawerEntry';
            const date = document.createElement('span'); date.textContent = pub.createdAt ? new Date(pub.createdAt).toLocaleString('pt-BR') : 'Data indisponível'; item.append(date);
            if (!pub.missing) {
              const link = document.createElement('a'); link.textContent = 'Abrir no Discord'; link.target = '_blank'; link.rel = 'noopener';
              link.href = 'https://discord.com/channels/' + pub.guildId + '/' + pub.channelId + '/' + pub.messageId; item.append(link);
            } else item.append('Mensagem apagada');
            for (const [action,label] of [['refresh','Atualizar'],['remove','Remover']]) {
              const button = document.createElement('button'); button.className = 'button'; button.textContent = label;
              button.disabled = action === 'refresh' && Boolean(pub.missing);
              button.onclick = async () => {
                if (action === 'remove' && !await window.uiConfirm('Remover esta publicação do Discord?')) return;
                button.disabled = true;
                try { await C.request(C.root + '/publications/' + encodeURIComponent(pub.id) + '/' + action, { method: 'POST', body: '{}' }); C.toast('Publicação atualizada.'); await load(); }
                catch (error) { C.toast(error.message,'error'); button.disabled = false; }
              };
              item.append(button);
            }
            group.append(item);
          }
          body.append(group);
        }
      } catch (error) { body.textContent = error.message; }
    }
    drawer.showModal(); C.icons(); void load();
  }
  page.addEventListener('click', e => {
    if (e.target.closest('[data-create]')) $('createProduct').click();
    const anchor = e.target.closest('[data-menu]');
    if (anchor) { e.stopPropagation(); const p = C.products.find(p => p.id === anchor.dataset.menu); if (p) showMenu(anchor,p); }
  });
  $('productsHost').addEventListener('change', e => {
    if (e.target.matches('[data-select-visible]')) C.selectVisible(e.target.checked ? visible.map(p => p.id) : []);
    else if (e.target.matches('.productCheck')) queueMicrotask(() => {
      $('bulkToolbar').hidden = !C.selected.size; $('selectAll').checked = Boolean(visible.length && visible.every(p => C.selected.has(p.id)));
    });
  });
  document.addEventListener('click', e => { if (menu && !menu.contains(e.target) && !e.target.closest('[data-menu]')) closeMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('scroll', closeMenu, true);
  C.setRenderer(render); render();
  setInterval(() => { if (!document.hidden) refreshSummary(true); }, 60000);
})();
