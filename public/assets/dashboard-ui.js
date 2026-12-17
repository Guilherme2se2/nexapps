(() => {
  function dialog(title, message, { prompt = false, danger = false } = {}) {
    return new Promise(resolve => {
      const box = document.createElement('dialog');
      box.className = 'premiumDialog';
      const form = document.createElement('form');
      const heading = document.createElement('h2'); heading.textContent = title;
      const text = document.createElement('p'); text.textContent = message;
      const actions = document.createElement('div'); actions.className = 'dialogActions';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'button'; cancel.textContent = 'Cancelar';
      const accept = document.createElement('button'); accept.type = 'submit'; accept.className = 'button ' + (danger ? 'danger' : 'primary'); accept.textContent = prompt ? 'Enviar' : 'Confirmar';
      let input;
      form.append(heading, text);
      if (prompt) {
        input = document.createElement('textarea'); input.className = 'control'; input.required = true; input.maxLength = 1500;
        input.setAttribute('aria-label', message); form.append(input);
      }
      actions.append(cancel, accept); form.append(actions); box.append(form); document.body.append(box);
      let result = prompt ? null : false;
      cancel.onclick = () => box.close();
      form.onsubmit = event => { event.preventDefault(); result = prompt ? input.value : true; box.close(); };
      box.addEventListener('close', () => { box.remove(); resolve(result); }, { once: true });
      box.showModal(); (input || cancel).focus();
    });
  }
  window.uiConfirm = message => dialog('Confirmar ação', message, { danger: true });
  window.uiPrompt = (title, message) => dialog(title, message, { prompt: true });
})();
