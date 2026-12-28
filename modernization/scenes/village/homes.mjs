// The longhouse shares its joinery. Instruments, work surfaces and belongings
// are drawn at their actual depth, after the opening and before the lamp light.
export const homes = [
  "raiko", "yatsuhashi", "benben", "keine", "kosuzu", "akyu", "room230",
  "bankei", "renko", "merry", "yuki", "mai", "miyo", "rin", "kotobi",
];

export function drawHome(id, kit) {
  const { g, round, pick, put, text, stamp, fill, line, stroke, tone, blend,
    grain, ledge, post, box, oval, motes, hanging, stars, sprig, screen,
    opening, room, shadow, chest, cushions, table, books, scroll, vase, tea } = kit;

  // A wash of cool or amber light on existing woodwork, with dark corners.
  // Keep it in the character ink so the spaces stay completely black.
  function interior(x, width, night = false, y = 13, height = 26) {
    room();
    for (let i = 0; i < g.c.length; i++) {
      if (g.c[i] === " ") continue;
      const u = i % 200, v = Math.floor(i / 200);
      const light = Math.exp(-(((u - x - width / 2) / 75) ** 2 + ((v - 31) / 42) ** 2));
      const c = g.f[i];
      const cast = tone(night ? "steel" : "oak", Math.max(...c) / 175);
      g.f[i] = tone(blend(c, cast, night ? .28 + .43 * light : .27 * light), .64 + light * .52);
    }
    opening(x, y, width, height, night);
    // Follow the room's vanishing point with tatami edging and cross seams.
    for (let row = 48; row < 72; row++) {
      for (const axis of [-4, -1.36, 1.36, 4]) {
        const u = round(100 + axis * (row - 35));
        put(u, row, axis < 0 ? "/" : "\\", "bark");
        put(u + 1, row, axis < 0 ? "/" : "\\", "shade");
      }
    }
    for (const row of [54, 65]) line(0, row, 199, row, tone("wood", .5), "_");
  }

  function lamp(x, y, color = "oak") {
    // Pick up the lamp on nearby timber, leaving the sky and stars alone.
    for (let j = -27; j < 12; j++) for (let i = -34; i <= 34; i++) {
      if (x + i < 0 || x + i >= 200 || y + j >= 72) continue;
      const k = (y + j) * 200 + x + i;
      if (g.c[k] === " " || g.t[k]) continue;
      const strength = Math.max(0, 1 - Math.hypot(i / 34, (j + 7) / 19));
      if (strength > 0) g.f[k] = tone(blend(g.f[k], color, strength * .5), 1 + strength * .46);
    }
    shadow(x - 9, y, 19, 3);
    ledge(x - 6, y - 1, 13, 2, 2, -1, "bark");
    post(x - 1, y - 6, 3, 5, "oak");
    for (let j = 0; j < 13; j++) {
      const w = 4 + round(j / 5);
      for (let i = -w; i <= w; i++) {
        const edge = Math.abs(i) === w || j === 0 || j === 12;
        const hot = Math.hypot(i / w, (j - 7) / 8);
        const c = blend("light", color, Math.min(1, hot));
        put(x + i, y - 18 + j, edge ? Math.abs(i) === w ? "|" : "="
          : j % 4 ? hot < .56 ? "@" : "#" : "-", edge ? "wood" : tone(c, .95 - hot * .34), edge ? 0 : 1);
      }
    }
  }

  function shelves(x, y, n, rows) {
    const w = n * 3 + 4;
    shadow(x, y + rows * 10, w, 4);
    ledge(x, y, w, 10 * rows + 2, x < 100 ? 4 : -4, 2, "bark");
    fill(x + 2, y + 1, w - 4, rows * 10 - 1);
    for (let j = 0; j <= rows; j++) {
      if (j) books(x + 2, y + j * 10, n);
      ledge(x - 1, y + j * 10, w + 2, 2, 0, 0, "wood");
    }
  }

  function volumes(x, y, count, color = "jade") {
    for (let i = 0; i < count; i++) {
      const a = x + round(3 * grain(i, y)), b = y - 2 * i;
      const c = i % 2 ? "wood" : color;
      ledge(a, b - 1, 22, 2, 4, -2, c);
      text(a + 1, b - 1, "(------------------)", "light");
      text(a + 3, b - 1, "| |", c);
    }
  }

  function pages(x, y, color = "light") {
    for (let j = 0; j < 8; j++) for (const d of [-1, 1]) {
      const w = 16 + round(j * .55);
      for (let i = 0; i < w; i++) {
        const fold = i < 3, edge = j === 0 || j === 7 || i === w - 1;
        const ink = i > 2 && i < w - 2 && i % 3 === 1 && j > 0 && j < 6;
        put(x + d * i, y + j + (fold ? 1 : 0), edge ? "_" : ink ? ":" : ".",
          tone(color, fold ? .54 : ink ? .94 : edge ? .89 : .59));
      }
    }
    text(x, y + 7, "\\\\", "wood");
  }

  // Taiko seen from the left. The outer ring of studs follows the ellipse,
  // while a rolled lacquer highlight wraps around the shell to the right.
  function taiko(x, y, r) {
    const a = round(1.42 * r), depth = round(1.3 * r);
    shadow(x - a, y + r + 6, a * 2 + depth, 4);
    for (const offset of [depth, 0]) for (const d of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        line(x + offset + i - d * a * .63, y + r * .68, x + offset + i + d * a * .86, y + r + 6,
          i === 0 ? "oak" : "bark");
      }
    }
    for (let j = -r; j <= r; j++) {
      const w = round(a * Math.sqrt(1 - (j / (r + .24)) ** 2));
      for (let i = 0; i <= depth; i++) {
        const rim = i === 1 || i === depth;
        const k = .34 + .85 * Math.exp(-(((j / r + .43) * 2) ** 2));
        put(x + w + i, y + j, rim ? "|" : j % 4 ? ":" : "-",
          tone(rim ? "oak" : "wood", k));
      }
      for (let i = -w; i <= w; i++) {
        const t = Math.hypot(i / a, j / r);
        const ink = tone("light", 1 - (j / r + i / a) * .12 - t ** 4 * .28);
        put(x + i, y + j, t > .94 ? "o" : ":", t > .94 ? "wood" : ink);
      }
    }
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 14) {
      put(x + a * .89 * Math.cos(angle), y + r * .89 * Math.sin(angle), "o", "shade");
    }
    // Three commas, each drawn from its head to the narrowing tail.
    for (let k = 0; k < 3; k++) for (let n = 0; n < 20; n++) {
      const t = n / 20, angle = k * 2.094 + t * 1.44;
      const u = x + a * (.35 + t * .32) * Math.cos(angle);
      const v = y + r * (.35 + t * .32) * Math.sin(angle);
      const radius=round(r*.18*(1-t));
      for(let m=-radius;m<=radius;m++) {
        const n=round(1.5*Math.sqrt(radius**2-m*m));
        text(u-n,v+m," ".repeat(2*n+1),"shade");
      }
    }
  }

  function koto(x, y) {
    // A foreshortened silk soundboard laid low on a pair of trestles.
    shadow(x - 5, y + 10, 72, 3);
    for (const a of [x + 2, x + 53]) ledge(a, y + 6, 7, 5, 3, -2, "bark");
    for (let j = 0; j < 8; j++) {
      const a = x - j;
      text(a, y + j, "|||o" + "-".repeat(61) + "o|||", tone("oak", j % 2 ? .8 : 1));
      text(a + 10 + j * 6, y + j, "/^\\", "light");
      text(a + 69, y + j, "||", "bark");
    }
    ledge(x - 7, y + 8, 69, 2, 5, -1, "wood");
  }

  function biwa(x, y) {
    // Pear-shaped body and bent pegbox, standing in a carved cradle.
    shadow(x - 14, y, 28, 3);
    ledge(x - 13, y - 2, 27, 3, 3, -1, "wood");
    const widths = [3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 13, 12, 11, 9, 6, 3];
    for (const [j, a] of widths.entries()) {
      for (let i = -a; i <= a + 2; i++) {
        const k = .28 + .86 * Math.exp(-(((i / a + .32) * 1.45) ** 2));
        put(x + i, y - 17 + j, i > a ? "|" : Math.abs(i) === a ? "o" : ":",
          i > a ? "bark" : Math.abs(i) === a ? "oak" : tone("oak", k));
      }
    }
    post(x - 3, y - 27, 7, 11, "bark");
    stamp(x - 4, y - 29, ["   ______", " /______/"], "oak");
    for (let j = 0; j < 4; j++) {
      text(x - 6, y - 26 + j, "(O)=======(O)", "wood");
      text(x - 4, y - 20 + j * 2, "=========", "shade");
    }
    text(x - 6, y - 6, "<*>=-----=<*>", "shade");
    for (const d of [-1,1]) {
      text(x + d * 7 - 2, y - 10, ".--.", "shade");
      post(x + d * 10, y - 4, 2, 2, "bark");
      line(x + d, y - 26, x + d, y - 7, "light");
    }
  }

  function fan(x, y, color) {
    shadow(x - 19, y, 38, 2);
    // Each pleat has a light and a shaded facet, following the ribs.
    for (let j = 0; j <= 13; j++) for (let i = -21; i <= 21; i++) {
      const r = Math.hypot(i / 1.65, j), theta = Math.atan2(i / 1.65, j);
      if (r > 13 || Math.abs(theta) > 1.18) continue;
      const angle = (theta + 1.18) * 9 / 2.36;
      const fold = angle % 1;
      const edge = fold < .06 || fold > .94;
      if (r < 5 && !edge) continue;
      const c = r > 12 || r < 6 ? "wood" : blend("ice", color, (r - 5) / 7);
      put(x + i, y - j, edge ? Math.abs(theta) < .4 ? "|" : theta < 0 ? "\\" : "/"
        : r > 12 ? "#" : fold > .5 ? "+" : ":", tone(c, edge ? .64 : .68 + .48 * fold));
    }
    sprig(x - 12, y - 5, 14, -4, "pine", .36);
    text(x - 4, y, "====o====", "light");
  }

  function globe(x, y) {
    ledge(x - 7, y, 15, 2, 2, -1, "oak");
    post(x - 1, y - 3, 3, 3, "wood");
    oval(x, y - 10, 14, 8, "oak", "o", true);
    for (let j = -6; j <= 6; j++) for (let i = -10; i <= 10; i++) {
      const r = Math.hypot(i / 10, j / 6);
      if (r > 1) continue;
      const lat = (j + i * .18 - 2 * Math.sqrt(1 - r * r)) / 3;
      const lon = Math.asin(i / 10) * 2 - j * .12;
      const grid = Math.abs(lat - round(lat)) < .12 || Math.abs(lon - round(lon)) < .09;
      put(x + i, y - 10 + j, grid ? "+" : ":", tone(grid ? "steel" : "jade", 1.1 - i * .02 - r ** 3 * .55));
    }
    line(x - 9, y - 18, x + 9, y - 2, "steel", "*");
  }

  function rabbit(x, y, scale) {
    for (const d of [-1, 1]) for (let i = 0; i < 9 * scale; i++) {
      const w = round(Math.sin(i / (9 * scale) * Math.PI) * 1.7 * scale);
      text(x + d * (2 + i * .59) - w, y - 7 * scale - i, "#".repeat(w * 2 + 1), d < 0 ? "jade" : "leaf");
    }
    for (let i = 0; i <= 8 * scale; i++) {
      const w = round(12 * scale * Math.sqrt(1 - (i / (8 * scale)) ** 2));
      for (let j = -w; j <= w; j++) {
        put(x + j, y - i, pick("@%#"), tone("ice", .83 + (i - j * .33) * .035 / scale));
      }
    }
    for (const d of [-1, 1]) text(x - 1 + d * 5 * scale, y - 4 * scale, "@@", "wood");
    text(x - 2, y - 3 * scale, "'-v-'", "slate");
  }

  switch (id) {
    case "raiko":
      interior(44, 64, true);
      screen(120, 12, 41, 31, "slate", true);
      hanging(27, 13, "oak");
      cushions(45, 47, 34, 2, "slate");
      chest(8, 40, 31);
      taiko(132, 34, 9); taiko(164, 45, 6);
      for (const j of [0, 2]) {
        line(113, 55 + j, 139, 52 + j, "oak", "=");
        text(138, 52 + j, "(=)", "wood");
      }
      break;
    case "yatsuhashi":
      interior(88, 70);
      scroll(47, 11, "slate");
      hanging(181, 12, "steel");
      chest(11, 32, 35); vase(27, 26, "steel");
      cushions(76, 41, 42, 1, "slate");
      for (let j = 0; j < 3; j++) {
        const x = 131 + j * 2, y = 39 - 5 * j;
        ledge(x, y, 29, 5, -5, -2, j % 2 ? "steel" : "bark");
        text(x + 2, y + 2, "o--*--o--*--<>--*--o--*-o", "oak");
        text(x + 13, y + 2, "{@}", "pearl");
      }
      koto(62, 47);
      break;
    case "benben":
      interior(40, 68, true);
      screen(119, 12, 42, 31, "pine", true);
      hanging(18, 12, "jade");
      cushions(15, 42, 37, 3, "jade");
      table(51, 46, 44); pages(72, 44);
      cushions(53, 65, 36, 1, "slate");
      biwa(151, 49);
      break;
    case "keine":
      interior(115, 43);
      box(39, 12, 68, 28, "wood", ":");
      ledge(38, 39, 70, 2, 3, -1, "oak");
      // Chalk outline of mountain, forest and river on a teaching map.
      stroke([[46,28],[59,17],[63,21],[69,16],[84,29],[94,23],[101,28]], "mint");
      stroke([[55,21],[59,23],[63,21],[67,22],[73,20]], "ice");
      stroke([[76,24],[68,28],[81,31],[66,36]], "steel", "~");
      for (const k of [48, 53, 59, 88, 96]) stamp(k, 30, [" /\\", "/__\\", " ||"], "leaf");
      shelves(6, 14, 9, 4);
      chest(151, 35, 38); books(153, 35, 5);
      table(47, 43, 70); volumes(48, 45, 4); pages(92, 41);
      lamp(178, 34); cushions(76, 61, 32, 1, "steel");
      break;
    case "kosuzu":
      interior(70, 52, true);
      shelves(22, 10, 13, 4); shelves(128, 10, 14, 4);
      // Small bronze suzu under the lintel.
      line(111, 8, 111, 17, "wood", "|");
      stamp(105, 17, ["     (o)", "   .-----.", "  /#%#+:  \\", " (========)", "  \\o---o /", "   '----'"], "oak");
      table(75, 44, 66); volumes(74, 47, 4, "bark"); pages(119, 42);
      volumes(20, 62, 8); volumes(32, 66, 3, "steel");
      lamp(166, 56, "wood"); cushions(105, 62, 30, 1, "bark");
      break;
    case "akyu":
      interior(41, 66);
      scroll(127, 11, "slate");
      chest(10, 35, 39, "bark"); vase(27, 28, "slate");
      chest(149, 34, 39, "bark"); volumes(155, 32, 6, "slate");
      table(57, 45, 78, "bark", 10);
      lamp(62, 48, "steel"); pages(96, 45);
      for (const dx of [-11, -4, 5, 8]) {
        line(126 + dx, 26, 126, 48, "oak");
        stamp(125 + dx, 23, [" ^", "/|\\", "\\#/"], "light");
      }
      stamp(119, 40, [" .==========.", " ||: :  : :||", " ||:  *   :||", " ||: * *  :||",
        " ||:  *   :||", " ||: :  : :||", " '=========='"], "jade");
      oval(126, 51, 9, 2, "steel", "=", true); text(121, 50, "~--..", "ice");
      cushions(74, 65, 41, 1, "slate"); volumes(141, 64, 5, "steel");
      break;
    case "room230":
      interior(66, 71, false, 12, 31);
      for (const x of [37, 141]) screen(x, 12, 22, 33, "wood", true);
      cushions(12, 49, 36, 2, "bark");
      motes(55, "oak", "...'+", .1);
      break;
    case "bankei":
      interior(41, 50, true);
      hanging(22, 15, "bark");
      chest(98, 40, 58, "bark");
      oval(128, 29, 15, 10, "bark", "#", true);
      oval(128, 29, 14, 9, "oak", "+");
      for (let j = -8; j <= 8; j++) {
        const w = round(13 * Math.sqrt(1 - (j / 8) ** 2));
        for (let i = -w; i <= w; i++) {
          const glint = (j + .66 * i + 30) % 14;
          put(128 + i, 29 + j, glint < 2 ? "/" : ":", glint < 2 ? "steel" : blend("slate", "night", (j + 8) / 16));
        }
      }
      for (const x of [120, 130]) text(x, 29, "<(@)>", "wood", 1);
      text(118, 39, "=====<o>======<o>=====", "wood");
      cushions(33, 47, 47, 3, "bark"); lamp(170, 60, "wood");
      break;
    case "renko": {
      interior(110, 51, true, 12, 31);
      box(38, 11, 65, 31, "steel");
      stars(40, 13, 61, 27, 117);
      oval(70, 26, 27, 14, "slate", ".");
      const dipper = [[46,21],[55,18],[62,21],[68,26],[77,35],[91,31],[86,23],[68,26]];
      stroke(dipper, "steel", ".");
      for (const [x, y] of dipper) text(x - 1, y, "-*-", "light", 2);
      chest(10, 35, 31); books(14, 35, 8);
      table(55, 47, 45); pages(78, 45); cushions(57, 65, 34, 1, "steel");
      // Brass telescope and tripod, set up to look beyond the open shoji.
      shadow(130, 54, 39, 3);
      for (const dx of [-15, 0, 15]) for (let i = 0; i < 2; i++) {
        line(144 + i, 37, 144 + i + dx, dx ? 54 : 57, i === 0 ? "oak" : "bark");
      }
      oval(145, 37, 4, 2, "oak", "#", true);
      for (let i = 0; i < 36; i++) {
        const w = i < 10 ? 1 : i < 20 ? 2 : 3;
        const ring = [9, 19, 31, 34].includes(i);
        for (let j = -w; j <= w; j++) {
          put(128 + i, 40 - i * .35 + j, ring ? "|" : "=", tone(ring ? "steel" : "oak", .84 - .42 * j / w));
        }
      }
      oval(163, 28, 2, 3, "steel", "#", true); text(162, 27, "/*", "ice", 2);
      break;
    }
    case "merry":
      interior(82, 48, true);
      shelves(18, 11, 18, 4); shelves(137, 15, 11, 3);
      table(52, 46, 84, "bark", 9);
      globe(67, 48); pages(111, 45);
      lamp(157, 55, "slate"); volumes(18, 60, 5, "slate");
      cushions(88, 66, 38, 1, "violet");
      break;
    case "yuki":
      interior(62, 92, true, 12, 27);
      ledge(55, 40, 108, 4, -5, -2, "steel");
      rabbit(128, 39, .6); rabbit(145, 39, .44);
      chest(11, 35, 37, "slate"); vase(31, 28, "ice");
      table(102, 45, 45, "slate"); tea(110, 44);
      lamp(169, 55, "ice"); cushions(64, 54, 32, 2, "steel");
      break;
    case "mai":
      interior(111, 50);
      hanging(175, 10, "steel");
      screen(43, 13, 52, 29, "slate", true);
      chest(47, 38, 53); fan(75, 36, "jade");
      table(116, 49, 47); vase(140, 46, "steel");
      cushions(33, 60, 50, 2, "slate");
      break;
    case "miyo":
      interior(46, 62, true);
      for (let x = 115; x < 162; x += 12) {
        for (let j = 0; j < 22; j++) {
          for (let i = 0; i < 11; i++) {
            put(x + i, 10 + j, j === 20 ? "=" : "|", tone("jade", .34 + .59 * Math.sin(i * .3)));
          }
        }
      }
      for (const y of [19, 22]) text(116, y, "_..-~~-.._..-~~-.._..-~~-.._..-~~-.._..-~~-.._", "mint");
      chest(112, 35, 47); hanging(174, 12, "oak");
      cushions(24, 46, 45, 3, "jade");
      table(78, 48, 59); lamp(126, 51);
      const flask = [
        "       .----.", "       |====|", "       |:   |", "       |:   |", "      /:     \\",
        "    .' :      '.", "   /  .     o   \\", "  /   :  o    o  \\", " |    :    o      |",
        " |    .   /\\      |", " |     __/  \\__   |", " |    /        \\  |",
        " |   ~~~~~~~~~~~~ |", "  \\   :          /", "   '------------'",
      ];
      flask.forEach((row, j) => {
        const start = row.search(/\S/);
        for (let i = start; i < row.length; i++) {
          const light = .23 + .76 * Math.exp(-(((i - 6) / 5) ** 2));
          put(85 + i, 35 + j, row[i] === " " ? ":" : row[i], row[i] === " " ? tone("steel", light) : "ice");
        }
      });
      stamp(105, 48, ["\\-------/", " '.___.'", "  _|_|_"], "mint");
      cushions(89, 65, 37, 1, "jade");
      break;
    case "rin":
      interior(86, 74, false, 12, 30);
      scroll(48, 12, "jade");
      cushions(139, 46, 43, 3, "leaf");
      table(39, 44, 58); tea(66, 43);
      vase(52, 40, "leaf"); lamp(21, 55);
      cushions(53, 61, 34, 1, "jade");
      break;
    case "kotobi":
      interior(42, 50);
      for (const x of [104, 134]) {
        ledge(x, 12, 30, 36, -3, 2, "slate");
        for (let j = 0; j < 5; j++) {
          const y = 13 + j * 7;
          box(x + 1, y, 28, 7, "steel", ":");
          text(x + 9, y + 1, "[ --=-- ]", "light");
          text(x + 10, y + 4, "o=====o", "ice");
          text(x + 23, y + 4, "(.)", "oak");
        }
      }
      hanging(23, 16, "steel");
      table(30, 44, 68); volumes(30, 48, 4, "steel"); pages(76, 42);
      cushions(140, 56, 38, 3, "steel"); cushions(76, 65, 32, 1, "steel");
      break;
    default: throw Error("Unknown village home " + id);
  }
}
