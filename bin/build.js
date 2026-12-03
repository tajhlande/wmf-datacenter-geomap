#!/usr/bin/env node
// Rebuild the first-choice data center map from operations/dns geo-maps.
//
//   node bin/build.js                    fetch latest geo-maps from Gerrit
//   node bin/build.js --geo-maps FILE    use a local checkout instead
//   node bin/build.js --offline          use cache/geo-maps and cached map data
//   node bin/build.js --no-subdivide     treat US and CA as single countries
//   node bin/build.js --out DIR          output directory (default: out)
//   node bin/build.js --png              also write a PNG (needs @resvg/resvg-js)

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { DATACENTERS } from '../src/datacenters.js';
import { GEOMAPS_URL, fetchGeoMaps, fetchGeoMapsCommit, parseConfig, getGeoMap } from '../src/geomaps.js';
import { loadRegions } from '../src/geography.js';
import { assignRegions, toRows, toCSV } from '../src/assign.js';
import { renderSVG, renderHTML } from '../src/render.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { values: args } = parseArgs({
  options: {
    'geo-maps': { type: 'string' },
    offline: { type: 'boolean', default: false },
    'no-subdivide': { type: 'boolean', default: false },
    out: { type: 'string', default: path.join(root, 'out') },
    cache: { type: 'string', default: path.join(root, 'cache') },
    width: { type: 'string', default: '1400' },
    png: { type: 'boolean', default: false },
  },
});

async function main() {
  // 1. Preferences
  let text, commit = null, sourceLabel;
  if (args['geo-maps']) {
    text = await readFile(args['geo-maps'], 'utf8');
    sourceLabel = `geo-maps from ${args['geo-maps']}`;
  } else if (args.offline) {
    text = await readFile(path.join(args.cache, 'geo-maps'), 'utf8');
    sourceLabel = 'geo-maps (cached copy)';
  } else {
    [text, commit] = await Promise.all([fetchGeoMaps(GEOMAPS_URL), fetchGeoMapsCommit(GEOMAPS_URL)]);
    await mkdir(args.cache, { recursive: true });
    await writeFile(path.join(args.cache, 'geo-maps'), text);
    sourceLabel = commit
      ? `operations/dns geo-maps at ${commit.sha.slice(0, 7)} (${new Date(commit.date).toISOString().slice(0, 10)})`
      : 'operations/dns geo-maps, master';
  }
  const geoMap = getGeoMap(parseConfig(text));

  // 2. Geography
  const regions = await loadRegions({
    cacheDir: args.cache,
    subdivide: args['no-subdivide'] ? [] : ['US', 'CA'],
    offline: args.offline,
  });

  // 3. Join
  const { assignments, warnings } = assignRegions(regions, geoMap, DATACENTERS);
  for (const w of warnings) console.warn(`warning: ${w}`);

  // 4. Outputs
  const footnote = `Source: ${sourceLabel}. Map data: Natural Earth.`;
  const svg = renderSVG(assignments, DATACENTERS, { width: +args.width, footnote });
  const rows = toRows(assignments);

  await mkdir(args.out, { recursive: true });
  await Promise.all([
    writeFile(path.join(args.out, 'wmf-geomap.svg'), svg),
    writeFile(path.join(args.out, 'index.html'), renderHTML('wmf-geomap.svg')),
    writeFile(path.join(args.out, 'assignments.csv'), toCSV(rows)),
    writeFile(path.join(args.out, 'assignments.json'),
      JSON.stringify({ generated: new Date().toISOString(), source: sourceLabel, commit, regions: rows }, null, 2)),
  ]);

  if (args.png) {
    try {
      const { Resvg } = await import('@resvg/resvg-js');
      const png = new Resvg(svg, { fitTo: { mode: 'width', value: 2 * +args.width }, font: { loadSystemFonts: true } }).render().asPng();
      await writeFile(path.join(args.out, 'wmf-geomap.png'), png);
    } catch (e) {
      console.warn(`warning: PNG skipped (${e.code === 'ERR_MODULE_NOT_FOUND' ? 'run npm install @resvg/resvg-js' : e.message})`);
    }
  }

  const tally = rows.reduce((t, r) => ((t[r.first] = (t[r.first] ?? 0) + 1), t), {});
  console.log(`${rows.length} regions mapped from ${sourceLabel}`);
  console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k.padEnd(6)} ${v}`).join('\n'));
  console.log(`wrote ${path.relative(process.cwd(), args.out)}/wmf-geomap.svg, index.html, assignments.json, assignments.csv`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
