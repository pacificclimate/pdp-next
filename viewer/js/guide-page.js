import '../styles/guide.css';
import { loadExternalText } from './external-text.js';
import { renderGuide } from './guide-content.js';

const main = document.querySelector('main[data-guide]');
loadExternalText().then((text) => {
  const guide = text.guides[main.dataset.guide];
  renderGuide(main, guide);
  document.title = guide.title;
}).catch((error) => {
  console.error('Could not load guide:', error);
  main.textContent = 'The guide could not be loaded. Please refresh and try again.';
});
