import {
  DATA_CATEGORIES,
  ENABLED_PORTALS,
  buildPortalUrl,
  buildViewerUrl,
  defaultVariableLabel,
  menuDisplayLabel,
  portalTitle,
} from '../core/config.js';

const DAILY_PORTAL_ID = 'gridded_daily';
const DAILY_SOURCE_ORDER = ['ANUSPLIN_CDA_v2012.1', 'TPS_NWNA_v1', 'PCIC_BLEND_v1'];
const UPCOMING_VICGL_LABEL = 'VIC-GL-CMIP6 (coming soon)';

function setActiveMenuItem(el) {
  document.querySelectorAll('.variable-item.active').forEach((item) => {
    item.classList.remove('active');
    item.removeAttribute('aria-current');
  });
  el.classList.add('active');
  el.setAttribute('aria-current', 'true');
  let parent = el.parentElement;
  while (parent) {
    if (parent.classList?.contains('menu-children') || parent.classList?.contains('variable-list')) {
      parent.classList.add('show');
      const wrap = parent.parentElement;
      const hdr = wrap?.querySelector?.(':scope > .menu-header');
      if (hdr) {
        hdr.classList.add('expanded');
        hdr.setAttribute('aria-expanded', 'true');
      }
    }
    parent = parent.parentElement;
  }
}

