(function () {
  var app = document.querySelector('.botDashboard .app');
  var toggle = document.getElementById('mobileMenu');
  if (!app || !toggle) return;
  var backdrop = document.createElement('button');
  backdrop.type = 'button';
  backdrop.className = 'mobile-backdrop';
  backdrop.setAttribute('aria-label', 'Fechar menu');
  backdrop.hidden = true;
  document.body.appendChild(backdrop);
  function sync() {
    var open = app.classList.contains('mobileOpen') && window.matchMedia('(max-width: 760px)').matches;
    backdrop.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }
  function close() { app.classList.remove('mobileOpen'); sync(); }
  new MutationObserver(sync).observe(app, { attributes:true, attributeFilter:['class'] });
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.matchMedia('(max-width: 760px)').addEventListener('change', close);
  sync();
})();
