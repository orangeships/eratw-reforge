/**
 * Deterministic fixed-step polygon physics for COM633.
 *
 * Stones are convex, irregular seeded polygons. Placement operations only
 * record the chosen candidate plus release pose; gravity, collision, toppling
 * and return-tray loss are reconstructed from that compact stream. Canvas is
 * presentation-only and never decides the score.
 */

export const STONE_WORLD_WIDTH_Q = 10_000;
export const STONE_FLOOR_Y_Q = 0;
export const STONE_PLATFORM_LEFT_Q = 2_350;
export const STONE_PLATFORM_RIGHT_Q = 7_650;
export const STONE_SPAWN_Y_Q = 6_250;
export const STONE_FIXED_STEP_MS = 20;
export const STONE_CONTEST_DURATION_FRAMES = 30_000 / STONE_FIXED_STEP_MS;
export const STONE_RETURN_DELAY_FRAMES = 2_000 / STONE_FIXED_STEP_MS;

export type StoneActor = "player" | "partner";

export interface StonePointQ {
  xQ: number;
  yQ: number;
}

export interface StoneCandidate {
  candidateId: number;
  sizeQ: number;
  irregularityQ: number;
  widthQ: number;
  heightQ: number;
  verticesQ: StonePointQ[];
}

export interface StonePlacementOperation {
  kind: "place";
  /** Fixed-step frame at which the stone is released. */
  frame: number;
  actor: StoneActor;
  /** Horizontal release centre, quantized to [0, 10000]. */
  xQ: number;
  /** Initial rotation in five-degree units, clamped to [-12, 12]. */
  rotationQ: number;
  /** Candidate-derived size bucket, retained for old-save compatibility. */
  sizeQ: number;
  /** Theme gesture chosen for this stone, 0..3. */
  motifQ: number;
  /** Stable seeded candidate identity. */
  candidateId: number;
}

export interface StoneBody {
  id: number;
  actor: StoneActor;
  candidateId: number;
  xQ: number;
  yQ: number;
  /** Tenths of one degree. */
  angleQ: number;
  widthQ: number;
  heightQ: number;
  verticesQ: StonePointQ[];
  motifQ: number;
  vxQ: number;
  vyQ: number;
  angularVelocityQ: number;
  state: "falling" | "stacked" | "returned";
  stable: boolean;
  restFrames: number;
  failedAt: number | null;
  groundedAt: number | null;
  supportedBy: number[];
  /** A rejected joint cannot reattach during its fall. */
  sliding?: number;
}

export interface StoneReplayConfig {
  seed?: number;
  difficulty?: number;
  untilFrame?: number;
  /** One deterministic rescue supplied by the small-stone hat. */
  rescueCollapse?: boolean;
  /** Kept for save/API compatibility; now influences contact friction. */
  supportToleranceQ?: number;
}

export interface StoneReplayResult {
  bodies: StoneBody[];
  collapsedAt: number | null;
  rescued: boolean;
  returnedCount: number;
  failedCount: number;
  stableCount: number;
  heightQ: number;
  precisionPermil: number;
  rhythmPermil: number;
  motifPermil: number;
  simulatedFrames: number;
}

export interface StoneSimulationState {
  frame: number;
  bodies: StoneBody[];
  operationIndex: number;
  rescueAvailable: boolean;
  rescued: boolean;
  appliedOperations: StonePlacementOperation[];
}

interface Axis {
  x: number;
  y: number;
}

interface Collision {
  normal: Axis;
  depth: number;
}

function integer(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, integer(value)));
}

function quantize(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function hash32(seed: number): number {
  let value = seed >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}

function randomUnit(seed: number): number {
  return hash32(seed) / 0x1_0000_0000;
}

// Vertex 0→1 is the bearing foot. The opposite edge is the crown.
// Both are actual edges of the collision hull, not sampled chords.
type StoneShape = Pick<StoneCandidate, "verticesQ" | "widthQ">;

function polygonMass(points: StonePointQ[]) {
  let area2 = 0, x = 0, y = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    const cross = a.xQ * b.yQ - b.xQ * a.yQ;
    area2 += cross;
    x += (a.xQ + b.xQ) * cross;
    y += (a.yQ + b.yQ) * cross;
  }
  return { mass: Math.abs(area2) / 2, x: x / (3 * area2), y: y / (3 * area2) };
}

