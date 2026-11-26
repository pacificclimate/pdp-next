import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { parseExternalText, fetchExternalText } from '../viewer/js/external-text.js';
import { resolveGuideBase } from '../viewer/js/guide-content.js';

const source = readFileSync(new URL('../config/external-text.json', import.meta.url), 'utf8');
const baseUrl = new URL('https://example.org/custom-viewer/');
const response = (body, status = 200) => ({ ok: status === 200, status, text: async () => body });

test('authored external text validates and malformed structure is rejected', () => {
  const text = JSON.parse(source);
  expect(parseExternalText(source)).toEqual(text);
  expect(() => parseExternalText(JSON.stringify({ ...text, version: 2 }))).toThrow();
  expect(() => parseExternalText(JSON.stringify({ ...text, guides: {} }))).toThrow();
});

test('guide URLs follow the deployment base while shell variables remain literal', () => {
  const guide = {
    title: 'Example',
    blocks: [
      { type: 'paragraph', text: [{ type: 'link', text: 'Catalog', href: '{{PDP_BASE}}thredds/catalog.xml' }] },
      { type: 'code', lines: ["export PDP_BASE='{{PDP_BASE}}'", 'curl "${PDP_BASE}thredds/catalog.xml"'] },
    ],
  };
  for (const base of ['https://services.pacificclimate.org/pdp-next/', 'http://localhost:4173/custom/']) {
    const resolved = resolveGuideBase(guide, new URL(base));
    expect(resolved.blocks[0].text[0].href).toBe(`${base}thredds/catalog.xml`);
    expect(resolved.blocks[1].lines).toEqual([
      `export PDP_BASE='${base}'`, 'curl "${PDP_BASE}thredds/catalog.xml"',
    ]);
  }
  expect(guide.blocks[0].text[0].href).toContain('{{PDP_BASE}}');
});

test('loads one content URL using normal HTTP caching', async () => {
  const fetcher = vi.fn().mockResolvedValue(response(source));
  await expect(fetchExternalText({ baseUrl, fetcher })).resolves.toEqual(JSON.parse(source));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith('https://example.org/custom-viewer/external-text.json', { cache: 'default' });
});

test('missing, invalid, or unreachable content reports failure without another request', async () => {
  for (const failure of [response('', 404), response('<html>Not JSON</html>'), new Error('offline')]) {
    const fetcher = failure instanceof Error
      ? vi.fn().mockRejectedValue(failure)
      : vi.fn().mockResolvedValue(failure);
    await expect(fetchExternalText({ baseUrl, fetcher })).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
