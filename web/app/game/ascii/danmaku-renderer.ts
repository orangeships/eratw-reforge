import { pixelEllipse, pixelLine } from '../pixel/primitives.js';
import type { DanmakuBattleState, DanmakuPattern } from '../../../../modernization/runtime/state/index.js';

// Keep scenery under the portrait and well below projectile luminance.
type SpellTheme = { accent: string; sky: string; motif: "lake" | "gate" | "pagoda" | "orbit" | "prism"; rays: number };
const themes: Record<DanmakuPattern, SpellTheme> = {
  training: { accent: "#baa6ed", sky: "#373364", motif: "lake", rays: 8 },
  reimu: { accent: "#ff8994", sky: "#682a42", motif: "gate", rays: 8 },
  ruukoto: { accent: "#8af7cb", sky: "#18534d", motif: "prism", rays: 6 },
  kana: { accent: "#ffbada", sky: "#3c4382", motif: "lake", rays: 5 },
  mima: { accent: "#80f3b6", sky: "#45255f", motif: "orbit", rays: 5 },
  sunny: { accent: "#ffc765", sky: "#723721", motif: "lake", rays: 12 },
  luna: { accent: "#cfe5ff", sky: "#253c71", motif: "orbit", rays: 6 },
  star: { accent: "#a5acff", sky: "#312779", motif: "orbit", rays: 10 },
  chiyuri: { accent: "#91ddff", sky: "#18467a", motif: "prism", rays: 8 },
  yumemi: { accent: "#ff779e", sky: "#502368", motif: "prism", rays: 4 },
  suika: { accent: "#ff9865", sky: "#602b35", motif: "pagoda", rays: 9 },
  kokoro: { accent: "#ffaecf", sky: "#702856", motif: "pagoda", rays: 6 },
  shinmyoumaru: { accent: "#ffdf78", sky: "#682629", motif: "lake", rays: 7 },
  aunn: { accent: "#96ebeb", sky: "#194454", motif: "gate", rays: 6 },
  mizuchi: { accent: "#c694ff", sky: "#143e4c", motif: "pagoda", rays: 5 },
  sendai: { accent: "#ffd8a5", sky: "#592127", motif: "gate", rays: 12 },
  nina: { accent: "#67efff", sky: "#203d65", motif: "prism", rays: 9 },
};

export function spellTheme(pattern: string): SpellTheme {
  return Object.hasOwn(themes, pattern) ? themes[pattern as DanmakuPattern] : themes.training;
}
const bulletSprites = new Map<string, HTMLCanvasElement>();
function bulletSprite(bullet: DanmakuBattleState['bullets'][number]) {
  const direction = Math.round(Math.atan2(bullet.vy, bullet.vx) / (Math.PI / 8));
  const radius = Math.max(2, Math.round(bullet.radius));
  const key = `${bullet.shape}:${radius}:${bullet.color}:${direction}`;
  let sprite = bulletSprites.get(key);
  if (sprite) return sprite;
  const extent = radius * 2 + 4;
  sprite = document.createElement('canvas'); sprite.width = sprite.height = extent * 2;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const cos = Math.cos(direction * Math.PI / 8), sin = Math.sin(direction * Math.PI / 8);
  for (let y = -extent; y <= extent; y += 2) for (let x = -extent; x <= extent; x += 2) {
    const xx = x * cos + y * sin, yy = -x * sin + y * cos;
    const distance = bullet.shape === 'needle' ? Math.max(Math.abs(xx) / 1.8, Math.abs(yy) / .45)
      : bullet.shape === 'diamond' ? (Math.abs(x) + Math.abs(y)) / 1.35
      : bullet.shape === 'petal' ? Math.hypot(xx / 1.5, yy / .7) : Math.hypot(x, y);
    if (distance > radius) continue;
    ctx.fillStyle = bullet.color; ctx.fillRect(x + extent, y + extent, 2, 2);
    if (distance < radius * .55 && x + y < 1) { ctx.fillStyle = '#f9efd9'; ctx.fillRect(x + extent, y + extent, 2, 2); }
  }
  if (bulletSprites.size >= 256) bulletSprites.delete(bulletSprites.keys().next().value!);
  bulletSprites.set(key, sprite);
  return sprite;
}