export function stoneCandidate(seed: number, candidateId: number, difficulty = 0): StoneCandidate {
  const hard = clamp(difficulty, 0, 8);
  const sizeSeed = hash32(seed ^ Math.imul(candidateId + 1, 0x45d9f3b));
  const sizeQ = sizeSeed % 5;
  const w = 430 + sizeQ * 78;
  const irregularityQ = 150 + hard * 48 + (hash32(sizeSeed ^ 0x633) % 90);
  const sample = (i: number) => randomUnit(sizeSeed ^ Math.imul(i, 97_409));
  const h = Math.round(w * (.45 + .48 * sample(11)));
  // Shuffle the wedges in each batch so a tray has different profiles
  // without forcing the tower to lean indefinitely in the same direction.
  const batch = hash32(seed ^ Math.imul(1 + Math.floor(candidateId / 3), 0x6d2b79f5));
  const wedge = ((candidateId + batch % 3) % 3 - 1) * (batch & 8 ? 10 : -10);
  const pitch = Math.tan(wedge * Math.PI / 180);
  const pickup = (sample(1) < .5 ? -1 : 1) * (5 + 10 * Math.floor(sample(2) * (hard >= 5 ? 3 : 2)));

  // Sample an asymmetric pebble around its perimeter. Only two short
  // facets keep an exact playable slope. Their lengths are independent
  // of the shoulders, and their positions shift with the stone's shear.
  const half = 4 + Math.floor(sample(3) * 4);
  const foot = .24 + .27 * sample(4) - hard * .006;
  const crown = .23 + .29 * sample(5) - hard * .006;
  const low = -Math.cos(foot), high = Math.cos(crown);
  const sweep = Math.PI - foot - crown;
  const shear = (sample(6) - .5) * .25;
  const taper = (sample(7) - .5) * .38;
  const phase = sample(8) * Math.PI * 2;
  let raw: StonePointQ[] = [];
  // Reject concave outlines rather than letting a dent bridge a contact.
  // Fade the perturbation to zero on the last attempt.
  for (let attempt = 0; attempt <= 6; attempt++) {
    const strength = 1 - attempt / 6;
    raw = Array.from({ length: 2 * half }, (_, i) => {
      const right = i > 0 && i <= half;
      const step = right ? i - 1 : i === 0 ? 0 : 2 * half - i;
      const end = step === 0 || step === half - 1;
      const jitter = end ? 0 : (sample(100 + attempt * 32 + i) - .5) * .65 * strength;
      const theta = foot + sweep * (step + jitter) / (half - 1);
      const y = -Math.cos(theta);
      const ripple = Math.sin(3 * theta + phase) * .075
        + (sample(500 + attempt * 32 + i) - .5) * (.09 + irregularityQ * .00015);
      const x = (right ? 1 : -1) * Math.sin(theta) * (1 + strength * (taper * y + ripple)) + shear * y;
      const xQ = w * x;
      return { xQ, yQ: h * y + xQ * pitch * (y - low) / (high - low) };
    });
    if (raw.every((a, i) => {
      const b = raw[(i + 1) % raw.length]!, c = raw[(i + 2) % raw.length]!;
      return (b.xQ - a.xQ) * (c.yQ - b.yQ) > (b.yQ - a.yQ) * (c.xQ - b.xQ);
    })) break;
  }
  const centre = polygonMass(raw);
  const rad = pickup * Math.PI / 180;
  const verticesQ = raw.map(point => {
    const x = point.xQ - centre.x, y = point.yQ - centre.y;
    return { xQ: x * Math.cos(rad) - y * Math.sin(rad), yQ: x * Math.sin(rad) + y * Math.cos(rad) };
  });
  const xs = raw.map(p => p.xQ), ys = raw.map(p => p.yQ);
  const widthQ = Math.round(Math.max(...xs) - Math.min(...xs));
  const heightQ = Math.round(Math.max(...ys) - Math.min(...ys));
  return { candidateId, sizeQ, irregularityQ, widthQ, heightQ, verticesQ };
}

/** Reconstructs the three-slot tray solely from the accepted player stream. */
export function stoneCandidateQueue(
  seed: number,
  difficulty: number,
  rawOperations: readonly StonePlacementOperation[],
  bodies: readonly StoneBody[] = [],
): StoneCandidate[] {
  const queue = [0, 1, 2];
  let nextId = 3;
  for (const raw of rawOperations) {
    const operation = normalizeStoneOperation(raw);
    if (operation.actor !== "player") continue;
    const chosen = queue.indexOf(operation.candidateId);
    // Reusing a recovered stone does not consume a fresh candidate.
    if (chosen < 0) continue;
    queue.splice(chosen, 1);
    queue.push(nextId);
    nextId += 1;
  }
  const latest = new Map<number, StoneBody>();
  for (const body of bodies) if (body.actor === "player") latest.set(body.candidateId, body);
  for (const body of latest.values()) {
    if (body.state === "returned" && !queue.includes(body.candidateId)) queue.push(body.candidateId);
  }
  return queue.map((candidateId) => stoneCandidate(seed, candidateId, difficulty));
}

export function normalizeStoneOperation(value: StonePlacementOperation): StonePlacementOperation {
  return {
    kind: "place",
    frame: clamp(value.frame, 0, STONE_CONTEST_DURATION_FRAMES),
    actor: value.actor === "partner" ? "partner" : "player",
    xQ: clamp(value.xQ, 0, STONE_WORLD_WIDTH_Q),
    rotationQ: clamp(value.rotationQ, -12, 12),
    sizeQ: clamp(value.sizeQ, 0, 4),
    motifQ: clamp(value.motifQ, 0, 3),
    candidateId: Math.max(0, integer(value.candidateId, 0)),
  };
}

