import { readSelectionParams, writeSelectionParams } from '../subsetting/selection.js';
export const KNOWN_PORTALS = [
  {
    id: "gridded_daily",
    mount: "gridded_daily",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "prism",
    mount: "prism",
    defaultCrs: "EPSG:3005",
  },
  {
    id: "canada_mosaic",
    mount: "canada_mosaic",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "vicgl",
    mount: "vicgl",
    defaultCrs: "EPSG:3005",
  },
  {
    id: "bccaqv2_u5",
    mount: "bccaqv2_u5",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "bccaqv2_u6",
    mount: "bccaqv2_u6",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "mbcn",
    mount: "mbcn",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "canesm5_u6",
    mount: "bccaqv2/canesm5",
    defaultCrs: "EPSG:3978",
  },
  {
    id: "canesm5_m6",
    mount: "mbcn/canesm5_10",
    defaultCrs: "EPSG:3978",
  },
];

const LANDING_PAGE_ROOT = "https://www.uvic.ca/pcic/data-analysis-tools/data-portal/";

export const DATA_CATEGORIES = [
  {
    id: "daily",
    groupProducts: true,
    section: "Historical climate data",
    label: "Daily gridded meteorological datasets",
    href: `${LANDING_PAGE_ROOT}daily-gridded-meteorology/index.php`,
    portals: ["gridded_daily"],
  },
  {
    id: "climatologies",
    groupProducts: true,
    section: "Historical climate data",
    label: "Fine-scale gridded monthly climatologies",
    href: `${LANDING_PAGE_ROOT}finescale-gridded-climatologies/index.php`,
    portals: ["prism", "canada_mosaic"],
  },
  {
    id: "hydrology",
    groupProducts: true,
    section: "Future climate and hydrologic data",
    label: "Hydrologic model output (gridded)",
    href: `${LANDING_PAGE_ROOT}hydrology-gridded/index.php`,
    portals: ["vicgl"],
  },
  {
    id: "scenarios",
    section: "Future climate and hydrologic data",
    label: "Statistically downscaled climate scenarios",
    href: `${LANDING_PAGE_ROOT}statistically-downscaled-scenarios/index.php`,
    portals: ["bccaqv2_u5", "bccaqv2_u6", "mbcn", "canesm5_u6", "canesm5_m6"],
  },
];

const PRODUCT_CRS_OVERRIDES = {
  TPS_NWNA_v1: "EPSG:3005",
};

export function defaultCrsForProduct(portal, productId = portal.id) {
  if (Object.hasOwn(PRODUCT_CRS_OVERRIDES, productId)) {
    return PRODUCT_CRS_OVERRIDES[productId];
  }
  return portal.defaultCrs;
}

export const PORTAL_PARAM_KEY = "portal";
const LABEL_KEYS_PARAM = "labelKeys";
export const WMS_VERSION = "1.3.0";
export const NCSS_WARN_TIMESTEPS = 1500;
export const DEFAULT_PORTAL_ID = "canada_mosaic";
export const DEFAULT_EEZ_BOUNDARIES_URL =
  "/tiles/eez/eez_boundaries_canada_v12.geojson";

function runtimePortalIds(value) {
  const values = Array.isArray(value) ? value : String(value || "").split(",");
  const ids = values.map(normalizePortalId).filter(Boolean);
  return ids.length ? new Set(ids) : null;
}

const runtimeConfig = window.PDP_RUNTIME_CONFIG || {};
export const EEZ_BOUNDARIES_URL =
  runtimeConfig.eezBoundariesUrl || DEFAULT_EEZ_BOUNDARIES_URL;
const runtimeEnabledPortalIds = runtimePortalIds(runtimeConfig.enabledPortals);
export const ENABLED_PORTALS = runtimeEnabledPortalIds
  ? KNOWN_PORTALS.filter((portal) => runtimeEnabledPortalIds.has(portal.id))
  : KNOWN_PORTALS;

if (!ENABLED_PORTALS.length) {
  throw new Error("ENABLED_PORTALS does not contain a recognized portal ID");
}

