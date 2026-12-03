# PDP-Next

THREDDS-backed, database-free replacement for the Pacific Climate Data Portal (PDP) with projection support, additional palettes, and portal-based interactive map viewing.

## Layout

* `scripts/`: operational entrypoints
* `config/`: shared steward-editable display labels and external text
* `portal_meta_builder/`: shared metadata parsing and menu-building code
* `portal-prep/portal-file-patterns/`: source-of-truth file patterns for each portal
* `portal-meta/`: generated per-portal metadata JSON consumed by the viewer
* `viewer/`: current frontend/viewer assets
* `thredds/`: local THREDDS config and support files

## User documentation

The viewer's **?** button beside **Metadata** opens the app guide in a modal;
its tooltip and accessible label are **How to use**. The same
guide is available as a standalone page, with a separate guide for bulk access:

* How to use the portal: `docs/how-to.html` beneath the viewer URL
* Power-user guide: `docs/bulk-downloads.html` beneath the viewer URL

All guide prose, titles, and help button/dialog labels live in
[`config/external-text.json`](config/external-text.json). This follows the external
text pattern used by [Plan2Adapt](https://github.com/pacificclimate/plan2adapt-v2/blob/master/public/external-text/default.yaml),
using JSON to match the display-label sidecar without additional dependencies.
Keep `version: 1`, the `help` keys, and the `guides.howTo` /
`guides.bulkDownloads` keys stable; edit their values.

Each guide has a `title` and ordered `blocks`. Supported block types are
`heading`, `paragraph`, `list`, `code`, `image`, and `note`. Paragraphs, notes,
and list items accept either a plain string or an array mixing strings with
`{ "type": "strong", "text": "..." }`, `{ "type": "code", "text": "..." }`,
and `{ "type": "link", "text": "...", "href": "..." }` spans. Code blocks
use a `lines` array to keep shell and Python examples readable without escaped
newlines. Image blocks have `src`, `alt`, and `caption` fields. Relative links
and images resolve beneath `docs/`.

For example, a new paragraph block can be as simple as:

```json
{ "type": "paragraph", "text": "Choose a portal before selecting a dataset." }
```

Use `{{PDP_BASE}}` in guide text, links, or code examples for the running viewer's
public URL, including its trailing slash. The renderer resolves it from
`window.location.origin` and Vite's public base path, so production, development,
and alternate deployments show their own host and path. Shell variables such as
`${PDP_BASE}` remain literal for users to run.

Text is rendered with DOM text nodes. Apart from that one URL placeholder,
HTML, Markdown, JavaScript, and template expressions in strings are displayed
literally; links support HTTP(S) and mailto, and images support HTTP(S).

The viewer uses the external text baked into its image by default. A volume-mounted
file at `/usr/share/nginx/html/external-text.json` replaces that copy, allowing
content updates without rebuilding the image.

Local dev and preview serve `config/external-text.json` directly, just like
`config/display-labels.json`, with `no-store` headers so edits appear after a
refresh. Standalone HTML shells live in `viewer/docs/`;
Vite builds them as separate entry points. Screenshots live under
`viewer/public/docs/images/`. These guides are independent of the historical
raster documentation. Station API documentation is maintained separately at
<https://services.pacificclimate.org/portal/docs/>.

Documentation styling follows the web application conventions in
[`pcic-ui/style-ref`](https://github.com/pacificclimate/pcic-ui/tree/main/style-ref):
the official PCIC palette, system sans-serif interface stack, and system
monospace code stack. Shared guide styles and scoped colour/font tokens live in
`viewer/styles/guide.css`; modal layout lives in `viewer/styles/help.css`.
The screenshot in `docs/images/subsetting.png` shows the live viewer with BC
PRISM, a longitude/latitude box of `-128,48,-120,53`, and the download date range
`2000-01-01` to `2000-12-31`. Refresh it when those controls change.

The bulk guide uses the downloadable standard-library Python 3 helper
`viewer/public/docs/download-thredds.py` to generate fileServer URLs directly
from THREDDS XML catalogs and download a reviewed list. It includes macOS/Linux
and Windows launcher commands; no portal metadata download, GNU shell tools,
or third-party Python packages are required. `npm test` includes catalog,
resume, incomplete-transfer, and portable-filename checks for the helper.
Optional `catalog` filters `--scenario` (`--ssp` alias), `--variable`, `--model`, and `--frequency`
read known PCIC filename conventions. Repeat values for alternatives; different
fields are combined with AND. Frequency distinguishes time series from
climatologies (for example, `annual` versus `annClim`); it does not select dates
or aggregate data. Files missing a requested field in their filename are excluded.

## Production Files

The production metadata files are deployed under:

```text
/.../swarm_files/
```

The active generated metadata is in `portal-meta/*.json`. The production
min/max CSV and portal membership definitions are in `portal-prep/`:

```text
portal-meta/<portal>.json
portal-prep/pdp_min_max.csv
portal-prep/portal-file-patterns/<portal>.txt
```

`portal-meta/portal-meta-bu/` contains backup JSON files and is not an active
metadata output directory.

## Current Metadata Flow

1. Build or refresh the `/pdp/<portal>/<file>.nc` hardlink mirror from portal file patterns.
2. Export existing min/max ranges from the `modelmeta` database.
3. Build the ordered min/max CSV, scanning only files missing from the export.
4. Build `portal-meta/<portal>.json` from NetCDF metadata and normalized derived fields.

The metadata builder reads NetCDF metadata, normalizes common fields into
`metadata.derived`, and applies per-portal menu rules from
`portal_meta_builder/portals.py`.

See [`portal-prep/README.md`](portal-prep/README.md) for the complete,
copy-pasteable metadata preparation workflow.

## Customizing Display Labels

All steward-editable portal, dataset-menu, default-variable, and palette
display labels have one source of truth:

```text
config/display-labels.json
```

The viewer loads a published copy from `portal-meta/display-labels.json`; the
Git-tracked file above is its source of truth. Publish it with:

```bash
install -m 0644 config/display-labels.json /path/to/portal-meta/display-labels.json
```

Changing a display label does not change the underlying portal ID, dataset
identifier, filename, or THREDDS path.

### Label registry

The registry contains viewer portal titles, palette labels, and default variable
labels, plus per-portal menu headings and overrides for datasets/sources,
models, variables, scenarios, runs, periods, and frequencies. Values are keyed
by their stable metadata value or portal ID; change the value on the right,
never the key on the left.

The viewer fetches the published sidecar at startup. `portal_meta_builder/portals.py`
and `portal_meta_builder/metadata.py` retain the code that derives stable menu
keys. Menu order and grouping rules remain code because they define behaviour
rather than text.

Label-only changes need neither a viewer rebuild nor portal metadata
regeneration. Users receive the new labels after refreshing the viewer.

For local development, `npm run dev` serves `config/display-labels.json` at
the same sidecar URL, so no copy to a development metadata directory is needed.

### Inspecting label keys

Append `labelKeys=1` to a viewer URL to replace each sidecar-backed label with
its `display-labels.json` lookup key. For example:

```text
http://127.0.0.1:4173/pdp-next/?portal=canada_mosaic&labelKeys=1
```

Use `&labelKeys=1` when the URL already has parameters. This works locally and
in a deployment running the updated viewer. It covers portal titles, palettes,
default variable labels, and generated menu labels; ordinary UI copy such as
section headings and buttons is not yet part of the label registry.

### Regenerating portal metadata

Portal-specific menu configuration is compiled into:

```text
portal-meta/<portal>.json
```

Do not edit these JSON files directly. They are generated output and will be
overwritten by subsequent metadata builds.

After changing menu grouping or stable menu-key derivation, regenerate the
affected portal:

```bash
python3 scripts/update-portal-meta.py --portal <portal>
```

For example:

```bash
python3 scripts/update-portal-meta.py --portal prism
```

See [`portal-prep/README.md`](portal-prep/README.md) for the full metadata
preparation and rebuild workflow.

## Scripts

### Run the frontend locally

Run the local viewer while proxying portal metadata, THREDDS, and
ncpartitioner requests to Beehive:

```bash
npm run dev
```

Then open http://127.0.0.1:4173/pdp-next/. Vite serves the frontend from
`viewer/` and proxies `/pdp-next/portal-meta/`,
`/pdp-next/thredds/`, and `/pdp-next/ncpartitioner/` through the
same-origin development proxy.

The defaults can be overridden when needed:

```bash
PDP_DEV_PORT=8080 \
PDP_DEV_UPSTREAM=https://beehive.pacificclimate.org \
npm run dev
```

To test a restricted portal rollout locally, use the same environment variables
as the deployed viewer:

```bash
ENABLED_PORTALS=gridded_daily,canada_mosaic,prism,vicgl \
DEFAULT_PORTAL_ID=canada_mosaic \
npm run dev
```

For a persistent local setup, copy `.env.local.example` to `.env.local` and
edit the values. `npm run dev` loads `.env.local` when it exists; the file is
ignored by Git.

### Configure portals at deployment time

The viewer image recognizes the portals declared in `viewer/js/core/config.js`.
A deployment can expose a subset and choose its default without rebuilding the
image:

```yaml
services:
  viewer:
    environment:
      ENABLED_PORTALS: canada_mosaic,prism,vicgl
      DEFAULT_PORTAL_ID: canada_mosaic
```

`ENABLED_PORTALS` is a comma-separated list of recognized portal IDs. If it
is unset or empty, all recognized portals are enabled. If the configured
default is not enabled, the viewer falls back to `canada_mosaic` when available,
then to the first enabled portal.

Build the deployable static frontend and optionally serve that build locally:

```bash
npm run build
npm run preview
```

The default public base is `/pdp-next/`. Set `PDP_VITE_BASE` at build time if
the viewer is deployed at a different path.

### Build hardlink mirror

```bash
python3 scripts/gen_hardlinks.py
python3 scripts/gen_hardlinks.py --portal prism --portal vicgl
```

Uses file-pattern definitions from `portal-prep/portal-file-patterns/`.

### Compute rendering min/max CSV

```bash
export PDP_MODELMETA_URL='postgresql://USERNAME@HOSTNAME:5432/modelmeta'

psql --no-psqlrc --quiet --csv --dbname "$PDP_MODELMETA_URL" \
  --file portal-prep/min_max_query.sql \
  > portal-prep/db-export.csv

python3 scripts/calculate-portal-minmax.py \
  --db-csv portal-prep/db-export.csv \
  --out-csv portal-prep/pdp_min_max.csv \
  --all
```

Uses `portal-prep/db-export.csv` as its first source and scans remaining files
in bounded chunks. The reduced export query is
`portal-prep/min_max_query.sql`. Writes `portal-prep/pdp_min_max.csv`.

### Build portal metadata JSON

```bash
python3 scripts/update-portal-meta.py --prune
python3 scripts/update-portal-meta.py --portal prism
```

Writes `portal-meta/<portal>.json`.

## Adding A New Portal

1. Add a portal pattern file at `portal-prep/portal-file-patterns/<portal>.txt`.
2. Add a portal definition in `portal_meta_builder/portals.py`.
3. Run `scripts/gen_hardlinks.py` for the portal.
4. If ModelMeta contains the portal's ensemble, add its database ensemble name
   to `portal-prep/min_max_query.sql` and regenerate `portal-prep/db-export.csv`.
5. Run `scripts/calculate-portal-minmax.py --portal <portal>`.
6. Run `scripts/update-portal-meta.py --portal <portal>`.
7. Add the portal's operational definition to `viewer/js/core/config.js`.
8. Add its title, headings, and any desired value overrides to
   `config/display-labels.json`, then publish the sidecar.

For a portal named `example`, the label registry needs entries like:

```json
{
  "viewer": {
    "portalTitles": { "example": "Example Climate Data" }
  },
  "portals": {
    "example": {
      "headings": { "variable": "Variable" },
      "variable": { "tas": "Mean Temperature" }
    }
  }
}
```

Publish the updated label sidecar to the same directory served by the viewer:

```bash
install -m 0644 config/display-labels.json /path/to/portal-meta/display-labels.json
```

If the portal needs custom menu labels or grouping, add a focused menu builder in
`portal_meta_builder/portals.py`. If it needs additional normalized metadata,
add that in `portal_meta_builder/metadata.py`.