export function drawBattle(canvas: HTMLCanvasElement, battle: DanmakuBattleState, focus: boolean, reduced = false) {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (battle.gravityStrength > 0) {
    pixelEllipse(ctx, battle.bossX, battle.bossY, 32, 32, '#111623', true, 2);
    for (let ring = 0; ring < 3; ring++) pixelEllipse(ctx, battle.bossX, battle.bossY, 36 + ring * 9, 25 + ring * 9, ring % 2 ? '#7b618d' : '#4a3f68', false, 2);
  }
  for (const shot of battle.shots) {
    ctx.fillStyle = '#39778f'; ctx.fillRect(Math.round(shot.x) - 3, Math.round(shot.y) - 14, 6, 24);
    ctx.fillStyle = '#b4eeec'; ctx.fillRect(Math.round(shot.x) - 1, Math.round(shot.y) - 14, 2, 20);
  }
  for (const emitter of battle.emitters) {
    pixelEllipse(ctx, emitter.x, emitter.y, emitter.radius + 3, emitter.radius + 3, '#1b2734', true, 2);
    pixelEllipse(ctx, emitter.x, emitter.y, emitter.radius, emitter.radius, emitter.color, true, 2);
    ctx.fillStyle = '#f7efd7'; ctx.fillRect(Math.round(emitter.x) - 2, Math.round(emitter.y) - 2, 3, 3);
  }
  for (const laser of battle.lasers) for (let n = 1; n < laser.points.length; n++) {
    const a = laser.points[n - 1]!, b = laser.points[n]!;
    pixelLine(ctx, a.x, a.y, b.x, b.y, laser.color, Math.max(2, Math.round(laser.width)));
  }
  for (const bullet of battle.bullets) {
    const sprite = bulletSprite(bullet);
    ctx.drawImage(sprite, Math.round(bullet.x - sprite.width / 2), Math.round(bullet.y - sprite.height / 2));
  }
  if (!reduced && battle.lastBurstFrame !== undefined && battle.frame - battle.lastBurstFrame < 20) {
    const radius = (1 + battle.frame - battle.lastBurstFrame) * 18;
    pixelEllipse(ctx, battle.playerX, battle.playerY, radius, radius, '#578884', false, 2);
  }
  if (focus) pixelEllipse(ctx, battle.playerX, battle.playerY, 12, 12, '#e8dcc0', false, 2);
  // The player's own ship is a precise point, without an invented avatar.
  const x = Math.round(battle.playerX), y = Math.round(battle.playerY);
  const color = battle.invulnerableFrames > 0 ? '#ffcf72' : '#c8f4ef';
  if (battle.spirit === 100) {
    pixelLine(ctx, x - 11, y, x - 8, y, '#f8bd69', 2);
    pixelLine(ctx, x + 8, y, x + 11, y, '#f8bd69', 2);
  }
  pixelLine(ctx, x - 6, y, x, y - 6, color);
  pixelLine(ctx, x, y - 6, x + 6, y, color);
  pixelLine(ctx, x + 6, y, x, y + 6, color);
  pixelLine(ctx, x, y + 6, x - 6, y, color);
  ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, y - 1, 3, 3);
}
// Kept below both the DOM portrait and the transparent projectile canvas.
const vistas = new Map<string, HTMLCanvasElement>();
function vista(pattern: string) {
  const cached = vistas.get(pattern);
  if (cached) return cached;
  const sky = document.createElement("canvas");
  sky.width = 240;
  sky.height = 320;
  const c = sky.getContext("2d");
  if (!c) return sky;
  const { accent: moon, sky: glow, motif, rays } = spellTheme(pattern);
  const horizon = 213;
  const grad = c.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, "#050610");
  grad.addColorStop(.55, glow);
  grad.addColorStop(.69, "#101222");
  grad.addColorStop(1, "#010409");
  c.fillStyle = grad;
  c.fillRect(0, 0, 240, 320);
  const mx = motif === "pagoda" || rays % 2 ? 67 : 173;
  for (let i = 0; i < 145; i++) {
    c.fillStyle = i % 5 ? "#39455e" : "#8687a1";
    c.fillRect((i * 67 + i * i * 7) % 240, (i * 73 + i * i) % 161, 1, 1);
  }
  for (let r = 44; r >= 28; r -= 4) {
    c.fillStyle = r === 28 ? moon + "88" : moon + "10";
    for (let y = -r; y <= r; y++) {
      const dx = Math.round(Math.sqrt(r * r - y * y));
      c.fillRect(mx - dx, 81 + y, 2 * dx, 1);
    }
  }
  if (motif === "orbit") {
    c.strokeStyle = moon + "5e";
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc(mx, 81, 44 + i * 13, 0, Math.PI * 2);
      c.stroke();
      const angle = rays + i * 2.3;
      c.strokeRect(Math.round(mx + Math.cos(angle) * (44 + i * 13)) - 2, Math.round(81 + Math.sin(angle) * (44 + i * 13)) - 2, 4, 4);
    }
  } else if (motif === "prism") {
    c.strokeStyle = moon + "46";
    for (let i = 0; i < 15; i++) {
      const x = (83 * i + rays * 17) % 240;
      const y = 30 + (37 * i + rays * 5) % 124;
      c.strokeRect(x, y, 9 + i % 5, 125);
      c.fillStyle = moon + "32";
      c.fillRect(x, y, 9 + i % 5, 3);
    }
  }
  for (let i = 0; i < 27; i++) {
    c.fillStyle = glow + "b0";
    c.fillRect((i * 79) % 213, 84 + i * 19 % 45, 12 + i * 13 % 70, 1 + i % 3);
  }
  for (let layer = 0; layer < 3; layer++) {
    c.fillStyle = ["#19182e", "#0c1221", "#060912"][layer]!;
    for (let x = 0; x < 240; x++) {
      const y = Math.round(156 + layer * 23 + 15 * Math.sin(x / 32 + layer * 3)
        + 8 * Math.sin(x / 13) + 2 * Math.cos(x / 1.8) - Math.abs(x - 120) * .15);
      c.fillRect(x, y, 1, horizon - y);
      if (layer && x % 5 === 0) for (let k = 0; k < 6; k++) {
        c.fillRect(x - (k >> 1), y + k * 2 - (x % 9) - 5, 1 + 2 * (k >> 1), 3);
      }
    }
  }
  if (motif === "gate") {
    for (const x of [28, 200]) {
      c.fillStyle = "#421d21"; c.fillRect(x, 123, 12, 91);
      c.fillStyle = "#873a2c"; c.fillRect(x, 123, 3, 88);
      c.fillStyle = "#100d14"; c.fillRect(x - 2, 198, 16, 16);
    }
    c.fillStyle = "#652e2a"; c.fillRect(11, 143, 218, 4);
    c.fillStyle = "#231620"; c.fillRect(0, 125, 240, 7);
    for (let x = 0; x < 240; x++) {
      const y = 119 - Math.round(10 * ((x - 120) / 120) ** 4);
      c.fillStyle = "#0c0a13"; c.fillRect(x, y, 1, 7);
      c.fillStyle = "#924331"; c.fillRect(x, y + 7, 1, 3);
      const rope = Math.round(164 - 13 * ((x - 120) / 88) ** 2);
      if (x > 33 && x < 207) {
        c.fillStyle = "#695132"; c.fillRect(x, rope, 1, 2);
        if (x % 24 === 0) {
          c.fillStyle = "#827c6e"; c.fillRect(x, rope + 2, 3, 4); c.fillRect(x - 2, rope + 6, 3, 4);
        }
      }
    }
  } else if (motif === "pagoda") {
    for (let k = 0; k < 5; k++) {
      c.fillStyle = "#100918";
      c.fillRect(177 - k * 2, 106 + k * 19, 20 + k * 4, 22);
      for (let j = 0; j < 10; j++) {
        const dx = j * 2 + k * 3;
        c.fillRect(187 - dx, 99 + k * 19 + j, 2 * dx, 3);
      }
      c.fillStyle = "#9a5036";
      for (let l = -1; l <= 1; l++) c.fillRect(186 + l * 6, 114 + k * 19, 2, 4);
    }
    c.fillStyle = "#0a0910"; c.fillRect(186, 71, 2, 44);
  }
  for (let j = 0; j < 105; j++) {
    c.fillStyle = j % 3 ? glow + "65" : moon + "47";
    const x = j % 3 ? j * 37 % 216 : mx - 19 + j * 11 % 31;
    c.fillRect(x, horizon + 2 + j * 53 % 90, j * 17 % 23 + 3, 1);
  }
  vistas.set(pattern, sky);
  return sky;
}

