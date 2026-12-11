import { getDrawnSelection } from './subsetting/selection.js';
import "ol/ol.css";
import "../viewer.css";
import { initHelpGuide } from './help.js';
import proj4 from "proj4";
import { ol } from "./core/openlayers.js";
import {
  DEFAULT_VARIABLE_LABELS,
  applyDisplayLabels,
  CRS_OPTIONS,
  DEFAULT_CANADA_BBOX_4326,
  buildDefaultPortalConfig,
  buildViewerUrl,
  defaultCrsForProduct,
  readPortalId,
  readDefaultPortalId,
  readViewerUrlState,
} from "./core/config.js";
import { createTimeController } from "./time.js";
import { createMenuController } from "./portal/menu.js";
import { createMapController } from "./map/controller.js";
import {
  createDatasetController,
  variableLabelForGroup,
} from "./portal/datasets.js";
import { wireEvents } from "./events.js";
import {
  timeModeBtns,
  opacitySlider,
  timeSlider,
  timeSliderContainer,
  timeValue,
  timeEntryNotice,
  timeOptions,
  timeCalendarBtn,
  timeCalendar,
  calendarDismissLayer,
  subsetTimeStartCalendarBtn,
  subsetTimeEndCalendarBtn,
  subsetTimeStartCalendar,
  subsetTimeEndCalendar,
  datasetName,
  variableInfo,
  selectionVariableIcon,
  timeInfo,
  paletteSelect,
  scaleMin,
  scaleType,
  scaleMax,
  numColors,
  styleSelect,
  legendPanel,
  legendImage,
  legendTitle,
  legendMin,
  legendMax,
  viewerTitleElement,
  productPicker,
  datasetMenu,
  crsSelect,
  subsetTimeModeFull,
  subsetTimeModeCurrent,
  subsetTimeModeRange,
  subsetTimeModeInputs,
  subsetTimeStart,
  subsetTimeEnd,
  subsetDownloadOrderNotice,
  subsetSpatialMode,
  pointerCoordinates,
  bboxUi,
  setStatus,
  startStatusSpinner,
  stopStatusSpinner,
  subsetDownloadBtn,
  suppressStatusUpdates,
  unsuppressStatusUpdates,
  forceSetStatus,
} from "./core/dom.js";

("use strict");

initHelpGuide();

const requestedPortalId = readPortalId();
const resolvedPortalId = requestedPortalId || readDefaultPortalId();
const initialUrlState = readViewerUrlState();
let portal = buildDefaultPortalConfig(resolvedPortalId);

let groups = Array.isArray(portal.groups) ? portal.groups : [];
if (!groups.length) {
  groups = buildDefaultPortalConfig(portal.id).groups;
  portal.groups = groups;
}

function normalizeKey(v) {
  return String(v || "")
    .trim()
    .toLowerCase();
}

function normalizeCfTimestamp(value) {
  return String(value || '').trim().replace(/\.0+Z$/, 'Z');
}

function getGroupById(id) {
  const key = normalizeKey(id);
  return groups.find((g) => normalizeKey(g.id) === key) || null;
}

const initialGroupId = groups[0]?.id;
const state = {
  groupId: initialGroupId,
  group: getGroupById(initialGroupId),
  currentDataset: null,
  selectedLayer: null,
  layers: [],
  times: [],
  variable: null,
  layerDetails: null,
  metadataRange: null,
  ncpIndexCache: {},
  timeCoordinateCache: {},
  subset: {
    timeMode: "full",
    timeStart: "",
    timeEnd: "",
    spatialMode: "whole",
  },
};

function updateViewerTitle(title = portal.title || portal.id) {
  if (viewerTitleElement) viewerTitleElement.textContent = title;
  document.title = title;
}