/** Pointer/touch and keyboard routes share this normalized operation shape. */
export function stoneOperationFromPointer(
  frame: number,
  clientX: number,
  left: number,
  width: number,
  rotationQ: number,
  sizeQ: number,
  motifQ: number,
  actor: StoneActor = "player",
  candidateId = 0,
): StonePlacementOperation {
  const safeWidth = Math.max(1, width);
  const xQ = Math.round(((clientX - left) / safeWidth) * STONE_WORLD_WIDTH_Q);
  return normalizeStoneOperation({ kind: "place", frame, actor, xQ, rotationQ, sizeQ, motifQ, candidateId });
}

export function stoneOperationFromKeyboard(
  frame: number,
  cursorQ: number,
  rotationQ: number,
  sizeQ: number,
  motifQ: number,
  actor: StoneActor = "player",
  candidateId = 0,
): StonePlacementOperation {
  return normalizeStoneOperation({ kind: "place", frame, actor, xQ: cursorQ, rotationQ, sizeQ, motifQ, candidateId });
}

type StonePose = StoneShape & Pick<StoneBody, "xQ" | "yQ" | "angleQ">;

export function stoneWorldVertices(body: StonePose): StonePointQ[] {
  const angle = body.angleQ * Math.PI / 1_800;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return body.verticesQ.map((point) => ({
    xQ: quantize(body.xQ + point.xQ * cos - point.yQ * sin),
    yQ: quantize(body.yQ + point.xQ * sin + point.yQ * cos),
  }));
}

const worldVertices = stoneWorldVertices;

function polygonAxes(points: readonly StonePointQ[]): Axis[] {
  return points.map((point, index) => {
    const next = points[(index + 1) % points.length]!;
    const edgeX = next.xQ - point.xQ;
    const edgeY = next.yQ - point.yQ;
    const length = Math.max(.001, Math.hypot(edgeX, edgeY));
    return { x: -edgeY / length, y: edgeX / length };
  });
}

function project(points: readonly StonePointQ[], axis: Axis): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    const value = point.xQ * axis.x + point.yQ * axis.y;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

function collide(a: StoneBody, b: StoneBody): Collision | null {
  const radius = (Math.hypot(a.widthQ, a.heightQ) + Math.hypot(b.widthQ, b.heightQ)) / 2;
  if (Math.abs(a.xQ - b.xQ) > radius || Math.abs(a.yQ - b.yQ) > radius) return null;
  const aPoints = worldVertices(a);
  const bPoints = worldVertices(b);
  const aMinX = Math.min(...aPoints.map((point) => point.xQ));
  const aMaxX = Math.max(...aPoints.map((point) => point.xQ));
  const aMinY = Math.min(...aPoints.map((point) => point.yQ));
  const aMaxY = Math.max(...aPoints.map((point) => point.yQ));
  const bMinX = Math.min(...bPoints.map((point) => point.xQ));
  const bMaxX = Math.max(...bPoints.map((point) => point.xQ));
  const bMinY = Math.min(...bPoints.map((point) => point.yQ));
  const bMaxY = Math.max(...bPoints.map((point) => point.yQ));
  if (aMaxX + 2 < bMinX || bMaxX + 2 < aMinX || aMaxY + 2 < bMinY || bMaxY + 2 < aMinY) return null;
  let depth = Number.POSITIVE_INFINITY;
  let normal: Axis = { x: 0, y: 1 };
  for (const axis of [...polygonAxes(aPoints), ...polygonAxes(bPoints)]) {
    const aRange = project(aPoints, axis);
    const bRange = project(bPoints, axis);
    const overlap = Math.min(aRange.max, bRange.max) - Math.max(aRange.min, bRange.min);
    if (overlap < -2) return null;
    if (overlap < depth) { depth = overlap; normal = axis; }
  }
  if ((b.xQ - a.xQ) * normal.x + (b.yQ - a.yQ) * normal.y < 0) normal = { x: -normal.x, y: -normal.y };
  return { normal, depth };
}

/** Raise the throw line as the stack grows. The camera uses the same clearance. */
export function stoneReleaseHeightQ(pileHeightQ: number): number {
  return Math.max(STONE_SPAWN_Y_Q, pileHeightQ + 900);
}

function spawnHeight(bodies: readonly StoneBody[]): number {
  let height = STONE_SPAWN_Y_Q;
  for (const body of bodies) {
    if (body.state === "returned" || body.failedAt !== null || body.sliding) continue;
    const top = Math.max(...worldVertices(body).map(p => p.yQ));
    // A second quick release must not start inside a stone still in flight.
    height = Math.max(height, body.stable ? stoneReleaseHeightQ(top) : top + 520);
  }
  return height;
}

