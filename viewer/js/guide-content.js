function contentUrl(value, baseUrl, protocols) {
  try {
    const url = new URL(value, baseUrl);
    return protocols.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function resolveGuideBase(value, baseUrl) {
  if (typeof value === 'string') return value.replaceAll('{{PDP_BASE}}', baseUrl.href);
  if (Array.isArray(value)) return value.map((item) => resolveGuideBase(item, baseUrl));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key, resolveGuideBase(item, baseUrl),
    ]));
  }
  return value;
}

export function renderGuide(container, guide, { newTab = false } = {}) {
  const viewerBase = new URL(import.meta.env.BASE_URL, window.location.origin);
  guide = resolveGuideBase(guide, viewerBase);
  const docsBase = new URL('docs/', viewerBase);
  const linkUrl = (value) => contentUrl(value, docsBase, ['http:', 'https:', 'mailto:']);
  const imageUrl = (value) => contentUrl(value, docsBase, ['http:', 'https:']);
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const setLink = (link, href) => {
    const url = linkUrl(href);
    if (url) link.href = url;
    if (newTab) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
  };
  const appendText = (node, text) => {
    for (const part of Array.isArray(text) ? text : [text]) {
      if (typeof part === 'string') node.append(document.createTextNode(part));
      else {
        const tag = { strong: 'strong', code: 'code', link: 'a' }[part.type];
        const child = element(tag, part.text);
        if (part.type === 'link') setLink(child, part.href);
        node.append(child);
      }
    }
    return node;
  };

  const fragment = document.createDocumentFragment();
  fragment.append(element('h1', guide.title));
  for (const block of guide.blocks) {
    if (block.type === 'heading') fragment.append(element('h2', block.text));
    else if (block.type === 'paragraph' || block.type === 'note') {
      fragment.append(appendText(element(block.type === 'note' ? 'blockquote' : 'p'), block.text));
    } else if (block.type === 'list') {
      const list = element('ul');
      block.items.forEach((item) => list.append(appendText(element('li'), item)));
      fragment.append(list);
    } else if (block.type === 'code') {
      const pre = element('pre');
      pre.append(element('code', block.lines.join('\n')));
      fragment.append(pre);
    } else if (block.type === 'image') {
      const src = imageUrl(block.src);
      if (!src) continue;
      const figure = element('figure');
      const image = element('img');
      image.src = src;
      image.alt = block.alt;
      image.loading = 'lazy';
      image.decoding = 'async';
      const link = element('a');
      setLink(link, block.src);
      link.append(image);
      figure.append(link, element('figcaption', block.caption));
      fragment.append(figure);
    }
  }
  container.replaceChildren(fragment);
}