export const FALLBACK_PALETTES = [
  "default", "seq-Blues", "seq-BuGn", "seq-GnBu", "seq-Greens", "seq-YlOrRd",
  "seq-OrRd", "seq-Reds", "seq-Heat", "seq-viridis", "psu-viridis", "div-Spectral",
  "div-RdBu", "div-RdBu-inv",
];

export const PALETTE_LABELS = {};

export const DEFAULT_VARIABLE_LABELS = {};

let displayLabels = null;

function labelInspectionEnabled() {
  return new URLSearchParams(window.location.search).get(LABEL_KEYS_PARAM) === "1";
}

function displayedLabel(key, value) {
  return labelInspectionEnabled() ? `[${key}]` : value;
}

export function applyDisplayLabels(labels) {
  if (!labels || typeof labels !== "object") {
    throw new Error("Invalid display-labels.json");
  }
  displayLabels = labels;
  Object.assign(DEFAULT_VARIABLE_LABELS, labels.viewer?.defaultVariableLabels || {});
  Object.assign(PALETTE_LABELS, labels.viewer?.paletteLabels || {});
}

export function portalTitle(portalId) {
  const id = String(portalId || "");
  return displayedLabel(
    `viewer.portalTitles.${id}`,
    displayLabels?.viewer?.portalTitles?.[id] || id,
  );
}

export function menuDisplayLabel(portalId, field, key) {
  const value = String(key || "");
  const portal = displayLabels?.portals?.[portalId] || {};
  const label = portal[field]?.[value]
    || (field === "frequency" ? displayLabels?.common?.frequency?.[value] : null)
    || (value === "unknown" ? displayLabels?.common?.unknown : null)
    || value;
  return displayedLabel(`portals.${portalId}.${field}.${value}`, label);
}

export function defaultVariableLabel(variableCode) {
  const code = String(variableCode || "");
  return displayedLabel(
    `viewer.defaultVariableLabels.${code}`,
    DEFAULT_VARIABLE_LABELS[code] || DEFAULT_VARIABLE_LABELS[code.toLowerCase()] || code,
  );
}

export function paletteLabel(paletteId) {
  const id = String(paletteId || "");
  return displayedLabel(`viewer.paletteLabels.${id}`, PALETTE_LABELS[id] || id);
}

export const CRS_OPTIONS = [
  { code: "CRS:84", label: "CRS:84" },
  { code: "EPSG:4326", label: "EPSG:4326" },
  { code: "EPSG:3857", label: "EPSG:3857" },
  { code: "EPSG:3978", label: "EPSG:3978" },
  { code: "EPSG:3005", label: "EPSG:3005" },
];

export const DEFAULT_CANADA_BBOX_4326 = {
  west: -141,
  south: 41,
  east: -52,
  north: 84.5,
};

