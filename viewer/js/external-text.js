const GUIDE_KEYS = ['howTo', 'bulkDownloads'];
const HELP_KEYS = ['buttonLabel', 'dialogTitle', 'closeLabel'];
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

function isInlineText(value) {
  return hasText(value) || (Array.isArray(value) && value.length > 0
    && value.every((part) => typeof part === 'string'
      || (['strong', 'code', 'link'].includes(part?.type) && hasText(part.text)
        && (part.type !== 'link' || hasText(part.href)))));
}

function isBlock(block) {
  switch (block?.type) {
  case 'heading': return hasText(block.text);
  case 'paragraph':
  case 'note': return isInlineText(block.text);
  case 'list': return Array.isArray(block.items) && block.items.length > 0
    && block.items.every(isInlineText);
  case 'code': return Array.isArray(block.lines) && block.lines.length > 0
    && block.lines.every((line) => typeof line === 'string');
  case 'image': return hasText(block.src) && hasText(block.alt) && hasText(block.caption);
  default: return false;
  }
}

export function parseExternalText(source) {
  const text = JSON.parse(source);
  if (text?.version !== 1
    || !HELP_KEYS.every((key) => hasText(text.help?.[key]))
    || !GUIDE_KEYS.every((key) => hasText(text.guides?.[key]?.title)
      && Array.isArray(text.guides?.[key]?.blocks)
      && text.guides[key].blocks.length > 0
      && text.guides[key].blocks.every(isBlock))) {
    throw new Error('Invalid external-text.json: expected version 1, help labels, and valid blocks in both guides');
  }
  return text;
}

export async function fetchExternalText({ baseUrl, fetcher = fetch }) {
  const url = new URL('external-text.json', baseUrl);
  const response = await fetcher(url.href, { cache: 'default' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseExternalText(await response.text());
}

let pendingText;
export function loadExternalText() {
  if (!pendingText) {
    pendingText = fetchExternalText({
      baseUrl: new URL(import.meta.env.BASE_URL, window.location.origin),
    }).catch((error) => {
      pendingText = null;
      throw error;
    });
  }
  return pendingText;
}
