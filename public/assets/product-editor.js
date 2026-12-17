(() => {
  const dialog = document.getElementById('productEditor');
  if (!dialog) return;
  const form = document.getElementById('productForm');
  // Group related fields without changing the submission contract.
  const moveField = (id, panel) => {
    const field = document.getElementById(id)?.closest('.field');
    if (field) dialog.querySelector('[data-editor-panel="' + panel + '"] .fieldGrid')?.append(field);
  };
  moveField('editCategory', 'pricing');
  moveField('editImage', 'custom'); moveField('editBanner', 'custom');
  const delivery = dialog.querySelector('[data-editor-panel="delivery"]');
  const stockGrid = dialog.querySelector('[data-editor-panel="stock"] .fieldGrid');
  if (delivery && stockGrid) {
    stockGrid.append(...delivery.querySelector('.fieldGrid').children);
    delivery.remove(); dialog.querySelector('[data-tab="delivery"]')?.remove();
  }
  const tabs = [...dialog.querySelectorAll('[data-tab]')];
  const get = id => document.getElementById(id);
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const media = document.createElement('img');
  media.className = 'previewMedia'; media.alt = 'Imagem da publicação'; media.hidden = true;
  get('previewCard').append(media);
  media.addEventListener('error', () => { media.hidden = true; });
  function refresh() {
    get('previewName').textContent = get('editName').value.trim() || 'Nome do produto';
    get('previewDescription').textContent = get('editDescription').value.trim() || 'A descrição aparece aqui.';
    const price = Number(get('editPrice').value);
    get('previewPrice').textContent = money.format(Number.isFinite(price) ? price : 0);
    get('previewCard').style.borderLeftColor = get('editEmbedColor').value;
    const image = get('editImage').value.trim() || get('editBanner').value.trim();
    if (/^https?:\/\//i.test(image)) {
      if (media.getAttribute('src') !== image) { media.hidden = false; media.src = image; }
    } else { media.hidden = true; media.removeAttribute('src'); }
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.classList.contains('active'))));
  }
  form.addEventListener('input', refresh);
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', refresh);
    tab.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.click();
      next.focus();
    });
  });
  // Reveal the section containing an invalid field before asking the browser to focus it.
  form.addEventListener('submit', event => {
    const invalid = [...form.elements].find(field => field.willValidate && !field.validity.valid);
    if (!invalid) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const panel = invalid.closest('[data-editor-panel]');
    if (panel) tabs.find(tab => tab.dataset.tab === panel.dataset.editorPanel)?.click();
    invalid.reportValidity();
  }, true);
  new MutationObserver(refresh).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  refresh();
})();
