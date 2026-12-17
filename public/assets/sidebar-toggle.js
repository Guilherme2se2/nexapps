(() => {
  const app = document.getElementById('app');
  const button = document.getElementById('sbCollapse') || document.getElementById('sidebarToggle');
  if (!app || !button) return;
  function update() {
    const collapsed = app.classList.contains('collapsed');
    const label = collapsed ? 'Expandir menu' : 'Recolher menu';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(!collapsed));
    button.title = label;
  }
  new MutationObserver(update).observe(app, { attributes: true, attributeFilter: ['class'] });
  update();
})();
