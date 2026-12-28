// Static F preset. All thresholds are anchored to the 800 × 450 source grid.
// Keep the original RGB alongside perceptual coordinates for palette averaging.
export const WIDTH = 800;
export const HEIGHT = 450;
export const COLORS = 48;
const SIZE = WIDTH * HEIGHT;
const clamp = value => Math.max(0, Math.min(1, value));
const linear = Array.from({ length: 256 }, (_, i) =>
  i < 11 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4);

// Oklab scaled for this palette, slightly favoring hue over lightness.
function point(red, green, blue) {
  const r = linear[red], g = linear[green], b = linear[blue];
  const l = Math.cbrt(.41222147 * r + .53633254 * g + .05144599 * b);
  const m = Math.cbrt(.2119035 * r + .68069955 * g + .10739696 * b);
  const s = Math.cbrt(.08830246 * r + .28171884 * g + .6299787 * b);
  return [
    (.210454 * l + .793618 * m - .004072 * s) * 100,
    (1.977998 * l - 2.428592 * m + .450594 * s) * 128,
    (.025904 * l + .782772 * m - .808676 * s) * 128,
    red, green, blue,
  ];
}

function distance(p, q) {
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
}

function nearest(p, inks) {
  let best = Infinity, index = 0;
  for (let i = 0; i < inks.length; i++) {
    const d = distance(p, inks[i]);
    if (d < best) { best = d; index = i; }
  }
  return index;
}

// Bucket neighboring pixels before fitting. The power gives small accents
// like the jade bottle and lanterns a chance against large expanses of sky.
function histogram(raw) {
  const bins = new Map(), ids = new Uint32Array(SIZE), sums = [];
  for (let i = 0; i < SIZE; i++) {
    const j = i * 4, r = raw[j], g = raw[j + 1], b = raw[j + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (!bins.has(key)) {
      bins.set(key, sums.length);
      sums.push([0, 0, 0, 0]);
    }
    ids[i] = bins.get(key);
    const sum = sums[ids[i]];
    sum[0] += r; sum[1] += g; sum[2] += b; sum[3]++;
  }
  const samples = sums.map(([r, g, b, n]) =>
    [...point(Math.round(r / n), Math.round(g / n), Math.round(b / n)), n ** .86]);
  return { samples, ids };
}

function palette(samples) {
  const seeds = [
    [31, 38, 28], [104, 120, 45], [250, 190, 102], [17, 45, 101],
    [230, 139, 160], [124, 43, 38], [252, 231, 210], [16, 15, 31],
  ];
  let inks = seeds.map(rgb => samples[nearest(point(...rgb), samples)]);
  const distances = samples.map(p => distance(p, inks[nearest(p, inks)]));
  while (inks.length < COLORS) {
    let best = -1, index = 0;
    samples.forEach((p, i) => {
      distances[i] = Math.min(distances[i], distance(p, inks.at(-1)));
      const score = distances[i] * p[6] ** .46;
      if (score > best) { best = score; index = i; }
    });
    inks.push(samples[index]);
  }
  for (let pass = 0; pass < 18; pass++) {
    const sums = inks.map(() => [0, 0, 0, 0]);
    for (const p of samples) {
      const sum = sums[nearest(p, inks)];
      for (let k = 0; k < 3; k++) sum[k] += p[3 + k] * p[6];
      sum[3] += p[6];
    }
    inks = sums.map(([r, g, b, n], i) =>
      n ? point(Math.round(r / n), Math.round(g / n), Math.round(b / n)) : inks[i]);
  }
  return inks;
}

// Edge-preserving filter. Smooth the quiet paving more than the foreground props.
function smooth(raw, courtyard) {
  const clean = new Uint8ClampedArray(raw);
  for (let y = 2; y < HEIGHT - 2; y++) {
    for (let x = 2; x < WIDTH - 2; x++) {
      const i = (x + y * WIDTH) * 4;
      const radius = courtyard && y > 270 && y < 390 && x > 395 ? 42 : 31;
      let r = 0, g = 0, b = 0, sum = 0;
      for (let v = -2; v <= 2; v++) {
        for (let u = -2; u <= 2; u++) {
          const j = i + 4 * (u + v * WIDTH);
          const diff = (raw[j] - raw[i]) ** 2 + (raw[j + 1] - raw[i + 1]) ** 2 + (raw[j + 2] - raw[i + 2]) ** 2;
          const w = Math.max(0, 1 - diff / (radius * radius * 3)) ** 2 * (1 - .098 * (u * u + v * v));
          r += w * raw[j]; g += w * raw[j + 1]; b += w * raw[j + 2]; sum += w;
        }
      }
      clean[i] = r / sum; clean[i + 1] = g / sum; clean[i + 2] = b / sum;
    }
  }
  return clean;
}

const bayer = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
];
const dots = [
  24,10,12,26,35,47,49,37,  8, 0, 2,14,45,59,61,51,
  22, 6, 4,16,43,57,63,53, 30,20,18,28,33,41,55,39,
  34,46,48,36,25,11,13,27, 44,58,60,50, 9, 1, 3,15,
  42,56,62,52,23, 7, 5,17, 32,40,54,38,31,21,19,29,
];

