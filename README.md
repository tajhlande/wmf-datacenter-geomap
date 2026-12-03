# wmf-geomap

Draws which Wikimedia data center each country (and each US state and
Canadian province) reaches first, according to `geo-maps` in
[operations/dns](https://gerrit.wikimedia.org/r/plugins/gitiles/operations/dns/+/refs/heads/master/geo-maps).

```
npm install
npm run build          # fetch latest geo-maps from Gerrit, write out/
npm run build:png      # same, plus a 2x PNG
```

Outputs in `out/`:

- `wmf-geomap.svg`: the map. Hover any region for its full preference order.
- `index.html`: a small page that loads `wmf-geomap.svg` (via `<object>`, so
  hover still works) scaled to fill the browser window. Serve both together.
- `assignments.csv` / `assignments.json`: one row per region with first choice,
  full order, and whether the entry is explicit or inherited from a default.
  Diff these between runs to see what changed.

Other flags: `--geo-maps path/to/geo-maps` (local checkout, e.g. to preview an
unmerged change), `--offline` (use cached copies only), `--no-subdivide`
(US and CA as single countries), `--out DIR`, `--width N`.

## How it reads geo-maps

geo-maps nests continent → country → subdivision. A region that isn't listed
gets the nearest enclosing `default`, the same way gdnsd resolves it:
Jamaica isn't listed under `NA`, and `NA` has no default, so it falls to the
top-level default (codfw). Those inherited assignments are drawn as dashed arcs.

## Pieces

| File | Job |
|---|---|
| `src/datacenters.js` | Sites: airport coordinates and ClusterMap colors. Add new sites here. |
| `src/geomaps.js` | Fetch, parse (generic gdnsd config parser), resolve with default fallback. |
| `src/geography.js` | Natural Earth 1:50m map units + US/CA admin-1, centroids, GeoIP continents. |
| `src/assign.js` | Join the two; emit warnings and CSV/JSON rows. |
| `src/render.js` | Pure `renderSVG(assignments, datacenters, opts)` and `renderHTML(svgFile)`; no I/O. |
| `bin/build.js` | CLI wiring. |

## Warnings worth acting on

The build prints warnings rather than failing:

- **DC missing from datacenters.js**: a new site appeared in geo-maps. Add it.
- **Listed under X but mapped to Y**: Natural Earth and GeoIP disagree on a
  country's continent, so it could pick up the wrong default. Add the code to
  `CONTINENT_OVERRIDES` in `src/geography.js`.
- **No map polygon**: places too small for 1:50m data (currently Gibraltar and
  US Minor Outlying Islands). Harmless.

Arcs run from the centroid of each region's largest polygon to the airport the
site is named after. Uninhabited sub-Antarctic territories are coloured but
get no arc (`noArcs` in `renderSVG` options); Antarctica is omitted.
