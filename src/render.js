// Render assignments to a standalone SVG string. Pure function: no I/O, so it
// can be reused in a browser bundle or another pipeline.

import { geoEqualEarth, geoPath } from 'd3-geo';
import { dcColor, dcFill } from './datacenters.js';

const FONT = "-apple-system, 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Lato', 'Helvetica Neue', 'Arial', sans-serif";
const LINK = '#3366cc';   // Wikimedia link blue, as on the ClusterMap labels
const INK = '#202122';
const MUTED = '#54595d';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (n) => Math.round(n * 10) / 10;
// Round path coordinates to 0.1px to keep the file small.
const tidy = (d) => d && d.replace(/-?\d+\.\d+/g, (n) => r1(+n));

/**
 * @param {object[]} assignments   from assignRegions()
 * @param {object}   datacenters   DATACENTERS map
 * @param {object}   [opts]
 * @param {number}   [opts.width=1400]
 * @param {number}   [opts.curvature=0.22]  arc bow as a fraction of chord length
 * @param {string}   [opts.title]
 * @param {string}   [opts.footnote]
 * @param {number[]} [opts.rotate=[-10,0]]  projection rotation (λ, φ)
 */
export function renderSVG(assignments, datacenters, opts = {}) {
  const {
    width = 1400,
    curvature = 0.22,
    rotate = [-10, 0],
    title = 'First-choice Wikimedia data center by country',
    subtitle = 'Each arc runs from a country to the data center geo-maps lists first for it. US states and Canadian provinces are mapped individually, as geo-maps does.',
    footnote = '',
    noArcs = ['BV', 'HM', 'GS', 'TF'], // uninhabited: filled, but no arc
  } = opts;

  const top = 96, mapH = Math.round(width * 0.43), legendH = 120;
  const height = top + mapH + legendH;

  const land = { type: 'FeatureCollection', features: assignments.map((a) => ({ type: 'Feature', geometry: a.geometry })) };
  const projection = geoEqualEarth().rotate(rotate).fitExtent([[16, top], [width - 16, top + mapH]], land);
  const path = geoPath(projection);

  const dcIds = Object.keys(datacenters);
  const counts = Object.fromEntries(dcIds.map((d) => [d, 0]));
  for (const a of assignments) if (a.first in counts) counts[a.first]++;

  // --- regions -------------------------------------------------------------
  const regionSVG = assignments.map((a) => {
    const dc = datacenters[a.first];
    const how = a.source === 'explicit' ? 'listed in geo-maps' : `via ${a.source.replace('default:', '')} default`;
    const tip = `${a.name} (${a.id}): ${a.first ?? 'none'} first, ${how}\nOrder: ${a.list.join(', ')}`;
    return `<path data-r="${esc(a.id)}" d="${tidy(path(a.geometry))}" fill="${dcFill(dc)}"><title>${esc(tip)}</title></path>`;
  }).join('\n');

  // --- arcs ------------------------------------------------------------------
  // Screen-space quadratic curves, all bowing the same way so flows into a
  // hub read as a pinwheel. When the short way round crosses the map's edge
  // (e.g. New Zealand to San Francisco), draw two curves to "ghost" copies of
  // the endpoints one world-width away, and clip them at the map outline.
  const [cx0] = projection([-rotate[0], 0]);           // x of the central meridian
  const rel = (lon) => ((lon + rotate[0] + 540) % 360) - 180;
  // Equal Earth x is linear in longitude at a fixed latitude, so a point's
  // copy 360° away sits at the same y with x scaled about the centre.
  const ghost = ([x, y], lon, shift) => {
    const l = rel(lon);
    return l === 0 ? null : [cx0 + (x - cx0) * (l + shift) / l, y];
  };
  const curve = ([x0, y0], [x1, y1]) => {
    const dx = x1 - x0, dy = y1 - y0;
    const cx = (x0 + x1) / 2 + dy * curvature, cy = (y0 + y1) / 2 - dx * curvature;
    return `M${r1(x0)},${r1(y0)}Q${r1(cx)},${r1(cy)} ${r1(x1)},${r1(y1)}`;
  };

  const arcs = Object.fromEntries(dcIds.map((d) => [d, []]));
  for (const a of assignments) {
    const dc = datacenters[a.first];
    if (!dc || noArcs.includes(a.id)) continue;
    const from = a.centroid, to = [dc.lon, dc.lat];
    const p0 = projection(from), p1 = projection(to);
    if (!p0 || !p1) continue;
    if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 3) continue; // region contains its own DC
    const dashed = a.source !== 'explicit';
    const lf = rel(from[0]), lt = rel(to[0]);
    let d;
    if (Math.abs(lt - lf) > 180) {
      const s = lt > lf ? -360 : 360;          // direction to the ghost copy of the target
      const g1 = ghost(p1, to[0], s), g0 = ghost(p0, from[0], -s);
      d = [g1 && curve(p0, g1), g0 && curve(g0, p1)].filter(Boolean).join('');
    } else {
      d = curve(p0, p1);
    }
    arcs[a.first].push({ id: a.id, d, dashed, origin: p0 });
  }
  const arcSVG = dcIds.map((id) => {
    const col = dcColor(datacenters[id]);
    const sorted = [...arcs[id]].sort((a, b) => b.dashed - a.dashed);
    const paths = sorted.map((a) =>
      `<path data-a="${esc(a.id)}" d="${a.d}"${a.dashed ? ' stroke-dasharray="4 3"' : ''}/>`).join('');
    const dots = arcs[id].map((a) => `<circle data-a="${esc(a.id)}" cx="${r1(a.origin[0])}" cy="${r1(a.origin[1])}" r="1.6"/>`).join('');
    return `<g class="arcs" data-dc="${id}" stroke="${col}" fill="none">${paths}</g><g class="dots" fill="${col}">${dots}</g>`;
  }).join('\n');
  // Hovering a region thickens its arc. Pure CSS (:has), so the SVG stays
  // script-free; it works wherever the SVG is interactive (opened directly,
  // inline, or via <object>), not when embedded as <img>.
  const linked = Object.values(arcs).flat().map((a) => a.id);
  const sel = (tail) => linked.map((id) => `svg:has([data-r="${id}"]:hover) ${tail}[data-a="${id}"]`).join(',\n');
  const hoverCSS = linked.length ? `${sel('path')} { stroke-width: 3.2; stroke-opacity: 1; }
${sel('circle')} { r: 3.5; }` : '';
  const spherePath = tidy(path({ type: 'Sphere' }));

  // --- data center markers, styled after ClusterMap ------------------------
  const markerSVG = dcIds.map((id) => {
    const dc = datacenters[id];
    const p = projection([dc.lon, dc.lat]);
    if (!p) return '';
    const [x, y] = p.map(r1), col = dcColor(dc);
    const [v, h] = (dc.label ?? 'br').split('');
    const tx = h === 'l' ? x - 10 : x + 10, ty = v === 't' ? y - 12 : y + 26;
    return `<g class="dc"><title>${esc(`${id}: ${dc.city} (${dc.airport}), first choice for ${counts[id]} regions`)}</title>
<g class="halo" fill="${col}"><circle cx="${x}" cy="${y}" r="30" opacity=".10"/><circle cx="${x}" cy="${y}" r="20" opacity=".14"/><circle cx="${x}" cy="${y}" r="11" opacity=".2"/></g>
<circle cx="${x}" cy="${y}" r="7" fill="${col}" stroke="#fff" stroke-width="2"/>
<text x="${tx}" y="${ty}" text-anchor="${h === 'l' ? 'end' : 'start'}" class="dclabel">${id}</text></g>`;
  }).join('\n');

  // --- legend -----------------------------------------------------------------
  const ly = top + mapH + 34;
  const colW = (width - 64) / dcIds.length;
  const legendSVG = dcIds.map((id, i) => {
    const dc = datacenters[id], x = 32 + i * colW;
    return `<g transform="translate(${r1(x)},${ly})">
<rect width="14" height="14" rx="3" fill="${dcFill(dc)}" stroke="${dcColor(dc)}" stroke-width="2"/>
<text x="22" y="12" class="lg-name">${id}</text>
<text x="22" y="31" class="lg-sub">${esc(dc.city.split(',')[0])}, ${counts[id]} region${counts[id] === 1 ? '' : 's'}</text></g>`;
  }).join('\n');
  const ky = ly + 60;
  const keySVG = `<g transform="translate(32,${ky})" class="lg-sub">
<path d="M0,-4h30" stroke="${MUTED}" stroke-width="1.5"/><text x="38" y="0">Listed in geo-maps</text>
<path d="M200,-4h30" stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="238" y="0">Falls through to a continent or global default</text>
</g>
<text x="${width - 32}" y="${ky}" text-anchor="end" class="lg-sub">${esc(footnote)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="${FONT}">
<style>
  /* In a browser, fill whatever box the SVG is shown in (e.g. the object tag
     in index.html); width/height above still give tools like resvg a fixed
     size. No angle brackets in here: this is XML, they'd be parsed as tags. */
  svg { width: 100%; height: 100%; }
  .regions path { stroke: #72777d; stroke-width: .45; stroke-linejoin: round; }
  .regions path:hover { stroke: ${INK}; stroke-width: 1.2; }
  .arcs path { stroke-width: 1.1; stroke-opacity: .6; stroke-linecap: round; }
  /* Decoration lets the mouse through to the countries underneath. Only the
     solid data center dot stays hoverable, for its tooltip. */
  .arcs, .dots, .halo, .dclabel { pointer-events: none; }
${hoverCSS}
  .dclabel { font-size: 20px; font-weight: 700; fill: ${LINK}; paint-order: stroke; stroke: #fff; stroke-width: 4px; stroke-linejoin: round; }
  .title { font-size: 26px; fill: ${INK}; }
  .subtitle { font-size: 14px; fill: ${MUTED}; }
  .lg-name { font-size: 15px; font-weight: 700; fill: ${INK}; }
  .lg-sub { font-size: 13px; fill: ${MUTED}; }
</style>
<rect width="100%" height="100%" fill="#fff"/>
<defs>
  <clipPath id="map-sphere"><path d="${spherePath}"/></clipPath>
  <clipPath id="map-frame"><rect x="0" y="${top - 12}" width="${width}" height="${mapH + 24}"/></clipPath>
</defs>
<text x="${width / 2}" y="42" text-anchor="middle" class="title">${esc(title)}</text>
<text x="${width / 2}" y="68" text-anchor="middle" class="subtitle">${esc(subtitle)}</text>
<g class="regions">${regionSVG}</g>
<g clip-path="url(#map-frame)"><g clip-path="url(#map-sphere)">
${arcSVG}
</g></g>
${markerSVG}
${legendSVG}
${keySVG}
</svg>
`;
}

/**
 * A page that loads the SVG from renderSVG() and scales it to fill the
 * viewport (full width or full height, whichever fits first). It uses <object>
 * rather than <img> so the SVG's hover styles and tooltips still work.
 *
 * @param {string} svgFile  path to the SVG, relative to the page
 * @param {object} [opts]
 * @param {string} [opts.title]
 */
export function renderHTML(svgFile, opts = {}) {
  const { title = 'First-choice Wikimedia data center by country' } = opts;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  html, body { margin: 0; height: 100%; background: #fff; }
  object { display: block; width: 100vw; height: 100vh; }
</style>
</head>
<body>
<object data="${esc(svgFile)}" type="image/svg+xml"><a href="${esc(svgFile)}">${esc(title)}</a></object>
</body>
</html>
`;
}
