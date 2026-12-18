document.querySelectorAll('.mobile-nav nav a').forEach(link => {
  link.addEventListener('click', () => { link.closest('details').open = false; });
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') document.querySelectorAll('.mobile-nav[open]').forEach(menu => { menu.open = false; });
});
