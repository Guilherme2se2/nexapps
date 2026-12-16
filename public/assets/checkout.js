/* =========================================================
   Nex Pay — checkout público (Pix via StorM Wallet)
   Fluxo real: produto/link → dados → cobrança → QR → confirmação.
   ========================================================= */
(function () {
  'use strict';

  /* ------------------------------ Helpers ------------------------------ */
  var BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function money(n) { return BRL.format(Number(n) || 0); }
  function $(id) { return document.getElementById(id); }

  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'class') node.className = v;
        else if (k === 'hidden') node.hidden = !!v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v);
      });
    }
    Array.prototype.slice.call(arguments, 2).flat(Infinity).forEach(function (c) {
      if (c === null || c === undefined) return;
      node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return node;
  }

  function icon(name) { return h('i', { 'data-lucide': name }); }
  function refreshIcons() { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); }

  function onlyDigits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
  function maskCpf(v) {
    var d = onlyDigits(v).slice(0, 11);
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  function isValidCpf(v) {
    var d = onlyDigits(v);
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    for (var t = 9; t < 11; t++) {
      var sum = 0;
      for (var i = 0; i < t; i++) sum += Number(d.charAt(i)) * (t + 1 - i);
      if (Number(d.charAt(t)) !== ((sum * 10) % 11) % 10) return false;
    }
    return true;
  }

  function request(method, url, body) {
    return fetch(url, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin'
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok || !data || typeof data !== 'object') {
          var messages = {
            401: 'Sua sessão expirou. Entre com Discord novamente.',
            403: 'A solicitação foi recusada. Atualize a página e entre novamente.',
            429: 'Muitas tentativas. Aguarde um momento antes de tentar novamente.',
            502: 'O serviço de pagamentos não respondeu corretamente.',
            503: 'O serviço está temporariamente indisponível.',
            504: 'O serviço de pagamentos demorou para responder.'
          };
          var message = data && typeof data.error === 'string' ? data.error :
            (messages[res.status] || 'O servidor retornou uma resposta inesperada.');
          var err = new Error(message + ' (HTTP ' + res.status + ')');
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }).catch(function (err) {
      if (err instanceof TypeError) {
        throw new Error('Não foi possível conectar ao servidor. Verifique sua conexão antes de tentar novamente.');
      }
      throw err;
    });
  }

  /* -------------------------------- Estado -------------------------------- */
  var panel = $('ckPanel');
  var stepsEl = $('ckSteps');
  var state = {
    product: null,
    botInstanceId: null,
    sellerBotId: null,
    botProductMode: false,
    amount: null,
    linkId: null,
    coupon: null,
    quantity: 1,
    pendingCoupon: '',
    customer: null,
    order: null,
    paymentsEnabled: true,
    timers: { poll: null, tick: null }
  };

  function total() { return Math.max(0, (state.amount || 0) - (state.coupon ? state.coupon.discount : 0)); }

  function stopTimers() {
    if (state.timers.poll) { clearInterval(state.timers.poll); state.timers.poll = null; }
    if (state.timers.tick) { clearInterval(state.timers.tick); state.timers.tick = null; }
  }

  function setStep(n) {
    if (!stepsEl) return;
    Array.prototype.forEach.call(stepsEl.children, function (li) {
      var step = Number(li.getAttribute('data-step'));
      li.classList.toggle('on', step === n);
      li.classList.toggle('done', step < n);
    });
  }

  function renderSummary() {
    var p = state.product;
    $('sumProduct').textContent = p ? p.name : 'Checkout';
    $('sumDesc').textContent = p ? (p.description || '') : 'Escolha um produto para continuar.';
    $('sumSubtotal').textContent = p ? money(state.amount) : '—';
    var disc = state.coupon ? state.coupon.discount : 0;
    var row = $('sumDiscRow');
    if (disc > 0) {
      row.hidden = false;
      $('sumCoupon').textContent = state.coupon.code;
      $('sumDiscount').textContent = '- ' + money(disc);
    } else {
      row.hidden = true;
    }
    $('sumTotal').textContent = p ? money(state.amount - disc) : '—';
  }

  function alertBox(type, message) {
    var box = h('div', { class: 'alert alert-' + type, text: message });
    return box;
  }

  /* ------------------------------- Estados ------------------------------- */
  function renderLoading() {
    setStep(1);
    panel.innerHTML = '';
    panel.appendChild(h('div', { class: 'ck-skel' },
      h('div', { class: 'skel skel-title' }),
      h('div', { class: 'skel skel-line' }),
      h('div', { class: 'skel skel-line', style: 'width:70%' }),
      h('div', { class: 'skel skel-block' })
    ));
  }

  function renderUnavailable(message) {
    setStep(1);
    panel.innerHTML = '';
    panel.appendChild(h('div', { class: 'ck-state' },
      h('span', { class: 'ck-state-ic warn', html: '<i data-lucide="alert-triangle"></i>' }),
      h('h3', { text: 'Pagamento indisponível' }),
      h('p', { class: 'muted', text: message }),
      h('a', { class: 'btn btn-ghost', href: '/', text: 'Voltar ao site' })
    ));
    refreshIcons();
  }

  function renderError(message, retryLabel, retryFn) {
    setStep(1);
    panel.innerHTML = '';
    var actions = h('div', { class: 'ck-state-actions' });
    if (retryFn) actions.appendChild(h('button', { class: 'btn btn-primary', onclick: retryFn }, icon('rotate-ccw'), h('span', { text: retryLabel || 'Tentar novamente' })));
    actions.appendChild(h('a', { class: 'btn btn-ghost', href: '/', text: 'Voltar ao site' }));
    panel.appendChild(h('div', { class: 'ck-state' },
      h('span', { class: 'ck-state-ic bad', html: '<i data-lucide="x-circle"></i>' }),
      h('h3', { text: 'Não foi possível continuar' }),
      h('p', { class: 'muted', text: message }),
      actions
    ));
    refreshIcons();
  }

  function renderPicker(products) {
    setStep(1);
    panel.innerHTML = '';
    var grid = h('div', { class: 'ck-products' });
    products.forEach(function (p) {
      grid.appendChild(h('button', {
        class: 'ck-product', type: 'button',
        onclick: function () { selectProduct(p); }
      },
        h('div', { class: 'ck-product-main' },
          h('b', { text: p.name }),
          h('span', { class: 'muted tiny', text: p.description || '' })
        ),
        h('span', { class: 'ck-product-price', text: money(p.price) })
      ));
    });
    panel.appendChild(h('div', { class: 'ck-head' },
      h('h3', { text: 'Escolha o produto' }),
      h('p', { class: 'muted', text: 'Selecione um item para finalizar a compra com Pix.' })
    ));
    panel.appendChild(grid);
    refreshIcons();
  }

  function renderForm() {
    setStep(1);
    panel.innerHTML = '';

    var nameInput = h('input', { class: 'input', id: 'ckName', placeholder: 'Como no documento', autocomplete: 'name', value: state.customer ? state.customer.name : '' });
    var emailInput = h('input', { class: 'input', id: 'ckEmail', type: 'email', placeholder: 'voce@email.com.br', autocomplete: 'email', value: state.customer ? state.customer.email : '' });
    var documentInput = h('input', { class: 'input', id: 'ckDocument', inputmode: 'numeric', autocomplete: 'off', placeholder: '000.000.000-00', value: state.customer && state.customer.document ? maskCpf(state.customer.document) : '', oninput: function () { documentInput.value = maskCpf(documentInput.value); } });
    var couponInput = h('input', { class: 'input', id: 'ckCoupon', placeholder: 'CUPOM', style: 'text-transform:uppercase', value: state.coupon ? state.coupon.code : '' });
    var couponMsg = h('div', { class: 'ck-coupon-msg' });
    var errBox = h('div', {});
    var submit = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' },
      icon('qr-code'), h('span', { text: 'Gerar Pix de ' + money(total()) }));

    function showError(message) {
      errBox.innerHTML = '';
      if (message) errBox.appendChild(alertBox('danger', message));
    }

    function applyCoupon() {
      couponMsg.innerHTML = '';
      var code = couponInput.value.trim().toUpperCase();
      if (!code) { state.coupon = null; renderSummary(); return; }
      var btn = couponInput.nextElementSibling;
      btn.disabled = true;
      request('POST', '/api/public/coupon', { productId: state.product.id, botInstanceId: state.botProductMode ? state.sellerBotId : null, botProductId: state.botProductMode ? state.product.id : null, quantity: state.quantity, linkId: state.linkId || null, code: code })
        .then(function (res) {
          state.coupon = { code: res.coupon.code, discount: res.discount };
          couponMsg.appendChild(h('span', { class: 'ck-coupon-ok', text: 'Cupom aplicado · ' + money(res.discount) + ' de desconto' }));
          renderSummary();
          refreshSubmitLabel();
        })
        .catch(function (err) {
          state.coupon = null;
          couponMsg.appendChild(h('span', { class: 'ck-coupon-error', text: err.message }));
          renderSummary();
          refreshSubmitLabel();
        })
        .then(function () { btn.disabled = false; });
    }

    function refreshSubmitLabel() {
      submit.querySelector('span').textContent = 'Gerar Pix de ' + money(total());
    }

    var form = h('form', { class: 'ck-form', novalidate: 'novalidate', onsubmit: function (ev) {
      ev.preventDefault();
      showError('');
      nameInput.classList.remove('invalid');
      emailInput.classList.remove('invalid');
      documentInput.classList.remove('invalid');
      var name = nameInput.value.trim();
      var email = emailInput.value.trim();
      var document = onlyDigits(documentInput.value);
      if (name.length < 3) { nameInput.classList.add('invalid'); nameInput.focus(); return showError('Informe o seu nome completo.'); }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { emailInput.classList.add('invalid'); emailInput.focus(); return showError('Informe um e-mail válido para receber o comprovante.'); }
      if (!isValidCpf(document)) { documentInput.classList.add('invalid'); documentInput.focus(); return showError('Informe um CPF válido para gerar o Pix.'); }
      createPayment({ name: name, email: email, document: document }, submit, showError);
    } },
      h('div', { class: 'ck-head' },
        h('h3', { text: 'Seus dados' }),
        h('p', { class: 'muted', text: 'Usamos apenas para identificar o pagamento e enviar o comprovante.' })
      ),
      h('div', { class: 'field' }, h('label', { text: 'Nome completo' }), nameInput),
      h('div', { class: 'field' }, h('label', { text: 'E-mail' }), emailInput),
      h('div', { class: 'field' }, h('label', { text: 'CPF' }), documentInput),
      h('div', { class: 'field' },
        h('label', { text: 'Cupom de desconto' }),
        h('div', { class: 'ck-coupon' }, couponInput, h('button', { class: 'btn btn-ghost', type: 'button', text: 'Aplicar', onclick: applyCoupon })),
        couponMsg
      ),
      h('div', { class: 'field' },
        h('label', { text: 'Forma de pagamento' }),
        h('div', { class: 'ck-methods' },
          h('label', { class: 'ck-method on' }, h('input', { type: 'radio', name: 'ckMethod', value: 'PIX', checked: true }),
            h('span', { class: 'ck-method-body' }, h('b', { text: 'Pix' }), h('small', { text: 'Pagamento instantâneo' }))),
          h('label', { class: 'ck-method is-off' }, h('input', { type: 'radio', name: 'ckMethod', value: 'CREDIT_CARD', disabled: true }),
            h('span', { class: 'ck-method-body' }, h('b', { text: 'Cartão de crédito' }), h('small', { text: 'Indisponível neste checkout' }))),
          h('label', { class: 'ck-method is-off' }, h('input', { type: 'radio', name: 'ckMethod', value: 'BOLETO', disabled: true }),
            h('span', { class: 'ck-method-body' }, h('b', { text: 'Boleto' }), h('small', { text: 'Indisponível neste checkout' })))
        )
      ),
      errBox,
      submit
    );

    panel.appendChild(form);
    if (state.pendingCoupon) {
      couponInput.value = state.pendingCoupon;
      state.pendingCoupon = '';
      applyCoupon();
    }
    refreshIcons();
  }

  /* --------------------------- Criação da cobrança --------------------------- */
  function createPayment(customer, submitBtn, showError) {
    var original = submitBtn.querySelector('span').textContent;
    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Gerando cobrança…';
    state.customer = customer;
    request('POST', '/api/checkout', {
      productId: state.product.id,
      botInstanceId: state.botProductMode ? state.sellerBotId : state.botInstanceId,
      botProductId: state.botProductMode ? state.product.id : null,
      quantity: state.quantity,
      linkId: state.linkId || null,
      name: customer.name,
      email: customer.email,
      document: customer.document,
      coupon: state.coupon ? state.coupon.code : ''
    }).then(function (res) {
      state.order = res;
      renderPay();
    }).catch(function (err) {
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = original;
      if (err.status === 401 && state.product && state.product.kind === 'bot-plan') {
        window.location.assign('/auth/discord?return=' + encodeURIComponent(window.location.pathname + window.location.search));
        return;
      }
      if (/cupom/i.test(err.message)) { state.coupon = null; renderSummary(); renderForm(); return; }
      showError(err.message);
    });
  }

  /* ------------------------------- Pagamento ------------------------------- */
  function renderPay() {
    setStep(2);
    stopTimers();
    panel.innerHTML = '';
    var o = state.order;

    var qrHost = h('div', { class: 'ck-qr' });
    var pix = o.pixCopyPaste || '';
    if (o.qrCodeBase64) {
      var src = String(o.qrCodeBase64);
      qrHost.appendChild(h('img', { alt: 'QR Code do Pix', src: src.indexOf('data:') === 0 ? src : 'data:image/png;base64,' + src }));
    } else if (o.qrCodeUrl) {
      qrHost.appendChild(h('img', { alt: 'QR Code do Pix', src: o.qrCodeUrl }));
    } else if (pix && window.QRCode && typeof window.QRCode.toCanvas === 'function') {
      var canvas = h('canvas', { width: 240, height: 240 });
      qrHost.appendChild(canvas);
      window.QRCode.toCanvas(canvas, pix, { width: 240, margin: 1, color: { dark: '#000000', light: '#ffffff' } }, function () { /* silencioso */ });
    } else {
      qrHost.appendChild(h('div', { class: 'ck-qr-empty', text: 'QR Code indisponível — copie o código Pix abaixo.' }));
    }

    var copyBtn = h('button', {
      class: 'btn btn-ghost btn-block', type: 'button',
      onclick: function () { copyText(pix, copyBtn); }
    }, icon('copy'), h('span', { text: 'Copiar código Pix' }));

    var statusPill = h('div', { class: 'ck-status' }, h('span', { class: 'spinner' }), h('span', { text: 'Aguardando pagamento' }));
    var countdownEl = h('div', { class: 'ck-countdown' });

    var checkBtn = h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: function () { checkStatus(true); } },
      icon('refresh-cw'), h('span', { text: 'Já fiz o pagamento' }));

    var backBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { stopTimers(); renderForm(); } },
      icon('arrow-left'), h('span', { text: 'Alterar dados' }));

    panel.appendChild(h('div', { class: 'ck-head ck-head-row' },
      h('div', {}, h('h3', { text: 'Pague com Pix' }), h('p', { class: 'muted', text: 'Abra o app do seu banco, escaneie o QR Code ou use o copia-e-cola.' })),
      backBtn
    ));

    panel.appendChild(h('div', { class: 'ck-pay' },
      qrHost,
      h('div', { class: 'ck-pay-info' },
        statusPill,
        countdownEl,
        h('div', { class: 'ck-pix-box' }, h('code', { text: pix || 'Código Pix indisponível.' })),
        pix ? copyBtn : null,
        checkBtn
      )
    ));

    panel.appendChild(h('p', { class: 'ck-ref muted tiny', html: 'Pedido <span class="mono">' + escapeHtml(o.orderId) + '</span> · ' + money(o.amount) }));

    refreshIcons();

    // Countdown até o vencimento
    var expiresAt = o.expiresAt ? Date.parse(o.expiresAt) : Date.now() + 30 * 60000;
    var tick = function () {
      var left = expiresAt - Date.now();
      if (left <= 0) {
        countdownEl.textContent = 'Cobrança expirada';
        countdownEl.classList.add('is-expired');
        clearInterval(state.timers.tick); state.timers.tick = null;
        clearInterval(state.timers.poll); state.timers.poll = null;
        renderError('O tempo para pagamento expirou. Gere uma nova cobrança para tentar de novo.', 'Gerar nova cobrança', function () { state.order = null; renderForm(); });
        return;
      }
      var totalSec = Math.floor(left / 1000);
      var mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
      var ss = String(totalSec % 60).padStart(2, '0');
      countdownEl.textContent = 'Expira em ' + mm + ':' + ss;
    };
    tick();
    state.timers.tick = setInterval(tick, 1000);

    // Polling de status
    state.timers.poll = setInterval(function () { checkStatus(false); }, 4000);
    checkStatus(false);

    function checkStatus(manual) {
      if (!state.order) return;
      if (manual) { checkBtn.disabled = true; }
      request('GET', '/api/public/checkout/' + encodeURIComponent(state.order.orderId))
        .then(function (res) {
          if (manual) { checkBtn.disabled = false; }
          var st = res.order.status;
          if (st === 'approved') { stopTimers(); renderPaid(res.order); return; }
          if (st === 'canceled' || st === 'refused') {
            stopTimers();
            renderError('Esta cobrança foi recusada, cancelada ou expirou sem pagamento.', 'Gerar nova cobrança', function () { state.order = null; renderForm(); });
            return;
          }
          if (manual) {
            statusPill.classList.add('ck-flash');
            setTimeout(function () { statusPill.classList.remove('ck-flash'); }, 600);
          }
        })
        .catch(function () { if (manual) { checkBtn.disabled = false; } });
    }
  }

  function renderPaid(order, instanceResolved) {
    setStep(3);
    stopTimers();
    if (order.botPlan && !order.botInstanceId && !instanceResolved) {
      request('GET', '/api/my-bots/orders/' + encodeURIComponent(order.id) + '/instance')
        .then(function (data) { renderPaid(Object.assign({}, order, { botInstanceId: data.botInstanceId }), true); })
        .catch(function () { renderPaid(order, true); });
      return;
    }
    panel.innerHTML = '';
    panel.appendChild(h('div', { class: 'ck-state' },
      h('span', { class: 'ck-state-ic ok', html: '<i data-lucide="check"></i>' }),
      h('h3', { text: 'Pagamento confirmado' }),
      h('p', { class: 'muted', text: order.botPlan
        ? 'Seu pagamento foi confirmado. Configure o token e o ID do seu bot Discord para adicioná-lo ao servidor.'
        : 'Recebemos o seu Pix. O comprovante foi enviado para ' + (state.customer ? state.customer.email : 'o seu e-mail') + '.' }),
      h('div', { class: 'ck-receipt' },
        row('Produto', order.productName),
        order.discount > 0 ? row('Desconto', '- ' + money(order.discount)) : null,
        row('Total pago', money(order.amount)),
        row('Forma', order.method || 'Pix'),
        row('Pedido', order.id, true)
      ),
      h('div', { class: 'ck-state-actions' },
        order.botPlan && order.botInstanceId ? h('a', { class: 'btn btn-ghost', href: '/configurar-bot?id=' + encodeURIComponent(order.botInstanceId) }, icon('settings'), h('span', { text: 'Configurar bot agora' })) : null,
        order.botPlan ? h('a', { class: 'btn btn-primary', href: '/meusbots' }, icon('bot'), h('span', { text: 'Ir para Meus Bots' })) : null,
        h('a', { class: 'btn ' + (order.botPlan ? 'btn-ghost' : 'btn-primary'), href: '/' }, icon('home'), h('span', { text: 'Voltar ao site' }))
      )
    ));
    refreshIcons();
  }

  function row(label, value, mono) {
    return h('div', { class: 'ck-receipt-row' },
      h('span', { class: 'muted', text: label }),
      h('b', { class: mono ? 'mono' : '', text: value })
    );
  }

  function copyText(text, btn) {
    var done = function () {
      var span = btn.querySelector('span');
      if (!span) return;
      var original = span.textContent;
      span.textContent = 'Código copiado';
      setTimeout(function () { span.textContent = original; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* silencioso */ }
    document.body.removeChild(ta);
  }

  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* --------------------------------- Init --------------------------------- */
  function selectProduct(product, amount) {
    state.product = product;
    state.amount = Number(amount) > 0 ? Number(amount) : Number(product.price) * (state.botProductMode ? state.quantity : 1);
    renderSummary();
    renderForm();
  }

  function init() {
    var params = new URLSearchParams(window.location.search);
    var linkId = params.get('link');
    var productId = params.get('produto') || params.get('product') || params.get('productId');
    state.botInstanceId = params.get('renew') || null;
    state.sellerBotId = params.get('bot') || null;
    state.quantity = Math.max(1, Math.min(100, Math.floor(Number(params.get('quantity')) || 1)));
    state.pendingCoupon = String(params.get('coupon') || '').slice(0, 40);

    renderLoading();

    request('GET', '/api/public/config')
      .then(function (cfg) { state.paymentsEnabled = cfg.paymentsEnabled !== false; })
      .catch(function () { /* segue para o fluxo normal */ })
      .then(function () {
        if (linkId) return loadLink(linkId);
        if (state.sellerBotId && productId) return loadBotProduct(state.sellerBotId, productId);
        if (productId) return loadProduct(productId);
        return loadPicker();
      })
      .catch(function (err) {
        if (err.status === 404) renderError(err.message);
        else renderError(err.message || 'Não foi possível carregar o checkout.');
      });
  }

  function loadLink(id) {
    return request('GET', '/api/public/payment-link/' + encodeURIComponent(id)).then(function (res) {
      state.linkId = res.link.id;
      return request('GET', '/api/public/products').then(function (data) {
        var product = data.products.filter(function (p) { return p.id === res.link.productId; })[0];
        if (!product) return renderError('O produto deste link não está mais disponível.');
        if (!state.paymentsEnabled) return renderUnavailable('Os pagamentos estão temporariamente indisponíveis. Tente novamente mais tarde.');
        selectProduct(product, res.link.amount);
      });
    });
  }

  function loadProduct(id) {
    return request('GET', '/api/public/products').then(function (data) {
      var product = data.products.filter(function (p) { return p.id === id; })[0];
      if (!product) return renderError('Produto não encontrado ou indisponível.');
      if (!state.paymentsEnabled) return renderUnavailable('Os pagamentos estão temporariamente indisponíveis. Tente novamente mais tarde.');
      if (product.kind === 'bot-plan') {
        return request('GET', '/api/auth/session').then(function (session) {
          if (!session.user || session.user.provider !== 'discord') {
            var next = window.location.pathname + window.location.search;
            window.location.assign('/auth/discord?return=' + encodeURIComponent(next));
            return;
          }
          selectProduct(product);
        });
      }
      selectProduct(product);
    });
  }

  function loadBotProduct(botId, productId) {
    return request('GET', '/api/public/bots/' + encodeURIComponent(botId) + '/products').then(function (data) {
      var product = (data.products || []).filter(function (p) { return p.id === productId; })[0];
      if (!product) return renderError('Produto do bot não encontrado ou indisponível.');
      if (!state.paymentsEnabled) return renderUnavailable('Os pagamentos estão temporariamente indisponíveis. Tente novamente mais tarde.');
      return request('GET', '/api/auth/session').then(function (session) {
        if (!session.user || session.user.provider !== 'discord') {
          var next = window.location.pathname + window.location.search;
          window.location.assign('/auth/discord?return=' + encodeURIComponent(next));
          return;
        }
        state.botProductMode = true;
        selectProduct(product);
      });
    });
  }

  function loadPicker() {
    return request('GET', '/api/public/products').then(function (data) {
      if (!state.paymentsEnabled) return renderUnavailable('Os pagamentos estão temporariamente indisponíveis. Tente novamente mais tarde.');
      if (!data.products.length) return renderError('Nenhum produto disponível para compra no momento.');
      state.products = data.products;
      renderSummary();
      renderPicker(data.products);
    });
  }

  init();
})();
