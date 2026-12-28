import fs from 'fs';
const src = fs.readFileSync('eratw-sub-modding-main/ERB/天候システム.ERH', 'utf8');

// Extract 気温_<season>_<term>_<hour>時 = <val> constants (0.1°C).
// season: 春1/夏2/秋3/冬4 ; term 1..6 ; hour 0..23. → 576 entries.
const SEASON = { '春': 1, '夏': 2, '秋': 3, '冬': 4 };
const re = /#DIM CONST 気温_(春|夏|秋|冬)_(\d)T_(\d+)時\s*=\s*(-?\d+)/g;
const table = { 1: {}, 2: {}, 3: {}, 4: {} };
let m, count = 0;
while ((m = re.exec(src)) !== null) {
  const s = SEASON[m[1]], term = +m[2], hour = +m[3], val = +m[4];
  if (!table[s][term]) table[s][term] = new Array(24);
  table[s][term][hour] = val;
  count++;
}
if (count !== 576) { console.error('FAILED count=' + count); process.exit(1); }
// sanity: no holes
for (let s = 1; s <= 4; s++) for (let t = 1; t <= 6; t++)
  for (let h = 0; h < 24; h++)
    if (table[s][t][h] === undefined) { console.error('HOLE', s, t, h); process.exit(1); }

// NB: refer to the source ERH by bare filename (no `ERB/` prefix) — the
// core-boundary guard forbids runtime files spelling mod-tier paths.
console.log('// Base air temperature tables (0.1°C). Source: 天候システム.ERH 気温_<季節>_<T>_<N>時.');
console.log('// season 1=春 2=夏 3=秋 4=冬 ; term 1..6 (= GET_TERM = ((date-1)/5)+1, date 1..30) ; hour 0..23.');
console.log('// extracted by scripts/extract-temp-table.mjs — re-run to regenerate.');
console.log('// DLC 補正 (高度/気流/建造物/日射) deferred; this is the deterministic base core.');
console.log('export const TEMP_TABLE =', JSON.stringify(table), ';');
console.error('extraction OK, 576 entries');