function spawnBody(operation: StonePlacementOperation, config: StoneReplayConfig, bodies: StoneBody[]): StoneBody {
  const candidate = stoneCandidate(config.seed ?? 0, operation.candidateId, config.difficulty ?? 0);
  return {
    id: bodies.length,
    actor: operation.actor,
    candidateId: operation.candidateId,
    xQ: operation.xQ,
    yQ: spawnHeight(bodies) + candidate.heightQ / 2,
    angleQ: bodies.length ? operation.rotationQ * 50 : -stoneFaceAngle(candidate, false) * 10,
    widthQ: candidate.widthQ,
    heightQ: candidate.heightQ,
    verticesQ: candidate.verticesQ,
    motifQ: operation.motifQ,
    vxQ: 0,
    vyQ: 0,
    angularVelocityQ: 0,
    state: "falling",
    stable: false,
    restFrames: 0,
    failedAt: null,
    groundedAt: null,
    supportedBy: [],
  };
}

// Contact impulses include angular velocity and the lever arm about the centre.
// A resting body retains its real mass; it never becomes a glued static body.
const RADIANS_PER_ANGLE_Q = Math.PI / 1_800;

function inverseMass(body: StoneBody): number {
  return 1_000_000 / (body.widthQ * body.heightQ);
}

function inverseInertia(body: StoneBody): number {
  return 12 * inverseMass(body) / (body.widthQ ** 2 + body.heightQ ** 2);
}

function contactVelocity(body: StoneBody, point: StonePointQ): Axis {
  const omega = body.angularVelocityQ * RADIANS_PER_ANGLE_Q;
  return { x: body.vxQ - omega * (point.yQ - body.yQ), y: body.vyQ + omega * (point.xQ - body.xQ) };
}

function applyImpulse(body: StoneBody, point: StonePointQ, impulse: Axis): void {
  body.vxQ += impulse.x * inverseMass(body);
  body.vyQ += impulse.y * inverseMass(body);
  body.angularVelocityQ += ((point.xQ - body.xQ) * impulse.y - (point.yQ - body.yQ) * impulse.x)
    * inverseInertia(body) / RADIANS_PER_ANGLE_Q;
}

function resolveImpulse(a: StoneBody | null, b: StoneBody, point: StonePointQ, normal: Axis, friction: number): void {
  const velocity = () => {
    const av = a ? contactVelocity(a, point) : { x: 0, y: 0 };
    const bv = contactVelocity(b, point);
    return { x: bv.x - av.x, y: bv.y - av.y };
  };
  const effectiveMass = (axis: Axis) => {
    const lever = (body: StoneBody) => (point.xQ - body.xQ) * axis.y - (point.yQ - body.yQ) * axis.x;
    return inverseMass(b) + lever(b) ** 2 * inverseInertia(b)
      + (a ? inverseMass(a) + lever(a) ** 2 * inverseInertia(a) : 0);
  };
  const relative = velocity();
  const speed = relative.x * normal.x + relative.y * normal.y;
  if (speed >= 0) return;
  const magnitude = -speed * (speed < -55 ? 1.08 : 1) / effectiveMass(normal);
  const impulse = { x: normal.x * magnitude, y: normal.y * magnitude };
  applyImpulse(b, point, impulse);
  if (a) applyImpulse(a, point, { x: -impulse.x, y: -impulse.y });
  const tangent = { x: -normal.y, y: normal.x };
  const after = velocity();
  const sliding = -(after.x * tangent.x + after.y * tangent.y) / effectiveMass(tangent);
  const drag = Math.max(-friction * magnitude, Math.min(friction * magnitude, sliding));
  const frictionImpulse = { x: tangent.x * drag, y: tangent.y * drag };
  applyImpulse(b, point, frictionImpulse);
  if (a) applyImpulse(a, point, { x: -frictionImpulse.x, y: -frictionImpulse.y });
}

function resolveFloor(body: StoneBody, friction: number): boolean {
  const points = worldVertices(body);
  const minY = Math.min(...points.map((point) => point.yQ));
  const contacts = points.filter((point) => point.yQ <= minY + 10
    && point.xQ >= STONE_PLATFORM_LEFT_Q && point.xQ <= STONE_PLATFORM_RIGHT_Q);
  if (minY > STONE_FLOOR_Y_Q + 2 || contacts.length === 0) return false;
  body.yQ += Math.max(0, STONE_FLOOR_Y_Q - minY);
  const minX = Math.min(...contacts.map((point) => point.xQ));
  const maxX = Math.max(...contacts.map((point) => point.xQ));
  const point = { xQ: Math.max(minX, Math.min(maxX, body.xQ)), yQ: STONE_FLOOR_Y_Q };
  resolveImpulse(null, body, point, { x: 0, y: 1 }, friction);
  if (!body.supportedBy.includes(-1)) body.supportedBy.push(-1);
  return true;
}

