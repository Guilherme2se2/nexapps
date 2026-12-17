(() => {
  const dialog = document.getElementById('productEditor');
  if (!dialog) return;
  const form = document.getElementById('productForm');
  const tabs = [...dialog.querySelectorAll('[data-tab]')];
  const get = id => document.getElementById(id);
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function refresh() {
    get('previewName').textContent = get('editName').value.trim() || 'Nome do produto';
    get('previewDescription').textContent = get('editDescription').value.trim() || 'A descrição aparece aqui.';
    const price = Number(get('editPrice').value);
    get('previewPrice').textContent = money.format(Number.isFinite(price) ? price : 0);
    get('previewCard').style.borderLeftColor = get('editEmbedColor').value;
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
