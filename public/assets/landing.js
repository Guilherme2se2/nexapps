/* =========================================================
   Nex Pay — interações da landing
   ========================================================= */
(function () {
  'use strict';

  /* --------------------------- Navbar --------------------------- */
  var nav = document.getElementById('nav');

  function updateNav() {
    if (!nav) return;
    if (window.scrollY > 8) {
      nav.classList.add('is-stuck');
    } else {
      nav.classList.remove('is-stuck');
    }
  }
  updateNav();
  window.addEventListener('scroll', updateNav, { passive: true });

  /* --------------------------- Burger --------------------------- */
  var burger = document.getElementById('burger');
  if (burger) {
    burger.addEventListener('click', function () {
      var mobile = document.querySelector('.nav-mobile');
      if (mobile) {
        var open = mobile.classList.toggle('is-open');
        burger.setAttribute('aria-expanded', String(open));
        burger.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
        return;
      }
      var target = document.getElementById('recursos');
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
  }

  var mobileNav = document.querySelector('.nav-mobile');
  function closeMobileNav() {
    if (!mobileNav || !burger) return;
    mobileNav.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
    burger.setAttribute('aria-label', 'Abrir menu');
  }
  if (mobileNav) mobileNav.addEventListener('click', function (event) {
    if (event.target.closest('a')) closeMobileNav();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeMobileNav();
  });
  window.matchMedia('(min-width: 901px)').addEventListener('change', closeMobileNav);

  /* --------------------------- Reveal --------------------------- */
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    reveals.forEach(function (el) { observer.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* -------------------------- Contadores -------------------------- */
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  function animateCount(el) {
    var target = parseFloat(el.getAttribute('data-count'));
    if (isNaN(target)) return;

    var div = parseFloat(el.getAttribute('data-div') || '1') || 1;
    var prefix = el.getAttribute('data-prefix') || '';
    var suffix = el.getAttribute('data-suffix') || '';
    var duration = 1500;
    var start = null;

    function format(value) {
      var num = value / div;
      var isWhole = Number.isInteger(num);
      return prefix + num.toLocaleString('pt-BR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: isWhole ? 0 : 2
      }) + suffix;
    }

    function frame(now) {
      if (start === null) start = now;
      var progress = Math.min((now - start) / duration, 1);
      var value = target * easeOutCubic(progress);
      el.textContent = format(value);
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        el.textContent = format(target);
      }
    }

    el.textContent = format(0);
    requestAnimationFrame(frame);
  }

  var counters = document.querySelectorAll('[data-count]');
  if ('IntersectionObserver' in window && counters.length) {
    var countObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCount(entry.target);
          countObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.3 });
    counters.forEach(function (el) { countObserver.observe(el); });
  } else {
    counters.forEach(animateCount);
  }

  /* ----------------------------- FAQ ----------------------------- */
  var faqItems = document.querySelectorAll('.faq-item');
  faqItems.forEach(function (item) {
    var question = item.querySelector('.faq-q');
    var answer = item.querySelector('.faq-a');
    if (!question || !answer) return;

    question.addEventListener('click', function () {
      var isOpen = item.classList.contains('on');

      faqItems.forEach(function (other) {
        other.classList.remove('on');
        var otherAnswer = other.querySelector('.faq-a');
        if (otherAnswer) otherAnswer.style.maxHeight = null;
      });

      if (!isOpen) {
        item.classList.add('on');
        answer.style.maxHeight = answer.scrollHeight + 'px';
      }
    });
  });

  /* ---------------------------- Ícones ---------------------------- */
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
})();
