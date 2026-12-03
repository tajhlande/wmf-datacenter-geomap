// Join regions (geometry) with geo-maps (preferences).

import { resolve, listLeaves } from './geomaps.js';

// GeoIP pseudo-codes that have no territory to draw.
const PSEUDO = new Set(['AP', 'EU', 'A1', 'A2', 'O1']);

/**
 * @returns {{ assignments: object[], warnings: string[] }}
 *   assignments: one per region, { id, name, path, centroid, geometry,
 *                first, list, source }  (source: 'explicit' | 'default:…')
 */
export function assignRegions(regions, geoMap, datacenters) {
  const warnings = [];
  const assignments = regions.map((r) => {
    const { list, source } = resolve(geoMap, r.path);
    return { ...r, first: list?.[0] ?? null, list: list ?? [], source };
  });

  // geo-maps entries we have no polygon for (tiny islands, pseudo-codes like
  // EU/AP). Reported, not fatal.
  const have = new Set(regions.map((r) => r.path.filter(Boolean).join('/')));
  const missing = listLeaves(geoMap)
    .map((l) => l.path.join('/'))
    .filter((p) => !have.has(p) && !PSEUDO.has(p.split('/').pop()));
  if (missing.length) warnings.push(`No map polygon for ${missing.length} geo-maps entries: ${missing.join(', ')}`);

  // Regions whose GeoIP continent we couldn't determine fell back to the global default.
  const noCont = regions.filter((r) => !r.path[0]).map((r) => r.id);
  if (noCont.length) warnings.push(`Unknown continent (used global default): ${noCont.join(', ')}`);

  // Countries listed under a continent other than the one Natural Earth gives,
  // which would otherwise silently pick up the wrong default.
  const listedAt = new Map(listLeaves(geoMap).filter((l) => l.path.length === 2).map((l) => [l.path[1], l.path[0]]));
  for (const a of assignments) {
    const cc = a.path[1];
    if (a.path.length === 2 && listedAt.has(cc) && listedAt.get(cc) !== a.path[0]) {
      warnings.push(`${cc} is listed under ${listedAt.get(cc)} but mapped to ${a.path[0]}; add it to CONTINENT_OVERRIDES`);
    }
  }

  const unknownDCs = [...new Set(assignments.map((a) => a.first))].filter((d) => d && !datacenters[d]);
  if (unknownDCs.length) warnings.push(`Data centers in geo-maps missing from datacenters.js: ${unknownDCs.join(', ')}`);

  return { assignments, warnings };
}

// Flat table for diffing between runs.
export function toRows(assignments) {
  return assignments
    .map(({ id, name, path, first, list, source, centroid }) => ({
      id, name, continent: path[0], first, source,
      preference: list.join(' '), lon: +centroid[0].toFixed(3), lat: +centroid[1].toFixed(3),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function toCSV(rows) {
  const cols = Object.keys(rows[0]);
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c] ?? '')).join(','))].join('\n') + '\n';
}
