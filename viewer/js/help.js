import { loadExternalText } from './external-text.js';
import { renderGuide } from './guide-content.js';

export function initHelpGuide() {
  const button = document.getElementById('helpBtn');
  const dialog = document.getElementById('helpDialog');
  const content = document.getElementById('helpContent');
  if (!button || !dialog || !content) return;

  const populate = async () => {
    try {
      const text = await loadExternalText();
      button.title = text.help.buttonLabel;
      button.setAttribute('aria-label', text.help.buttonLabel);
      document.getElementById('helpDialogTitle').textContent = text.help.dialogTitle;
      dialog.querySelector('button[type="submit"]').setAttribute('aria-label', text.help.closeLabel);
      renderGuide(content, text.guides.howTo, { newTab: true });
    } catch (error) {
      console.error('Could not load portal help:', error);
      content.textContent = 'Help could not be loaded. Please close it and try again.';
    }
  };
  content.textContent = 'Loading guide…';
  populate();

  button.addEventListener('click', () => {
    dialog.showModal();
    populate();
  });
  dialog.addEventListener('close', () => button.focus());
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
}