async function fetchText(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const timeController = createTimeController({
  state,
  ui: {
    timeModeBtns,
    timeSlider,
    timeSliderContainer,
    timeValue,
    timeEntryNotice,
    timeOptions,
    timeCalendarBtn,
    timeCalendar,
    calendarDismissLayer,
    subsetTimeStartCalendarBtn,
    subsetTimeEndCalendarBtn,
    subsetTimeStartCalendar,
    subsetTimeEndCalendar,
    subsetTimeModeFull,
    subsetTimeModeCurrent,
    subsetTimeModeRange,
    subsetTimeModeInputs,
    subsetTimeStart,
    subsetTimeEnd,
  },
});

const {
  parseWmsCapabilities,
  getSubsetTimeMode,
  getSelectedTime,
  getSelectedTimeIndex,
  getSelectedTimeLabel,
  hasMultipleTimes,
  normalizeSubsetTimeSelection,
  syncSubsetTimeRangeVisibility,
  updateTimeUI,
  toDateInputValue,
  updateSubsetTimeInputsEnabled,
  selectTimeFromDateInput,
  toggleTimeCalendar,
  toggleSubsetTimeCalendar,
  applySubsetTimeCalendarSelection,
  validateSubsetTimeRange,
  adjustSubsetEndForStart,
} = timeController;

const variableLabel = (varCode, group) =>
  variableLabelForGroup(varCode, group, DEFAULT_VARIABLE_LABELS);

const mapController = createMapController({
  portal,
  state,
  olRef: ol,
  proj4Ref: proj4,
  ui: {
    opacitySlider,
    paletteSelect,
    scaleMin,
    scaleType,
    scaleMax,
    numColors,
    styleSelect,
    legendPanel,
    legendImage,
    legendTitle,
    legendMin,
    legendMax,
    crsSelect,
    pointerCoordinates,
  },
  services: {
    setStatus,
    fetchText,
  },
  time: {
    getSelectedTime,
    getSelectedTimeLabel,
  },
  variableLabel,
});

const {
  map,
  subsetDrawSource,
  subsetDrawLayer,
  getCurrentCrs,
  setMapProjection,
  fetchLayerDetails,
  deriveScaleRangeFromMetadata,
  applyLayerScaleDefaults,
  syncPaletteEnabled,
  populatePaletteSelect,
  pickDefaultPaletteForVar,
  updateInfoPanel,
  pickBestCrsForLayer,
  updateMap,
  setLayerOpacity,
  fitMapToBbox4326,
  fitMapToExtent,
  getViewExtent,
  populateCrsSelect,
} = mapController;

const refreshInfoPanel = () =>
  updateInfoPanel(datasetName, variableInfo, timeInfo, selectionVariableIcon);

function applyViewerProjection(productId) {
  const linkedCrs = initialUrlState.crs;
  const crs = linkedCrs && ol.proj.get(linkedCrs)
    ? linkedCrs
    : defaultCrsForProduct(portal, productId);
  if (setMapProjection(crs)) crsSelect.value = getCurrentCrs();
}

let initialViewerStatePending = true;
let viewerUrlReady = false;
let viewerUrlTimer = null;

function selectHasValue(select, value) {
  return Array.from(select?.options || []).some((option) => option.value === value);
}

function applyInitialViewerState() {
  if (!initialViewerStatePending) return;

  if (initialUrlState.crs && ol.proj.get(initialUrlState.crs)) {
    setMapProjection(initialUrlState.crs);
    crsSelect.value = getCurrentCrs();
  }
  if (initialUrlState.style && selectHasValue(styleSelect, initialUrlState.style)) {
    styleSelect.value = initialUrlState.style;
  }
  if (initialUrlState.palette && selectHasValue(paletteSelect, initialUrlState.palette)) {
    paletteSelect.value = initialUrlState.palette;
  }
  if (initialUrlState.scaleType) scaleType.value = initialUrlState.scaleType;
  if (initialUrlState.min !== null) scaleMin.value = String(initialUrlState.min);
  if (initialUrlState.max !== null) scaleMax.value = String(initialUrlState.max);
  if (initialUrlState.colors !== null) {
    numColors.value = String(Math.min(254, Math.max(2, initialUrlState.colors)));
  }
  if (initialUrlState.opacity !== null) {
    opacitySlider.value = String(
      Math.min(100, Math.max(0, initialUrlState.opacity)),
    );
  }
  if (initialUrlState.time) {
    const requestedTime = normalizeCfTimestamp(initialUrlState.time);
    const timeIndex = state.times.findIndex(
      (value) => normalizeCfTimestamp(value) === requestedTime,
    );
    if (timeIndex >= 0) timeSlider.value = String(timeIndex);
  }
  updateTimeUI();
  syncPaletteEnabled();

  if (initialUrlState.view) {
    fitMapToExtent(initialUrlState.view, initialUrlState.crs || getCurrentCrs());
  }
  initialViewerStatePending = false;
}

function currentViewerUrlState() {
  const view = getViewExtent();
  const selectedTime = getSelectedTime();
  return {
    selection: getDrawnSelection(subsetDrawSource, state.subset.spatialMode),
    dataset: state.currentDataset?.urlPath || null,
    variable: state.selectedLayer?.name || state.variable,
    view,
    crs: getCurrentCrs(),
    palette: paletteSelect.value,
    style: styleSelect.value,
    scaleType: scaleType.value,
    min: scaleMin.value === '' ? null : Number(scaleMin.value),
    max: scaleMax.value === '' ? null : Number(scaleMax.value),
    colors: Number(numColors.value),
    opacity: Number(opacitySlider.value),
    time: selectedTime === '—' ? null : selectedTime,
  };
}

function scheduleViewerUrlSync() {
  if (!viewerUrlReady || !state.currentDataset) return;
  if (viewerUrlTimer) window.clearTimeout(viewerUrlTimer);
  viewerUrlTimer = window.setTimeout(() => {
    const nextUrl = buildViewerUrl(
      resolvedPortalId,
      currentViewerUrlState(),
    );
    if (nextUrl !== window.location.href) {
      window.history.replaceState(null, '', nextUrl);
    }
    viewerUrlTimer = null;
  }, 120);
}

function markViewerUrlReady() {
  viewerUrlReady = true;
  scheduleViewerUrlSync();
}

map.on('moveend', scheduleViewerUrlSync);
['addfeature', 'changefeature', 'clear', 'removefeature'].forEach((event) =>
  subsetDrawSource.on(event, scheduleViewerUrlSync));

let cancelPendingSubsetStatus = () => {};

const datasetController = createDatasetController({
  state,
  portal,
  olRef: ol,
  ui: {
    legendPanel,
    crsSelect,
    scaleType,
    subsetTimeStart,
    subsetTimeEnd,
    timeSlider,
    subsetDownloadOrderNotice,
  },
  status: {
    setStatus,
    stopStatusSpinner,
    cancelPendingSubsetStatus: () => cancelPendingSubsetStatus(),
  },
  services: {
    fetchText,
  },
  time: {
    parseWmsCapabilities,
    fetchLayerDetails,
    updateTimeUI,
    toDateInputValue,
  },
  map: {
    getCurrentCrs,
    setMapProjection,
    pickBestCrsForLayer,
    fitMapToBbox4326,
  },
  layer: {
    deriveScaleRangeFromMetadata,
    applyLayerScaleDefaults,
    syncPaletteEnabled,
    populatePaletteSelect,
    pickDefaultPaletteForVar,
  },
  render: {
    refreshInfoPanel,
    updateMap,
    applyInitialViewerState,
    viewerStateChanged: markViewerUrlReady,
  },
});

const {
  threddsRoot,
  fileServerUrlForUrlPath,
  dodsBaseForUrlPath,
  ncpartitionerBase,
  loadDatasetFromUrlPath,
} = datasetController;

const menuController = createMenuController({
  portal,
  initialDatasetUrlPath: initialUrlState.dataset,
  initialSource: initialUrlState.source,
  initialVariable: initialUrlState.variable,
  ui: {
    datasetMenu,
    productPicker,
  },
  services: {
    fetchJson,
    setStatus,
  },
  loadDatasetFromUrlPath,
  onProductSelected({ id, label }) {
    updateViewerTitle(label);
    // Product metadata can arrive after a user has already chosen a projection.
    if (getCurrentCrs() === defaultCrsForProduct(portal)) applyViewerProjection(id);
  },
});

const { renderMenuForGroup, populateProductPicker } = menuController;

let subsettingControllerPromise = null;

function loadSubsettingController() {
  if (!subsettingControllerPromise) {
    subsettingControllerPromise = import("./subsetting.js")
      .then(({ createSubsettingController }) => {
        const controller = createSubsettingController({
          state,
          portal,
          ui: {
            ...bboxUi,
            subsetSpatialMode,
            subsetTimeModeFull,
            subsetTimeModeCurrent,
            subsetTimeModeRange,
            subsetTimeModeInputs,
            subsetTimeStart,
            subsetTimeEnd,
            subsetDownloadBtn,
          },
          status: {
            startStatusSpinner,
            stopStatusSpinner,
            setStatus,
            suppressStatusUpdates,
            unsuppressStatusUpdates,
            forceSetStatus,
          },
          services: {
            fetchText,
            fileServerUrlForUrlPath,
            dodsBaseForUrlPath,
            ncpartitionerBase,
            threddsRoot,
          },
          time: {
            getSubsetTimeMode,
            getSelectedTime,
          },
          mapDeps: {
            map,
            olRef: ol,
            subsetDrawSource,
            subsetDrawLayer,
            getCurrentCrs,
          },
        });
        cancelPendingSubsetStatus = controller.cancelPendingSubsetStatus;
        return controller;
      })
      .catch((error) => {
        subsettingControllerPromise = null;
        throw error;
      });
  }
  return subsettingControllerPromise;
}

async function setSubsetDrawMode(mode) {
  const isDrawMode = mode === "draw_bbox" || mode === "draw_point";
  if (!isDrawMode && !subsettingControllerPromise) return;
  try {
    const controller = await loadSubsettingController();
    controller.setSubsetDrawMode(mode);
  } catch (error) {
    console.error(error);
    setStatus(`Could not load subsetting tools: ${error.message}`, true);
  }
}

async function clearSubsetDrawing() {
  if (!subsettingControllerPromise) return;
  try {
    const controller = await loadSubsettingController();
    controller.clearSubsetDrawing();
  } catch (error) {
    console.error(error);
    setStatus(`Could not load subsetting tools: ${error.message}`, true);
  }
}

async function downloadSubset() {
  try {
    const controller = await loadSubsettingController();
    await controller.downloadSubset();
  } catch (error) {
    console.error(error);
    setStatus(`Could not load subsetting tools: ${error.message}`, true);
  }
}

async function setActiveGroup(groupId) {
  const next = getGroupById(groupId) || groups[0];
  state.groupId = next.id;
  state.group = next;
  await renderMenuForGroup(next);
}

wireEvents({
  state,
  getSubsetTimeMode,
  getSelectedTimeIndex,
  getSelectedTimeLabel,
  hasMultipleTimes,
  updateTimeUI,
  normalizeSubsetTimeSelection,
  syncSubsetTimeRangeVisibility,
  updateSubsetTimeInputsEnabled,
  selectTimeFromDateInput,
  toggleTimeCalendar,
  toggleSubsetTimeCalendar,
  applySubsetTimeCalendarSelection,
  validateSubsetTimeRange,
  adjustSubsetEndForStart,
  refreshInfoPanel,
  updateMap,
  setLayerOpacity,
  syncPaletteEnabled,
  setMapProjection,
  getCurrentCrs,
  setSubsetDrawMode,
  clearSubsetDrawing,
  downloadSubset,
  viewerStateChanged: scheduleViewerUrlSync,
});

async function initializeViewer() {
  try {
    applyDisplayLabels(await fetchJson('/pdp-next/portal-meta/display-labels.json'));
  } catch (err) {
    console.warn('Could not load display-labels.json; using raw identifiers:', err);
  }
  portal.title = buildDefaultPortalConfig(portal.id).title;
  updateViewerTitle();
  populateCrsSelect(CRS_OPTIONS);
  applyViewerProjection();
  populateProductPicker();
  if (!initialUrlState.view) {
    fitMapToBbox4326(DEFAULT_CANADA_BBOX_4326);
  }
  if (initialUrlState.selection && ol.proj.get(initialUrlState.selection.crs)) {
    const controller = await loadSubsettingController();
    if (controller.restoreSelection(initialUrlState.selection)) {
      state.subset.spatialMode = initialUrlState.selection.type === 'bbox' ? 'draw_bbox' : 'draw_point';
    }
  }
  subsetSpatialMode.value = state.subset.spatialMode;
  await setSubsetDrawMode(state.subset.spatialMode);
  updateSubsetTimeInputsEnabled();
  await setActiveGroup(state.groupId);
}

initializeViewer().catch((err) => {
  console.error(err);
  setStatus(`Error: ${err.message}`, true);
});