export function normalizePortalId(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

export function isKnownPortalId(value) {
  const id = normalizePortalId(value);
  return !!id && KNOWN_PORTALS.some((portal) => portal.id === id);
}

export function isEnabledPortalId(value) {
  const id = normalizePortalId(value);
  return !!id && ENABLED_PORTALS.some((portal) => portal.id === id);
}

export function buildDefaultPortalConfig(portalId) {
  const id = normalizePortalId(portalId);
  const known = KNOWN_PORTALS.find((portal) => portal.id === id);

  return {
    id,
    title: portalTitle(id),
    mount: known?.mount || id,
    threddsRoot: "/pdp-next/thredds/",
    defaultCrs: known?.defaultCrs || "EPSG:3857",
    groups: [
      {
        id: "default",
        label: "Datasets",
        baseCatalogPath: `data/${known?.mount || id}`,
        files: { excludeAnySubstr: ["/derived/", "/Derived/", "derived/"] },
        variable: { fromFilename: { type: "prefix", toLowerCase: true } },
      },
    ],
  };
}

export function readPortalId() {
  const url = new URL(window.location.href);
  const raw = normalizePortalId(url.searchParams.get(PORTAL_PARAM_KEY));
  if (isEnabledPortalId(raw)) return raw;
  const match = url.pathname.match(/\/portal(?:=|\/)([^/]+)\/?$/i);
  const pathPortalId = normalizePortalId(match?.[1]);
  if (isEnabledPortalId(pathPortalId)) return pathPortalId;
  return null;
}

export function buildPortalUrl(portalId, href = window.location.href) {
  const id = normalizePortalId(portalId);
  const url = new URL(href);
  const inspectLabels = url.searchParams.get(LABEL_KEYS_PARAM) === "1";
  url.pathname = url.pathname.replace(/\/portal(?:=|\/)[^/]+\/?$/i, "/");
  url.search = "";
  if (id) url.searchParams.set(PORTAL_PARAM_KEY, id);
  if (inspectLabels) url.searchParams.set(LABEL_KEYS_PARAM, "1");
  return url.toString();
}

function finiteUrlNumber(value) {
  if (value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function readViewerUrlState(href = window.location.href) {
  const params = new URL(href).searchParams;
  const rawView = String(params.get("view") || "")
    .split(",")
    .map(finiteUrlNumber);
  const view =
    rawView.length === 4 &&
    rawView.every((value) => value !== null) &&
    rawView[0] < rawView[2] &&
    rawView[1] < rawView[3]
      ? rawView
      : null;
  const colors = finiteUrlNumber(params.get("colors"));
  const opacity = finiteUrlNumber(params.get("opacity"));

  return {
    selection: readSelectionParams(params),
    source: params.get("source"),
    dataset: String(params.get("dataset") || "").trim() || null,
    variable: String(params.get("variable") || "").trim() || null,
    view,
    crs:
      String(params.get("crs") || "")
        .trim()
        .toUpperCase() || null,
    palette: String(params.get("palette") || "").trim() || null,
    style: String(params.get("style") || "").trim() || null,
    scaleType: ["linear", "log"].includes(params.get("scaleType")) ? params.get("scaleType") : null,
    min: finiteUrlNumber(params.get("min")),
    max: finiteUrlNumber(params.get("max")),
    colors: colors === null ? null : Math.round(colors),
    opacity: opacity === null ? null : Math.round(opacity),
    time: String(params.get("time") || "").trim() || null,
  };
}

function compactUrlNumber(value, precision = 6) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return String(Number(number.toFixed(precision)));
}

export function buildViewerUrl(
  portalId,
  viewerState,
  href = window.location.href,
) {
  const url = new URL(buildPortalUrl(portalId, href));
  const setString = (key, value) => {
    const text = String(value || "").trim();
    if (text) url.searchParams.set(key, text);
  };
  setString("dataset", viewerState?.dataset);
  setString("variable", viewerState?.variable);
  if (Array.isArray(viewerState?.view) && viewerState.view.length === 4) {
    const view = viewerState.view.map((value) => compactUrlNumber(value));
    if (view.every((value) => value !== null)) {
      url.searchParams.set("view", view.join(","));
    }
  }
  setString("crs", viewerState?.crs);
  setString("palette", viewerState?.palette);
  setString("style", viewerState?.style);
  setString("scaleType", viewerState?.scaleType);
  const minValue = finiteUrlNumber(viewerState?.min);
  const maxValue = finiteUrlNumber(viewerState?.max);
  const min = minValue === null ? null : String(minValue);
  const max = maxValue === null ? null : String(maxValue);
  const colors = compactUrlNumber(viewerState?.colors, 0);
  const opacity = compactUrlNumber(viewerState?.opacity, 0);
  if (min !== null) url.searchParams.set("min", min);
  if (max !== null) url.searchParams.set("max", max);
  if (colors !== null) url.searchParams.set("colors", colors);
  if (opacity !== null) url.searchParams.set("opacity", opacity);
  setString("time", viewerState?.time);
  writeSelectionParams(url.searchParams, viewerState?.selection);
  return url.toString();
}

export function readDefaultPortalId() {
  const runtimeDefault = runtimeConfig.defaultPortal || window.PDP_DEFAULT_PORTAL_ID;
  const candidate = normalizePortalId(runtimeDefault || DEFAULT_PORTAL_ID);
  if (candidate && isEnabledPortalId(candidate)) return candidate;
  if (isEnabledPortalId(DEFAULT_PORTAL_ID)) return DEFAULT_PORTAL_ID;
  return ENABLED_PORTALS[0]?.id || null;
}
