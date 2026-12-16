'use strict';
if (window.lucide && window.lucide.icons) {
  const createIcons = window.lucide.createIcons;
  window.lucide.createIcons = (options = {}) => createIcons({ icons: window.lucide.icons, ...options });
}