export function drawDanmakuBackdrop(ctx: CanvasRenderingContext2D, battle: DanmakuBattleState, pattern: string, reduced: boolean) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(vista(pattern), 0, 0, 480, 640);
  ctx.fillStyle = "#00000842";
  ctx.fillRect(0, 0, 480, 640);
  const t = reduced ? 0 : battle.frame / 60;
  const { accent, rays } = spellTheme(pattern);
  ctx.translate(battle.bossX, battle.bossY);
  if (!reduced && battle.phaseFrame < 54) {
    const progress = battle.phaseFrame / 54;
    ctx.globalAlpha = (1 - progress) * .7;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1 + 5 * (1 - progress);
    ctx.beginPath();
    ctx.arc(0, 0, 54 + 390 * progress, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = accent + "75";
  ctx.rotate(t * .32);
  for (let k = 0; k < battle.phase + 1; k++) {
    ctx.beginPath();
    ctx.arc(0, 0, 60 + k * 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < rays; i++) {
    ctx.rotate(Math.PI * 2 / rays);
    ctx.beginPath();
    ctx.moveTo(-18, 52);
    ctx.lineTo(0, 68 + battle.phase * 10);
    ctx.lineTo(18, 52);
    ctx.stroke();
    ctx.strokeRect(-3, 67, 6, 6);
  }
  if (battle.phase >= 3) {
    ctx.rotate(-t * .72);
    ctx.strokeStyle = accent + "55";
    for (let i = 0; i < rays; i++) {
      ctx.rotate(Math.PI * 2 / rays);
      ctx.strokeRect(-7, -101, 14, 25);
    }
  }
  ctx.restore();
}
