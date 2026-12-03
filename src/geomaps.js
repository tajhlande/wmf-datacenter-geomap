// Parse the gdnsd plugin_geoip config in operations/dns `geo-maps` and
// resolve which data centers a given (continent, country, subdivision)
// prefers, following gdnsd's fallback-to-`default` rules.

export const GEOMAPS_URL =
  'https://gerrit.wikimedia.org/r/plugins/gitiles/operations/dns/+/refs/heads/master/geo-maps';

// Gitiles serves raw files base64-encoded with ?format=TEXT.
export async function fetchGeoMaps(url = GEOMAPS_URL) {
  const res = await fetch(`${url}?format=TEXT`);
  if (!res.ok) throw new Error(`geo-maps fetch failed: HTTP ${res.status} from ${url}`);
  return Buffer.from(await res.text(), 'base64').toString('utf8');
}

// Latest commit touching geo-maps, for provenance in the map footer.
export async function fetchGeoMapsCommit(url = GEOMAPS_URL) {
  const logUrl = url.replace('/+/refs/heads/master/', '/+log/refs/heads/master/');
  try {
    const res = await fetch(`${logUrl}?format=JSON&n=1`);
    if (!res.ok) return null;
    const body = (await res.text()).replace(/^\)\]\}'\s*/, ''); // strip XSSI prefix
    const c = JSON.parse(body).log?.[0];
    return c ? { sha: c.commit, date: c.committer?.time, subject: c.message?.split('\n')[0] } : null;
  } catch {
    return null;
  }
}

// ---- generic gdnsd/vscf config parser --------------------------------------

function tokenize(text) {
  const tokens = [];
  const re = /\s+|#[^\n]*|=>|[{}\[\],=]|"(?:[^"\\]|\\.)*"|[^\s{}\[\],=#"]+/gy;
  let m;
  while (re.lastIndex < text.length && (m = re.exec(text))) {
    const t = m[0];
    if (/^\s/.test(t) || t[0] === '#') continue;
    tokens.push(t[0] === '"' ? { str: JSON.parse(t) } : t);
  }
  if (re.lastIndex < text.length) throw new Error(`geo-maps: cannot tokenize at offset ${re.lastIndex}`);
  return tokens;
}

export function parseConfig(text) {
  const toks = tokenize(text);
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];
  const scalar = (t) => (typeof t === 'object' ? t.str : t);

  function parseValue() {
    const t = peek();
    if (t === '{') { next(); return parseHash('}'); }
    if (t === '[') { next(); return parseArray(); }
    return scalar(next());
  }
  function parseArray() {
    const arr = [];
    while (peek() !== ']') {
      if (peek() === undefined) throw new Error('geo-maps: unterminated array');
      if (peek() === ',') { next(); continue; }
      arr.push(scalar(next()));
    }
    next();
    return arr;
  }
  function parseHash(close) {
    const obj = {};
    while (peek() !== close) {
      if (peek() === undefined) {
        if (close === undefined) break;
        throw new Error('geo-maps: unterminated hash');
      }
      if (peek() === ',') { next(); continue; }
      const key = scalar(next());
      const op = next();
      if (op !== '=>' && op !== '=') throw new Error(`geo-maps: expected => after "${key}", got "${op}"`);
      obj[key] = parseValue();
    }
    if (close) next();
    return obj;
  }
  return parseHash(undefined);
}

// ---- resolution -------------------------------------------------------------

// Pick the geoip map. geo-maps defines `generic-map`; pass another name if needed.
export function getGeoMap(config, mapName = 'generic-map') {
  const m = config[mapName]?.map;
  if (!m) throw new Error(`geo-maps: no "${mapName}.map" block found (have: ${Object.keys(config).join(', ')})`);
  return m;
}

// Mirror gdnsd lookup: descend continent → country → subdivision; when a key
// is missing, the nearest enclosing `default` applies.
// Returns { list, source } where source is 'explicit' or 'default:<path>'.
export function resolve(map, path) {
  let node = map;
  let best = { list: map.default, source: 'default:global' };
  const seen = [];
  for (const key of path) {
    if (!key) break;
    if (Array.isArray(node)) break;
    if (node.default && node !== map) best = { list: node.default, source: `default:${seen.join('/')}` };
    const child = node[key];
    if (child === undefined) return best;
    seen.push(key);
    if (Array.isArray(child)) return { list: child, source: 'explicit' };
    node = child;
  }
  if (!Array.isArray(node) && node.default && node !== map) {
    return { list: node.default, source: `default:${seen.join('/')}` };
  }
  return best;
}

// Every leaf key in the map, as "CONT/CC" or "CONT/CC/SUB", with its list.
export function listLeaves(map, prefix = []) {
  const out = [];
  for (const [k, v] of Object.entries(map)) {
    if (k === 'default') continue;
    if (Array.isArray(v)) out.push({ path: [...prefix, k], list: v });
    else out.push(...listLeaves(v, [...prefix, k]));
  }
  return out;
}
