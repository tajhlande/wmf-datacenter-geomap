// Load country (and selected subdivision) polygons from Natural Earth and
// turn them into "regions" keyed the way geo-maps keys them.
//
// We use the admin-0 *map units* layer rather than plain countries because it
// splits overseas territories GeoIP treats as separate countries (French
// Guiana, Réunion, Svalbard, ...). Map units that share an ISO code (e.g. the
// four UK nations) are merged back together.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { geoArea, geoCentroid } from 'd3-geo';

const NE_VERSION = 'v5.1.2';
const NE_BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_VERSION}/geojson`;
export const SOURCES = {
  countries: 'ne_50m_admin_0_map_units.geojson',
  subdivisions: 'ne_50m_admin_1_states_provinces.geojson',
};

// Natural Earth features without a usable ISO_A2, folded into the code GeoIP uses.
const NAME_ALIASES = { 'Somaliland': 'SO', 'N. Cyprus': 'CY', 'Siachen Glacier': 'IN' };

// Natural Earth continent names → GeoIP continent codes used in geo-maps.
const CONTINENTS = {
  'Africa': 'AF', 'Asia': 'AS', 'Europe': 'EU', 'North America': 'NA',
  'South America': 'SA', 'Oceania': 'OC', 'Antarctica': 'AN',
};
// GeoIP continent for places Natural Earth files under "Seven seas (open ocean)"
// or where its continent differs from MaxMind's. Extend as needed.
export const CONTINENT_OVERRIDES = {
  MU: 'AF', SC: 'AF', SH: 'AF', RE: 'AF', IO: 'AS', MV: 'AS',
  TF: 'AN', HM: 'AN', BV: 'AN', GS: 'AN',
  CY: 'EU', // GeoIP files Cyprus under EU
};

async function loadJSON(name, cacheDir, offline) {
  const file = path.join(cacheDir, name);
  if (!existsSync(file)) {
    if (offline) throw new Error(`${file} is not cached and --offline was given`);
    const res = await fetch(`${NE_BASE}/${name}`);
    if (!res.ok) throw new Error(`Natural Earth fetch failed: HTTP ${res.status} for ${name}`);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, await res.text());
  }
  return JSON.parse(await readFile(file, 'utf8'));
}

// d3 wants clockwise exterior rings; flip any polygon whose area says it's inside-out.
function rewind(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const fixed = polys.map((rings) => {
    const poly = { type: 'Polygon', coordinates: rings };
    return geoArea(poly) > 2 * Math.PI ? rings.map((r) => [...r].reverse()) : rings;
  });
  return { type: 'MultiPolygon', coordinates: fixed };
}

// Centroid of the single largest polygon, so e.g. Kiribati or Chile get a
// point on land rather than in the ocean between their parts.
function mainCentroid(multipolygon) {
  let best = null, bestArea = -1;
  for (const rings of multipolygon.coordinates) {
    const poly = { type: 'Polygon', coordinates: rings };
    const a = geoArea(poly);
    if (a > bestArea) { bestArea = a; best = poly; }
  }
  return geoCentroid(best);
}

function mergeGroups(features, keyFn) {
  const groups = new Map();
  for (const f of features) {
    const key = keyFn(f);
    if (!key) continue;
    const g = groups.get(key) ?? { features: [], coords: [], main: null, mainArea: -1 };
    const geom = rewind(f.geometry);
    const area = geoArea(geom);
    g.features.push(f);
    g.coords.push(...geom.coordinates);
    // The largest piece decides continent and name (mainland Portugal, not Madeira).
    if (area > g.mainArea) { g.main = f; g.mainArea = area; }
    groups.set(key, g);
  }
  return groups;
}

/**
 * Build the list of regions to colour and draw arcs from.
 *
 * Each region: { id, name, path: [continent, country, subdivision?], geometry, centroid }
 *
 * @param {object}   opts
 * @param {string}   opts.cacheDir      where Natural Earth files are cached
 * @param {string[]} opts.subdivide     ISO country codes to split by subdivision
 *                                      (geo-maps does this for US and CA)
 * @param {string[]} opts.exclude       ISO codes to leave off the map entirely
 * @param {boolean}  opts.offline       fail rather than download
 */
export async function loadRegions({
  cacheDir = 'cache', subdivide = ['US', 'CA'], exclude = ['AQ'], offline = false,
} = {}) {
  const countries = await loadJSON(SOURCES.countries, cacheDir, offline);

  const codeOf = (f) => {
    const p = f.properties;
    const code = NAME_ALIASES[p.NAME] ?? p.ISO_A2_EH;
    return code && code !== '-99' && !exclude.includes(code) ? code : null;
  };
  const groups = mergeGroups(countries.features, codeOf);

  const regions = [];
  for (const [code, g] of groups) {
    if (subdivide.includes(code)) continue;
    const p = g.main.properties;
    const continent = CONTINENT_OVERRIDES[code] ?? CONTINENTS[p.CONTINENT] ?? null;
    const geometry = { type: 'MultiPolygon', coordinates: g.coords };
    regions.push({
      id: code, name: p.NAME_EN ?? p.NAME, path: [continent, code],
      geometry, centroid: mainCentroid(geometry),
    });
  }

  if (subdivide.length) {
    const admin1 = await loadJSON(SOURCES.subdivisions, cacheDir, offline);
    const subs = admin1.features.filter((f) => subdivide.includes(f.properties.iso_a2));
    const subGroups = mergeGroups(subs, (f) => f.properties.iso_3166_2);
    for (const [iso, g] of subGroups) {
      const p = g.features[0].properties;
      const [cc, sub] = iso.split('-');
      const parent = groups.get(cc)?.main.properties;
      const continent = CONTINENT_OVERRIDES[cc] ?? CONTINENTS[parent?.CONTINENT] ?? null;
      const geometry = { type: 'MultiPolygon', coordinates: g.coords };
      regions.push({
        id: iso, name: p.name_en ?? p.name, path: [continent, cc, sub],
        geometry, centroid: mainCentroid(geometry),
      });
    }
  }
  return regions;
}