export function createMenuController({
  portal,
  initialDatasetUrlPath,
  initialSource,
  initialVariable,
  ui,
  services,
  loadDatasetFromUrlPath,
  onProductSelected,
}) {
  const { datasetMenu, productPicker } = ui;
  const { fetchJson, setStatus } = services;
  const enabledIds = new Set([...ENABLED_PORTALS.map(({ id }) => id), portal.id]);
  const categories = DATA_CATEGORIES.map((category) => ({
    ...category,
    portals: category.portals.filter((id) => enabledIds.has(id)),
  })).filter((category) => category.portals.length);
  const activeCategory = categories.find((category) => category.portals.includes(portal.id));
  const trigger = productPicker.querySelector('summary');
  const options = productPicker.querySelector('.product-picker-options');
  const currentLink = productPicker.nextElementSibling;
  let activeProductId = portal.id;

  function setLandingLink(link, category) {
    const label = `${category.label} landing page (opens in a new tab)`;
    link.href = category.href;
    link.setAttribute('aria-label', label);
    link.title = label;
  }

  function setActiveProduct(product) {
    activeProductId = product.id;
    trigger.querySelector('#productPickerValue').textContent = product.label;
    for (const button of options.querySelectorAll('button[data-product-id]')) {
      if (button.dataset.productId === product.id) {
        button.setAttribute('aria-current', 'true');
      } else {
        button.removeAttribute('aria-current');
      }
    }
    onProductSelected(product);
  }

  function createPickerRow(id, label, url) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.productId = id;
    button.disabled = !url;
    button.addEventListener('click', () => {
      closePicker();
      if (id !== activeProductId) window.location.assign(url);
    });
    row.appendChild(button);
    return row;
  }

  function renderProductOptions(dailySources = DAILY_SOURCE_ORDER) {
    const sections = new Map();
    for (const category of categories) {
      if (!sections.has(category.section)) {
        const section = document.createElement('section');
        const title = document.createElement('h3');
        title.textContent = category.section;
        section.appendChild(title);
        sections.set(category.section, section);
      }

      const group = document.createElement('section');
      const header = document.createElement('div');
      header.className = 'product-picker-category-heading';
      const title = document.createElement('h4');
      title.textContent = category.label;
      const landingLink = currentLink.cloneNode(true);
      landingLink.classList.remove('category-current-link');
      setLandingLink(landingLink, category);
      header.append(title, landingLink);
      const products = document.createElement('ul');
      if (category.portals.includes(DAILY_PORTAL_ID)) {
        for (const id of dailySources) {
          const url = new URL(buildPortalUrl(DAILY_PORTAL_ID));
          url.searchParams.set('source', id);
          products.appendChild(createPickerRow(id, menuDisplayLabel(DAILY_PORTAL_ID, 'source', id), url.href));
        }
      } else {
        for (const id of category.portals) {
          products.appendChild(createPickerRow(id, portalTitle(id), buildPortalUrl(id)));
        }
      }
      if (category.id === 'hydrology') {
        products.appendChild(createPickerRow('vicgl_cmip6', UPCOMING_VICGL_LABEL));
      }
      group.append(header, products);
      sections.get(category.section).appendChild(group);
    }
    options.replaceChildren(...sections.values());
  }

  function closePicker() {
    productPicker.open = false;
    trigger.focus();
  }

  function populateProductPicker() {
    setLandingLink(currentLink, activeCategory);
    trigger.querySelector('#productPickerCategory').textContent = activeCategory.label;
    renderProductOptions();
    setActiveProduct({ id: portal.id, label: portalTitle(portal.id) });
  }

  productPicker.addEventListener('keydown', (event) => {
    if (!productPicker.open) return;
    if (event.key === 'Tab') {
      const controls = [trigger, ...options.querySelectorAll('a[href], button:enabled')];
      const index = controls.indexOf(event.target);
      const next = controls[index + (event.shiftKey ? -1 : 1)];
      if (index >= 0 && next) {
        event.preventDefault();
        next.focus();
      }
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closePicker();
  });
  productPicker.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !productPicker.contains(event.relatedTarget)) {
      productPicker.open = false;
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (!productPicker.contains(event.target)) productPicker.open = false;
  });

  function createTreeBranch(label, productId = null) {
    const item = document.createElement('li');
    item.className = 'menu-item';
    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'menu-header group-header';
    if (productId) {
      header.classList.add('product-menu-header');
      if (productId === activeProductId) header.setAttribute('aria-current', 'true');
    }
    const title = document.createElement('span');
    title.textContent = label;
    const toggle = document.createElement('span');
    toggle.className = 'menu-toggle';
    toggle.textContent = '▼';
    toggle.setAttribute('aria-hidden', 'true');
    header.append(title, toggle);
    item.appendChild(header);
    const children = document.createElement('ul');
    children.className = 'menu-children';
    item.appendChild(children);
    return { item, header, children };
  }

  function wireMenuHeaderToggle(header, children, expanded) {
    children.classList.toggle('show', !!expanded);
    header.classList.toggle('expanded', !!expanded);
    header.setAttribute('aria-expanded', String(!!expanded));
    header.addEventListener('click', () => {
      const next = !children.classList.contains('show');
      children.classList.toggle('show', next);
      header.classList.toggle('expanded', next);
      header.setAttribute('aria-expanded', String(next));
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

  async function renderCatalogTree(metaPayload, root, menuPortalId = portal.id) {
    root.replaceChildren();
    const menuTree = metaPayload?.menu;
    if (!menuTree || typeof menuTree !== 'object') throw new Error('portal-meta is missing menu tree');
    const basenameIndex = buildBasenameIndex(metaPayload);
    const selectableItems = [];
    const menuOrder = metaPayload?.portal?.menuSchema?.order || [];
    const isCurrentPortal = menuPortalId === portal.id;
    const isDailySourceTree = menuPortalId === DAILY_PORTAL_ID && menuOrder[0] === 'source';
    const displayPath = (path) => path.map(
      (key, index) => menuDisplayLabel(menuPortalId, menuOrder[index], key),
    );

    function variableMenuLabel(entry, fallbackLabel = '') {
      const variableCode = String(entry?.metadata?.primary?.name || '').trim();
      const menuKey = String(entry?.menuFields?.variable || fallbackLabel || variableCode).trim();
      const menuLabel = menuDisplayLabel(menuPortalId, "variable", menuKey);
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
        const switchesDailyProduct = isDailySourceTree && selectionPath[0] !== activeProductId;
        if (!isCurrentPortal || switchesDailyProduct) {
          window.location.assign(buildViewerUrl(menuPortalId, { dataset: entry.thredds.urlPath }));
          return;
        }
        selectDataset(element, entry, basename, selectionLabel);
      });
    }

    function appendDatasetItem(list, entry, basename, label, path) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'variable-item';
      button.textContent = label;
      button.title = entry.thredds.urlPath;
      registerSelectable(button, entry, basename, path);
      item.appendChild(button);
      list.appendChild(item);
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
    if (isDailySourceTree) {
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
          label: menuDisplayLabel(menuPortalId, 'source', id),
          selection: linked || first,
        });
      }
      const activeProduct = products.find(({ selection }) => selection.urlPath === initialDatasetUrlPath)
        || products.find(({ id }) => id === initialSource)
        || products[0];
      if (activeProduct) {
        topLabels = products.map(({ id }) => id);
        if (topLabels.length !== DAILY_SOURCE_ORDER.length
            || topLabels.some((id, index) => id !== DAILY_SOURCE_ORDER[index])) {
          renderProductOptions(topLabels);
        }
        setActiveProduct(activeProduct);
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
      const displayLabel = menuDisplayLabel(menuPortalId, menuOrder[path.length], nodeLabel);
      const pathKey = pathNow.join('||');
      const expandByDefault = openPath.has(pathKey);

      if (Array.isArray(nodeValue)) {
        if (!nodeValue.length) return;
        if (nodeValue.length === 1) {
          const basename = String(nodeValue[0] || '').trim();
          const entry = basenameIndex.get(basename);
          if (!entry?.thredds?.urlPath) return;
          appendDatasetItem(containerUl, entry, basename, variableMenuLabel(entry, nodeLabel), pathNow);
          return;
        }

        const firstEntry = basenameIndex.get(String(nodeValue[0] || '').trim());
        const { item, header, children } = createTreeBranch(variableMenuLabel(firstEntry, nodeLabel));
        wireMenuHeaderToggle(header, children, expandByDefault);

        nodeValue.map((b) => String(b || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b)).forEach((basename) => {
          const entry = basenameIndex.get(basename);
          if (!entry?.thredds?.urlPath) return;
          appendDatasetItem(children, entry, basename, entry.basename || basename, pathNow);
        });

        containerUl.appendChild(item);
        return;
      }

      if (!nodeValue || typeof nodeValue !== 'object') return;
      const productId = isDailySourceTree && path.length === 0 ? nodeLabel : null;
      const { item, header, children } = createTreeBranch(displayLabel, productId);
      containerUl.appendChild(item);
      wireMenuHeaderToggle(header, children, expandByDefault);
      Object.keys(nodeValue).sort((a, b) => a.localeCompare(b)).forEach((childLabel) => renderNode(childLabel, nodeValue[childLabel], children, pathNow));
    }

    topLabels.forEach((label) => renderNode(label, menuTree[label], root));
    if (!isCurrentPortal) return;
    const initialSelection = selectableItems.find(
      ({ entry }) => entry.thredds.urlPath === initialDatasetUrlPath,
    ) || selectableItems.find(({ entry }) => entry.thredds.urlPath === defaultSelection?.urlPath)
      || selectableItems[0];
    if (initialSelection) {
      await selectDataset(
        initialSelection.element,
        initialSelection.entry,
        initialSelection.basename,
        initialSelection.selectionLabel,
      );
    }
  }

  async function renderDatasetMenu() {
    datasetMenu.replaceChildren();
    setStatus('Loading portal metadata…');
    if (!activeCategory.groupProducts || portal.id === DAILY_PORTAL_ID) {
      await renderCatalogTree(await loadPortalMeta(portal.id), datasetMenu);
      setStatus('Ready');
      return;
    }

    let activeTree;
    for (const id of activeCategory.portals) {
      const { item, header, children } = createTreeBranch(portalTitle(id), id);
      datasetMenu.appendChild(item);
      wireMenuHeaderToggle(header, children, id === portal.id);
      if (id === portal.id) {
        activeTree = children;
        continue;
      }
      let requested = false;
      header.addEventListener('click', async () => {
        if (requested || !children.classList.contains('show')) return;
        requested = true;
        const status = document.createElement('li');
        status.setAttribute('role', 'status');
        status.textContent = 'Loading datasets…';
        children.replaceChildren(status);
        try {
          await renderCatalogTree(await loadPortalMeta(id), children, id);
        } catch {
          status.textContent = 'Could not load datasets. Close and reopen to retry.';
          children.replaceChildren(status);
          requested = false;
        }
      });
    }
    if (activeCategory.id === 'hydrology') {
      const upcoming = document.createElement('li');
      upcoming.className = 'menu-header menu-unavailable';
      upcoming.textContent = UPCOMING_VICGL_LABEL;
      datasetMenu.appendChild(upcoming);
    }
    await renderCatalogTree(await loadPortalMeta(portal.id), activeTree);
    setStatus('Ready');
  }

  return {
    renderDatasetMenu,
    populateProductPicker,
  };
}
