// Data center definitions.
//
// Coordinates are the nearby airport each site is named after (good enough
// for drawing arcs). Hues/lightness come straight from
// https://wikitech.wikimedia.org/wiki/Template:ClusterMap/style.css
// so this map matches the reference ClusterMap.
//
// `label` places the name like ClusterMap does: t/b + l/r of the dot.
//
// To add a site: add an entry here. Any DC that appears in geo-maps but not
// here is reported as a warning and drawn in neutral grey.

export const DATACENTERS = {
  eqiad: { label: 'tr', airport: 'IAD', city: 'Ashburn, Virginia',       lat: 38.9531, lon: -77.4565,  hue: 200, light: 45 },
  codfw: { label: 'br', airport: 'DFW', city: 'Carrollton, Texas',       lat: 32.8968, lon: -97.0380,  hue: 120, light: 35 },
  ulsfo: { label: 'bl', airport: 'SFO', city: 'San Francisco, California', lat: 37.6190, lon: -122.3750, hue: 50,  light: 45 },
  esams: { label: 'tr', airport: 'AMS', city: 'Amsterdam, Netherlands',  lat: 52.3086, lon: 4.7639,    hue: 23,  light: 45 },
  drmrs: { label: 'br', airport: 'MRS', city: 'Marseille, France',       lat: 43.4367, lon: 5.2150,    hue: 352, light: 45 },
  eqsin: { label: 'br', airport: 'SIN', city: 'Singapore',               lat: 1.3502,  lon: 103.9940,  hue: 250, light: 35 },
  magru: { label: 'br', airport: 'GRU', city: 'São Paulo, Brazil',       lat: -23.4356, lon: -46.4731, hue: 275, light: 45 },
};

// Full-strength marker/arc color, as in ClusterMap.
export const dcColor = (dc) =>
  dc ? `hsl(${dc.hue}, 100%, ${dc.light}%)` : '#a2a9b1';

// Pale tint of the same hue for filling served regions.
export const dcFill = (dc) =>
  dc ? `hsl(${dc.hue}, 85%, 86%)` : '#eaecf0';
