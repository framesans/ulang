// Connects form submissions and cancel buttons to their dialogs.
import { $ } from '../utils/dom.js';

export function connectForm(formId, action, onSaved, focusId) {
  const form = $(formId);
  let pending = false;
  form.onsubmit = async event => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    const dialog = form.closest('dialog');
    const buttons = [...form.querySelectorAll('button')];
    const errorBox = form.querySelector('.error');
    const keepOpen = event => event.preventDefault();
    dialog.addEventListener('cancel', keepOpen);
    buttons.forEach(button => { button.disabled = true; });
    errorBox.textContent = '';
    try {
      await action(Object.fromEntries(new FormData(form)));
      dialog.close();
      onSaved();
      $(focusId ?? (formId === 'card-form' ? 'add' : 'new-deck')).focus();
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      pending = false;
      buttons.forEach(button => { button.disabled = false; });
      dialog.removeEventListener('cancel', keepOpen);
    }
  };
}

export function connectCancelButtons() {
  document.querySelectorAll('[data-close]').forEach(button => {
    button.onclick = () => button.closest('dialog').close();
  });
}