function resolvePair(a: StoneBody, b: StoneBody, friction: number): void {
  const collision = collide(a, b);
  // A negative SAT overlap can be within the normal-axis skin while
  // still outside the vertical landing tolerance on a sloping face.
  // Let the next gravity step establish contact before applying an impulse.
  if (!collision || collision.depth < 0) return;
  const { normal } = collision;
  const aPoints = worldVertices(a);
  const bPoints = worldVertices(b);
  const ar = project(aPoints, normal);
  const br = project(bPoints, normal);
  const tangent = { x: -normal.y, y: normal.x };
  const aFace = aPoints.filter((point) => point.xQ * normal.x + point.yQ * normal.y >= ar.max - 10);
  const bFace = bPoints.filter((point) => point.xQ * normal.x + point.yQ * normal.y <= br.min + 10);
  const at = project(aFace, tangent);
  const bt = project(bFace, tangent);
  const contactT = (Math.max(at.min, bt.min) + Math.min(at.max, bt.max)) / 2;
  const contactN = (ar.max + br.min) / 2;
  const point = { xQ: normal.x * contactN + tangent.x * contactT, yQ: normal.y * contactN + tangent.y * contactT };
  resolveImpulse(a, b, point, normal, friction);
  const sum = inverseMass(a) + inverseMass(b);
  const correction = Math.max(0, collision.depth - .5) * .65 / sum;
  a.xQ -= normal.x * correction * inverseMass(a);
  a.yQ -= normal.y * correction * inverseMass(a);
  b.xQ += normal.x * correction * inverseMass(b);
  b.yQ += normal.y * correction * inverseMass(b);
  if (normal.y > .35 && !b.supportedBy.includes(a.id)) b.supportedBy.push(a.id);
  if (normal.y < -.35 && !a.supportedBy.includes(b.id)) a.supportedBy.push(b.id);
}

// A near-vertical landing compresses a rough contact patch. Resolve the
// vertical separation along the actual hulls, not the shortest penetration
// vector (which kicks a resting pile sideways on every gravity step).
function verticalContact(lower: StonePointQ[], upper: StonePointQ[]) {
  let lift = Infinity;
  for (const axis of [...polygonAxes(lower), ...polygonAxes(upper)]) {
    const a = project(lower, axis);
    const b = project(upper, axis);
    if (a.max < b.min - 2 || b.max < a.min - 2) return null;
    if (Math.abs(axis.y) < .001) continue;
    const depth = axis.y > 0 ? (a.max - b.min) / axis.y : (b.max - a.min) / -axis.y;
    lift = Math.min(lift, depth);
  }
  return lift >= -2 && lift <= 135 ? { lift } : null;
}

export function stoneFaceAngle(stone: StoneShape, crown: boolean): number {
  const i = crown ? stone.verticesQ.length / 2 : 0;
  const a = stone.verticesQ[i]!, b = stone.verticesQ[i + 1]!;
  return quantize(Math.atan((b.yQ - a.yQ) / (b.xQ - a.xQ)) * 180 / Math.PI);
}

export function stoneFit(stone: StoneShape, rotationQ: number, base?: StoneBody) {
  const floor = stoneFaceAngle(stone, false);
  const top = base ? stoneFaceAngle(base, true) + base.angleQ / 10 : 0;
  const angle = base ? rotationQ * 5 : -floor;
  const error = quantize(floor + angle - top);
  return { error, slips: error !== 0, angle, top, bottom: floor + angle, crown: stoneFaceAngle(stone, true) + angle };
}

interface Contact {
  left: number;
  right: number;
}

function bearing(points: StonePointQ[], crown: boolean): Contact {
  const i = crown ? points.length / 2 : 0;
  const a = points[i]!.xQ, b = points[i + 1]!.xQ;
  return { left: Math.min(a, b), right: Math.max(a, b) };
}

function projectedFace(body: StonePose, crown: boolean) {
  const i = crown ? body.verticesQ.length / 2 : 0;
  const angle = body.angleQ * Math.PI / 1800;
  const c = Math.cos(angle), s = Math.sin(angle);
  const x = (p: StonePointQ) => quantize(body.xQ + p.xQ * c - p.yQ * s);
  const a = x(body.verticesQ[i]!), b = x(body.verticesQ[i + 1]!);
  return { left: Math.min(a, b), right: Math.max(a, b) };
}