// Project onto a two-ink segment, penalizing visible hue shifts.
function pair(p, inks) {
  const a = inks[nearest(p, inks)];
  let best = distance(p, a), mix = 0, other = a;
  for (const b of inks) {
    const l = b[0] - a[0], u = b[1] - a[1], v = b[2] - a[2];
    const chroma = u * u + v * v, length = l * l + chroma;
    if (length < .01 || length > 800 || chroma > 185 || (Math.abs(l) < 2.5 && chroma > 55)) continue;
    const t = Math.min(.5, ((p[0] - a[0]) * l + (p[1] - a[1]) * u + (p[2] - a[2]) * v) / length);
    if (t <= 0) continue;
    const error = (p[0] - a[0] - l * t) ** 2 + (p[1] - a[1] - u * t) ** 2 + (p[2] - a[2] - v * t) ** 2;
    const score = error + t * (1 - t) * (.044 * length + .09 * chroma);
    if (score < best) { best = score; mix = t; other = b; }
  }
  return [a, other, mix];
}

export function printPlate(raw, { plate, horizon = 288 }) {
  const { samples, ids } = histogram(raw);
  const inks = palette(samples);
  const clean = smooth(raw, plate === "blossoms");
  const output = Buffer.alloc(SIZE * 4, 255);
  for (let i = 0; i < SIZE; i++) {
    const x = i % WIDTH, y = Math.floor(i / WIDTH), j = i * 4;
    const p = samples[ids[i]];
    const [a, b, mix] = pair(point(clean[j], clean[j + 1], clean[j + 2]), inks);
    const sky = clamp((p[5] - p[3] + 2) / 40) * clamp((horizon - y) / 35);
    const near = clamp((y - 266) / 38);
    const edge = Math.max(Math.abs(p[0] - samples[ids[x ? i - 1 : i]][0]),
      Math.abs(p[0] - samples[ids[y ? i - WIDTH : i]][0]));
    let weight = (.51 + .61 * sky - .29 * near) * (1 - .65 * clamp(edge / 18));
    if (sky < .55 && near > .7 && Math.abs(a[0] - b[0]) > 7) weight *= .25;
    const threshold = sky > .55
      ? (dots[x % 8 + (y % 8) * 8] + .5) / 64
      : (bayer[x % 4 + (y % 4) * 4] + .5) / 16;
    const ink = (b[0] < a[0] ? 1 - threshold : threshold) < Math.min(mix * weight, .5) ? b : a;
    output[j] = ink[3]; output[j + 1] = ink[4]; output[j + 2] = ink[5];
  }
  return output;
}
