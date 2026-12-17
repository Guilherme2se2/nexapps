(() => {
  const button = document.getElementById('instanceButton');
  const select = document.getElementById('instanceSelect');
  if (!button || !select) return;
  const box = button.closest('.instanceBox');
  const menu = document.createElement('div');
  menu.className = 'instanceMenu';
  menu.hidden = true;
  menu.id = 'instanceMenu';
  box.append(menu);
  button.setAttribute('aria-controls', menu.id);
  button.setAttribute('aria-expanded', 'false');
  function close() {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }
  function open() {
    menu.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'instanceMenuHeading';
    heading.textContent = 'Suas instâncias';
    menu.append(heading);
    for (const option of select.options) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'instanceOption' + (option.selected ? ' selected' : '');
      item.textContent = option.textContent;
      item.addEventListener('click', () => {
        close();
        if (select.value !== option.value) {
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      menu.append(item);
    }
    if (!select.options.length) {
      const empty = document.createElement('div');
      empty.className = 'instanceMenuHeading';
      empty.textContent = 'Nenhuma instância carregada';
      menu.append(empty);
    }
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  }
  button.addEventListener('click', event => {
    event.stopImmediatePropagation();
    if (menu.hidden) open(); else close();
  }, true);
  document.addEventListener('click', event => { if (!box.contains(event.target)) close(); });
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) { close(); button.focus(); }
  });
})();