// At each joint the whole sub-tower above it must balance over the
// intersection of the two faces. A local fit alone never locks the pile.
function balance(pile: readonly StonePose[], tolerance: number, difficulty: number) {
  let mass = 0, moment = 0, margin = Infinity, joint = -1, drift = 0;
  const grip = Math.max(.6, Math.min(1, .96 - difficulty * .025 + tolerance * .0003));
  for (let i = pile.length - 1; i >= 0; i--) {
    const body = pile[i]!;
    const weight = polygonMass(body.verticesQ).mass;
    const foot = projectedFace(body, false);
    const below = i ? projectedFace(pile[i - 1]!, true)
      : { left: STONE_PLATFORM_LEFT_Q, right: STONE_PLATFORM_RIGHT_Q };
    const left = Math.max(foot.left, below.left), right = Math.min(foot.right, below.right);
    mass += weight;
    moment += weight * body.xQ;
    const offset = moment / mass - (left + right) / 2;
    const remaining = (right - left) * grip / 2 - Math.abs(offset);
    if (remaining < margin) {
      margin = remaining;
      joint = i;
      drift = offset;
    }
  }
  return { margin, joint, drift, centreQ: mass ? moment / mass : STONE_WORLD_WIDTH_Q / 2 };
}

export function stoneBalance(bodies: readonly StoneBody[], tolerance = 0, difficulty = 0, pending?: StonePose) {
  const standing: StonePose[] = bodies.filter(b => b.stable && b.failedAt === null && b.state === "stacked");
  // Only the horizontal projection matters for vertical gravity.
  if (pending) standing.push(pending);
  return balance(standing, clamp(tolerance, -500, 700), difficulty);
}

function slide(body: StoneBody, direction: number, layer: number) {
  body.sliding = Math.sign(direction) || 1;
  body.vxQ = body.sliding * (56 + Math.min(60, layer * 12));
  body.vyQ = 0;
  body.angularVelocityQ = -body.sliding * 18;
  body.supportedBy = [];
  body.restFrames = 0;
  body.stable = false;
}

function seatPile(active: StoneBody[], tolerance: number, difficulty: number): number {
  const seated: StoneBody[] = [];
  let lower: StonePointQ[] = [];
  let lowerTop = STONE_FLOOR_Y_Q;
  for (const body of active) {
    if (body.failedAt !== null || body.sliding) continue;
    if (Math.abs(body.vxQ) > 4 || Math.abs(body.angularVelocityQ) > 4 || body.vyQ > 1) break;
    const points = worldVertices(body);
    const bottom = Math.min(...points.map(p => p.yQ));
    if (bottom > lowerTop + 2) break;
    const support = seated.at(-1);
    let lift: number;
    if (!support) {
      if (body.id !== 0 || body.xQ < STONE_PLATFORM_LEFT_Q || body.xQ > STONE_PLATFORM_RIGHT_Q) break;
      lift = STONE_FLOOR_Y_Q - bottom;
    } else {
      if (body.yQ <= support.yQ) break;
      const fit = stoneFit(body, body.angleQ / 50, support);
      const foot = bearing(points, false);
      const crown = bearing(lower, true);
      if (!fit.slips && Math.max(foot.left, crown.left) < Math.min(foot.right, crown.right)) {
        // Parallel faces with common horizontal extent are separating
        // axes themselves. The vertical gap follows from either endpoint.
        const a = lower[lower.length / 2]!, b = lower[lower.length / 2 + 1]!;
        const p = points[0]!;
        lift = a.yQ + (p.xQ - a.xQ) * (b.yQ - a.yQ) / (b.xQ - a.xQ) - p.yQ;
        if (lift < -2 || lift > 135) break;
      } else {
        const contact = verticalContact(lower, points);
        if (!contact) break;
        lift = contact.lift;
        body.yQ += lift;
        slide(body, !fit.slips || Math.abs(body.xQ - support.xQ) > support.widthQ / 4 ? body.xQ - support.xQ : fit.error, 0);
        break;
      }
    }
    body.yQ += lift;
    body.supportedBy.push(support?.id ?? -1);
    body.angularVelocityQ = body.vxQ = body.vyQ = 0;
    seated.push(body);
    lower = points;
    lowerTop = -Infinity;
    for (const point of points) {
      point.yQ += lift;
      lowerTop = Math.max(lowerTop, point.yQ);
    }
  }
  const load = balance(seated, tolerance, difficulty);
  if (load.margin <= 0) {
    // The foundation stays on the platform as the unsupported section tips.
    const start = Math.max(1, load.joint);
    for (let i = start; i < seated.length; i++) slide(seated[i]!, load.drift, i - start);
  }
  return seated.length;
}

