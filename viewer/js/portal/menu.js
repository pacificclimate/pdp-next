import {
  DATA_CATEGORIES,
  ENABLED_PORTALS,
  buildPortalUrl,
  buildViewerUrl,
  defaultVariableLabel,
  menuDisplayLabel,
  portalTitle,
} from '../core/config.js';

const DAILY_SOURCE_ORDER = ['ANUSPLIN_CDA_v2012.1', 'TPS_NWNA_v1', 'PCIC_BLEND_v1'];

function setActiveMenuItem(el) {
  document.querySelectorAll('.variable-item').forEach((i) => i.classList.remove('active'));
  el.classList.add('active');
  let parent = el.parentElement;
  while (parent) {
    if (parent.classList?.contains('menu-children') || parent.classList?.contains('variable-list')) {
      parent.classList.add('show');
      const wrap = parent.parentElement;
      const hdr = wrap?.querySelector?.(':scope > .menu-header');
      if (hdr) hdr.classList.add('expanded');
    }
    parent = parent.parentElement;
  }
}

export function createMenuController({
  portal,
  initialDatasetUrlPath,
  initialVariable,
  ui,
  services,
  loadDatasetFromUrlPath
}) {
  const { datasetMenu, dataCategoryPicker, productSelect } = ui;
  const { fetchJson, setStatus } = services;
  const enabledIds = new Set([...ENABLED_PORTALS.map(({ id }) => id), portal.id]);
  const categories = DATA_CATEGORIES.map((category) => ({
    ...category,
    portals: category.portals.filter((id) => enabledIds.has(id)),
  })).filter((category) => category.portals.length);
  const activeCategory = categories.find((category) => category.portals.includes(portal.id));
  let productUrls = new Map();
  let activeProductId;

  function setOptions(select, choices, value) {
    select.replaceChildren(...choices.map(({ id, label }) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      return option;
    }));
    select.value = value;
    select.disabled = choices.length <= 1;
  }

  function setProducts(products, activeProduct) {
    activeProductId = activeProduct;
    productUrls = new Map(products.map(({ id, url }) => [id, url]));
    setOptions(productSelect, products, activeProduct);
  }

  function populateCategoryPicker() {
    const trigger = dataCategoryPicker.querySelector('summary');
    const options = dataCategoryPicker.querySelector('ul');
    const row = dataCategoryPicker.querySelector('template').content.firstElementChild;
    const currentLink = dataCategoryPicker.nextElementSibling;
    trigger.querySelector('#dataCategoryValue').textContent = activeCategory.label;
    function setLandingLink(link, category) {
      const linkLabel = `${category.label} landing page (opens in a new tab)`;
      link.href = category.href;
      link.setAttribute('aria-label', linkLabel);
      link.title = linkLabel;
    }
    setLandingLink(currentLink, activeCategory);

    options.replaceChildren(...categories.map((category) => {
      const item = row.cloneNode(true);
      const selectButton = item.querySelector('button');
      const landingLink = currentLink.cloneNode(true);
      landingLink.classList.remove('category-current-link');
      setLandingLink(landingLink, category);
      item.appendChild(landingLink);
      selectButton.textContent = category.label;
      if (category === activeCategory) selectButton.setAttribute('aria-current', 'true');
      selectButton.addEventListener('click', () => {
        dataCategoryPicker.open = false;
        trigger.focus();
        if (category !== activeCategory) window.location.assign(buildPortalUrl(category.portals[0]));
      });
      return item;
    }));
    dataCategoryPicker.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !dataCategoryPicker.open) return;
      event.preventDefault();
      event.stopPropagation();
      dataCategoryPicker.open = false;
      trigger.focus();
    });
    dataCategoryPicker.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !dataCategoryPicker.contains(event.relatedTarget)) {
        dataCategoryPicker.open = false;
      }
    });
    document.addEventListener('pointerdown', (event) => {
      if (!dataCategoryPicker.contains(event.target)) dataCategoryPicker.open = false;
    });

    if (portal.id !== 'gridded_daily') {
      setProducts(activeCategory.portals.map((id) => ({
        id, label: portalTitle(id), url: buildPortalUrl(id),
      })), portal.id);
    }
  }

  productSelect.addEventListener('change', () => {
    if (productSelect.value === activeProductId) return;
    const url = productUrls.get(productSelect.value);
    if (url) {
      // Keep the displayed selection in sync if the browser restores this page.
      productSelect.value = activeProductId;
      window.location.assign(url);
    }
  });

  function createMenuHeaderLi(label) {
    const item = document.createElement('li');
    item.className = 'menu-item';
    const header = document.createElement('div');
    header.className = 'menu-header group-header';
    header.innerHTML = `<span>${label}</span><span class="menu-toggle">▼</span>`;
    item.appendChild(header);
    const children = document.createElement('ul');
    children.className = 'menu-children';
    item.appendChild(children);
    return { item, header, children };
  }

  function wireMenuHeaderToggle(header, children, expanded) {
    children.classList.toggle('show', !!expanded);
    header.classList.toggle('expanded', !!expanded);
    header.style.cursor = 'pointer';
    header.addEventListener('click', () => {
      const next = !children.classList.contains('show');
      children.classList.toggle('show', next);
      header.classList.toggle('expanded', next);
    });
  }

  function getPortalMetaUrl(portalId) {
    return `/pdp-next/portal-meta/${encodeURIComponent(String(portalId || '').toLowerCase())}.json`;
  }

  async function loadPortalMeta(portalId) {
    return fetchJson(getPortalMetaUrl(portalId));
  }

  function buildBasenameIndex(metaPayload) {
    const index = new Map();
    const files = metaPayload?.files && typeof metaPayload.files === 'object' ? metaPayload.files : {};
    Object.values(files).forEach((entry) => {
      const basename = String(entry?.basename || '').trim();
      if (!basename) return;
      if (!index.has(basename)) index.set(basename, entry);
    });
    return index;
  }

  async function renderMenuFromPortalMeta(metaPayload) {
    datasetMenu.innerHTML = '';
    const menuTree = metaPayload?.menu;
    if (!menuTree || typeof menuTree !== 'object') throw new Error('portal-meta is missing menu tree');
    const basenameIndex = buildBasenameIndex(metaPayload);
    const selectableItems = [];
    const menuOrder = metaPayload?.portal?.menuSchema?.order || [];
    const displayPath = (path) => path.map(
      (key, index) => menuDisplayLabel(portal.id, menuOrder[index], key),
    );

    function variableMenuLabel(entry, fallbackLabel = '') {
      const variableCode = String(entry?.metadata?.primary?.name || '').trim();
      const menuKey = String(entry?.menuFields?.variable || fallbackLabel || variableCode).trim();
      const menuLabel = menuDisplayLabel(portal.id, "variable", menuKey);
      if (menuLabel.toLowerCase() !== variableCode.toLowerCase()) return menuLabel;
      return defaultVariableLabel(variableCode || menuLabel);
    }

    async function selectDataset(element, entry, basename, selectionLabel) {
      setActiveMenuItem(element);
      const isInitialUrlDataset =
        entry.thredds.urlPath === initialDatasetUrlPath;
      await loadDatasetFromUrlPath({
        name: entry.basename || basename,
        selectionLabel,
        urlPath: entry.thredds.urlPath,
        variable: isInitialUrlDataset && initialVariable
          ? initialVariable
          : entry?.metadata?.primary?.name || null,
        variableLabel: variableMenuLabel(entry),
        metadata: entry?.metadata || null,
        rendering: entry?.rendering || null,
        timeMetadata: entry?.metadata?.time || null
      });
    }

    function registerSelectable(element, entry, basename, selectionPath) {
      const labels = displayPath(selectionPath);
      const selectionLabel = labels.slice(0, -1).join(' › ') || labels.join(' › ');
      selectableItems.push({ element, entry, basename, selectionLabel });
      element.addEventListener('click', () => {
        selectDataset(element, entry, basename, selectionLabel);
      });
    }
    function findMenuFile(node, path, matches) {
      if (Array.isArray(node)) {
        const basenames = node.map((basename) => String(basename || '').trim())
          .sort((a, b) => a.localeCompare(b));
        for (const basename of basenames) {
          const entry = basenameIndex.get(basename);
          if (entry?.thredds?.urlPath && matches(entry.thredds.urlPath)) {
            return { path, urlPath: entry.thredds.urlPath };
          }
        }
        return null;
      }
      if (!node || typeof node !== 'object') return null;
      for (const label of Object.keys(node).sort((a, b) => a.localeCompare(b))) {
        const match = findMenuFile(node[label], [...path, label], matches);
        if (match) return match;
      }
      return null;
    }

    let topLabels = Object.keys(menuTree).sort((a, b) => a.localeCompare(b));
    let defaultSelection = null;
    const hasDailySources = portal.id === 'gridded_daily' && menuOrder[0] === 'source';
    if (hasDailySources) {
      const sourceIds = [...new Set([...DAILY_SOURCE_ORDER, ...topLabels])];
      const products = [];
      for (const id of sourceIds) {
        const first = findMenuFile(menuTree[id], [id], () => true);
        if (!first) continue;
        const linked = initialDatasetUrlPath && findMenuFile(
          menuTree[id], [id], (urlPath) => urlPath === initialDatasetUrlPath,
        );
        products.push({
          id,
          label: menuDisplayLabel(portal.id, 'source', id),
          url: buildViewerUrl(portal.id, { dataset: first.urlPath }),
          selection: linked || first,
        });
      }
      const activeProduct = products.find(({ selection }) => selection.urlPath === initialDatasetUrlPath) || products[0];
      setProducts(products, activeProduct?.id);
      if (activeProduct) {
        topLabels = [activeProduct.id];
        defaultSelection = activeProduct.selection;
      }
    }
    defaultSelection ||= findMenuFile(menuTree[topLabels[0]], [topLabels[0]], () => true);

    const openPath = new Set();
    if (defaultSelection?.path?.length) {
      defaultSelection.path.forEach((_, idx) => openPath.add(defaultSelection.path.slice(0, idx + 1).join('||')));
    }

    function renderNode(nodeLabel, nodeValue, containerUl, path = []) {
      const pathNow = [...path, nodeLabel];
      const displayLabel = menuDisplayLabel(portal.id, menuOrder[path.length], nodeLabel);
      const pathKey = pathNow.join('||');
      const expandByDefault = openPath.has(pathKey);

      if (Array.isArray(nodeValue)) {
        if (!nodeValue.length) return;
        if (nodeValue.length === 1) {
          const basename = String(nodeValue[0] || '').trim();
          const entry = basenameIndex.get(basename);
          if (!entry?.thredds?.urlPath) return;
          const fileLi = document.createElement('li');
          fileLi.className = 'variable-item';
          fileLi.textContent = variableMenuLabel(entry, nodeLabel);
          fileLi.title = entry.thredds.urlPath;
          registerSelectable(fileLi, entry, basename, pathNow);
          containerUl.appendChild(fileLi);
          return;
        }

        const li = document.createElement('li');
        li.className = 'menu-item';
        const header = document.createElement('div');
        header.className = 'menu-header group-header';
        const firstEntry = basenameIndex.get(String(nodeValue[0] || '').trim());
        header.innerHTML = `<span>${variableMenuLabel(firstEntry, nodeLabel)}</span><span class="menu-toggle">▼</span>`;
        li.appendChild(header);
        const children = document.createElement('ul');
        children.className = 'menu-children';
        li.appendChild(children);
        wireMenuHeaderToggle(header, children, expandByDefault);

        nodeValue.map((b) => String(b || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b)).forEach((basename) => {
          const entry = basenameIndex.get(basename);
          if (!entry?.thredds?.urlPath) return;
          const fileLi = document.createElement('li');
          fileLi.className = 'variable-item';
          fileLi.textContent = entry.basename || basename;
          fileLi.title = entry.thredds.urlPath;
          registerSelectable(fileLi, entry, basename, pathNow);
          children.appendChild(fileLi);
        });

        containerUl.appendChild(li);
        return;
      }

      if (!nodeValue || typeof nodeValue !== 'object') return;
      const { item, header, children } = createMenuHeaderLi(displayLabel);
      containerUl.appendChild(item);
      wireMenuHeaderToggle(header, children, expandByDefault);
      Object.keys(nodeValue).sort((a, b) => a.localeCompare(b)).forEach((childLabel) => renderNode(childLabel, nodeValue[childLabel], children, pathNow));
    }

    if (defaultSelection && hasDailySources) {
      const [source] = topLabels;
      const variables = menuTree[source];
      Object.keys(variables).sort((a, b) => a.localeCompare(b)).forEach((label) => {
        renderNode(label, variables[label], datasetMenu, [source]);
      });
    } else {
      topLabels.forEach((label) => renderNode(label, menuTree[label], datasetMenu));
    }
    const initialSelection = selectableItems.find(
      ({ entry }) => entry.thredds.urlPath === initialDatasetUrlPath,
    ) || selectableItems[0];
    if (initialSelection) {
      await selectDataset(
        initialSelection.element,
        initialSelection.entry,
        initialSelection.basename,
        initialSelection.selectionLabel,
      );
    }
  }

  async function renderMenuForGroup() {
    datasetMenu.innerHTML = '';
    setStatus('Loading portal metadata…');
    const metaPayload = await loadPortalMeta(portal.id);
    await renderMenuFromPortalMeta(metaPayload);
    setStatus('Ready')
  }

  return {
    renderMenuForGroup,
    populateCategoryPicker,
  };
}