function advanceFrame(bodies: StoneBody[], config: StoneReplayConfig, rescue: { available: boolean; used: boolean }, frame: number): void {
  const active = bodies.filter((body) => body.state !== "returned");
  for (const body of active) {
    body.supportedBy = [];
    body.vyQ = Math.max(-120, body.vyQ - 14);
    body.vxQ *= .998;
    body.angularVelocityQ *= .998;
    body.xQ += body.vxQ;
    body.yQ += body.vyQ;
    body.angleQ += body.angularVelocityQ;
  }
  const tolerance = clamp(config.supportToleranceQ ?? 0, -500, 700);
  const friction = tolerance >= 200 ? .65 : tolerance < 0 ? .35 : .5;
  const grounded = new Set<number>();
  const seated = seatPile(active, tolerance, config.difficulty ?? 0);
  if (seated) grounded.add(0);
  const free = active.filter(b => !b.supportedBy.length);
  const resting = active.filter(b => b.supportedBy.length);
  for (let iteration = 0; free.length && iteration < 8; iteration++) {
    for (const body of free) if (resolveFloor(body, friction)) grounded.add(body.id);
    for (let i = 0; i < free.length; i++) {
      const body = free[i]!;
      // A slipping stone glides outward across the seated hulls without
      // pushing a previously balanced foundation through the platform.
      for (const base of resting) {
        if (body.sliding) {
          const hit = collide(base, body);
          if (hit && hit.depth > 0) {
            body.yQ += hit.normal.y * hit.depth;
            body.xQ += hit.normal.x * hit.depth;
            if (hit.normal.y > .3) body.vyQ = 0;
          }
        } else resolvePair(base, body, friction);
      }
      for (let j = i + 1; j < free.length; j++) {
        if (!body.sliding && !free[j]!.sliding) resolvePair(body, free[j]!, friction);
      }
    }
  }
  const bottoms = new Map(active.map((body) => [body.id, Math.min(...worldVertices(body).map((point) => point.yQ))]));
  let predecessor: StoneBody | undefined;
  for (const body of active) {
    const bottom = bottoms.get(body.id)!;
    const landed = grounded.has(body.id);
    const missedPlatform = !landed && bottom < STONE_FLOOR_Y_Q - 20;
    const lowerThanPrevious = predecessor !== undefined && bottom < bottoms.get(predecessor.id)! - .5;
    if (body.failedAt === null && (lowerThanPrevious || missedPlatform || (body.id !== 0 && landed))) {
      if (rescue.available) {
        rescue.available = false;
        rescue.used = true;
        delete body.sliding;
        body.xQ = predecessor?.xQ ?? STONE_WORLD_WIDTH_Q / 2;
        body.angleQ = -stoneFit(body, 0, predecessor).error * 10;
        if (!predecessor) body.angleQ = -stoneFaceAngle(body, false) * 10;
        body.yQ = spawnHeight(active.filter(other => other !== body)) + body.heightQ / 2;
        body.vxQ = body.vyQ = body.angularVelocityQ = 0;
        body.stable = false;
        body.restFrames = 0;
        body.supportedBy = [];
        body.state = "falling";
        continue;
      }
      body.failedAt = frame;
    }
    if (body.failedAt !== null && body.groundedAt === null && (landed || missedPlatform)) body.groundedAt = frame;
    if (body.groundedAt !== null && frame - body.groundedAt >= STONE_RETURN_DELAY_FRAMES) {
      body.state = "returned";
      body.stable = false;
      body.supportedBy = [];
      continue;
    }
    const supported = body.failedAt === null && !body.sliding && resting.includes(body) && body.supportedBy.length > 0;
    // Rough rock loses energy to rolling contact, once per fixed step.
    // This damps motion without removing gravity or contact torque.
    if (supported) {
      body.vxQ *= .88;
      body.angularVelocityQ *= .86;
    }
    const slow = Math.abs(body.vxQ) < 4 && Math.abs(body.vyQ) < 4 && Math.abs(body.angularVelocityQ) < 1.5;
    body.restFrames = supported && slow ? body.restFrames + 1 : 0;
    body.stable = body.restFrames >= 10;
    body.state = body.stable ? "stacked" : "falling";
    if (body.failedAt === null && !body.sliding) predecessor = body;
    body.xQ = quantize(body.xQ);
    body.yQ = quantize(body.yQ);
    body.vxQ = quantize(body.vxQ);
    body.vyQ = quantize(body.vyQ);
    body.angleQ = quantize(body.angleQ);
    body.angularVelocityQ = quantize(body.angularVelocityQ);
  }
}

function replayMetrics(operations: readonly StonePlacementOperation[]): Pick<StoneReplayResult, "precisionPermil" | "rhythmPermil" | "motifPermil"> {
  if (operations.length === 0) return { precisionPermil: 0, rhythmPermil: 1000, motifPermil: 0 };
  let precision = 0;
  let motif = 0;
  let rhythmPenalty = 0;
  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index]!;
    const prior = operations[index - 1];
    const desired = prior?.xQ ?? STONE_WORLD_WIDTH_Q / 2;
    precision += Math.max(0, 1000 - Math.trunc(Math.abs(operation.xQ - desired) / 3));
    motif += operation.motifQ === index % 4 ? 1000 : operation.motifQ === (index + 1) % 4 ? 650 : 300;
    if (prior) rhythmPenalty += Math.min(1000, Math.abs(operation.frame - prior.frame - 65) * 8);
  }
  return {
    precisionPermil: Math.trunc(precision / operations.length),
    rhythmPermil: operations.length < 2 ? 1000 : Math.max(0, 1000 - Math.trunc(rhythmPenalty / (operations.length - 1))),
    motifPermil: Math.trunc(motif / operations.length),
  };
}

function orderedOperations(rawOperations: readonly StonePlacementOperation[]): StonePlacementOperation[] {
  return rawOperations
    .map(normalizeStoneOperation)
    .sort((a, b) => a.frame - b.frame || (a.actor === b.actor ? a.candidateId - b.candidateId : a.actor === "player" ? -1 : 1));
}

export function createStoneSimulation(config: StoneReplayConfig = {}): StoneSimulationState {
  return { frame: -1, bodies: [], operationIndex: 0, rescueAvailable: config.rescueCollapse === true, rescued: false, appliedOperations: [] };
}

/** Incremental form used by the live canvas. It advances only newly elapsed
 * fixed steps while preserving the exact same result as a full replay. */
export function advanceStoneSimulation(
  previous: Readonly<StoneSimulationState>,
  rawOperations: readonly StonePlacementOperation[],
  config: StoneReplayConfig,
  targetFrame: number,
): StoneSimulationState {
  const operations = orderedOperations(rawOperations);
  const changedHistory = previous.appliedOperations.some((operation, index) => JSON.stringify(operation) !== JSON.stringify(operations[index]));
  const latePlacement = (operations[previous.operationIndex]?.frame ?? Infinity) <= previous.frame;
  // Input can be accepted at the frame just rendered, or a scheduled partner
  // can be inserted earlier in the stream. Rebuild rather than spawn it late.
  const base = changedHistory || latePlacement ? createStoneSimulation(config) : previous;
  const state: StoneSimulationState = {
    frame: base.frame,
    bodies: base.bodies.map((body) => ({ ...body, verticesQ: body.verticesQ, supportedBy: [...body.supportedBy] })),
    operationIndex: Math.min(base.operationIndex, operations.length),
    rescueAvailable: base.rescueAvailable,
    rescued: base.rescued,
    appliedOperations: [...base.appliedOperations],
  };
  const untilFrame = clamp(targetFrame, state.frame, STONE_CONTEST_DURATION_FRAMES + 300);
  const rescue = { available: state.rescueAvailable, used: state.rescued };
  for (let frame = state.frame + 1; frame <= untilFrame; frame += 1) {
    while (state.operationIndex < operations.length && operations[state.operationIndex]!.frame <= frame) {
      state.bodies.push(spawnBody(operations[state.operationIndex]!, config, state.bodies));
      state.appliedOperations.push(operations[state.operationIndex]!);
      state.operationIndex += 1;
    }
    advanceFrame(state.bodies, config, rescue, frame);
    state.frame = frame;
  }
  state.rescueAvailable = rescue.available;
  state.rescued = rescue.used;
  return state;
}

export function stoneReplayFromSimulation(
  simulation: Readonly<StoneSimulationState>,
  rawOperations: readonly StonePlacementOperation[],
): StoneReplayResult {
  const operations = orderedOperations(rawOperations).slice(0, simulation.operationIndex);
  const bodies = simulation.bodies.map((body) => ({ ...body, verticesQ: body.verticesQ }));
  const returned = bodies.filter((body) => body.state === "returned");
  const failed = bodies.filter((body) => body.failedAt !== null);
  // Only a settled, unbroken support chain rooted in the first stone scores.
  const counted = new Set<number>();
  for (const body of bodies) {
    if (!body.stable || body.state !== "stacked" || body.failedAt !== null) continue;
    if (body.id === 0 ? body.supportedBy.includes(-1) : body.supportedBy.some((id) => counted.has(id))) counted.add(body.id);
  }
  const standing = bodies.filter((body) => counted.has(body.id));
  const metrics = replayMetrics(operations);
  return {
    bodies,
    collapsedAt: failed.sort((a, b) => a.failedAt! - b.failedAt! || a.id - b.id)[0]?.id ?? null,
    rescued: simulation.rescued,
    returnedCount: returned.length,
    failedCount: failed.length,
    stableCount: standing.length,
    heightQ: standing.reduce((max, body) => Math.max(max, ...worldVertices(body).map((point) => point.yQ)), 0),
    ...metrics,
    simulatedFrames: Math.max(0, simulation.frame),
  };
}

/** Replays gravity and polygon collisions to an exact fixed-step frame. */
export function replayStoneOperations(
  rawOperations: readonly StonePlacementOperation[],
  config: StoneReplayConfig = {},
): StoneReplayResult {
  const operations = orderedOperations(rawOperations);
  const requested = config.untilFrame ?? Math.max(STONE_CONTEST_DURATION_FRAMES, (operations.at(-1)?.frame ?? 0) + 260);
  const untilFrame = clamp(requested, 0, STONE_CONTEST_DURATION_FRAMES + 300);
  const simulation = advanceStoneSimulation(createStoneSimulation(config), operations, config, untilFrame);
  return stoneReplayFromSimulation(simulation, operations);
}
