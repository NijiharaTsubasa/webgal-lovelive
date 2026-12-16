import type {
  Cubism2InternalModel, Cubism4InternalModel, Live2DLoader, Live2DModel,
} from 'pixi-live2d-display-webgal';
import { accessoryWind, clothTipMotion, clothWind, windAmount, windSeed, windTargetStrength, type WindSample } from './stageWind';

import { Live2DPose } from './stageFigurePose';

export type CubismInternalModel = Cubism2InternalModel | Cubism4InternalModel;
type PhysicsJson = {
  physics_hair?: { label?: string; targets?: { id: string }[] }[];
  Meta?: { PhysicsDictionary?: { Id: string; Name: string }[] };
  PhysicsSettings?: { Id: string; Output?: { Destination: { Id: string } }[] }[];
};
const physicsLabels = new WeakMap<object, Map<string, string>>();
const installedLoaders = new WeakSet<typeof Live2DLoader>();

export function installWindPhysicsLabels(loader: typeof Live2DLoader) {
  if (installedLoaders.has(loader)) return;
  installedLoaders.add(loader);
  loader.middlewares.unshift(async (context, next) => {
    await next();
    const { settings, target, url, result } = context;
    const inner = target as CubismInternalModel | undefined;
    if (context.type !== 'json' || !inner?.coreModel || !settings?.physics || url !== settings.physics
      || inner.settings !== settings || !result) return;
    // The SDK consumes these definitions to construct physics, so capture the authored labels here.
    const data = result as PhysicsJson;
    const labels = new Map<string, string>();
    if (isCubism2(inner)) {
      for (const group of data.physics_hair ?? []) {
        for (const output of group.targets ?? []) labels.set(output.id, group.label || '');
      }
    } else {
      const names = new Map((data.Meta?.PhysicsDictionary ?? []).map(({ Id, Name }) => [Id, Name]));
      for (const group of data.PhysicsSettings ?? []) {
        for (const output of group.Output ?? []) labels.set(output.Destination.Id, names.get(group.Id) || '');
      }
    }
    physicsLabels.set(inner, labels);
  });
}

type Cubism2Core = Cubism2InternalModel['coreModel'] & {
  getIndexArray(index: number): Uint16Array;
};
type Cubism2Context = Omit<ReturnType<Cubism2Core['getModelContext']>, 'getDrawData'> & {
  // These names are the parameter table and count in public/lib/live2d.min.js.
  _$pb: unknown[];
  _$qo: number;
  getParamMin(index: number): number;
  getParamMax(index: number): number;
  getDrawData(index: number): { getTargetBaseDataID(): unknown } | null;
  update(): void;
};
export type Rig = {
  old: boolean;
  height: number;
  ids: ArrayLike<unknown>;
  parameterCount: number;
  meshCount: number;
  points: (index: number) => Float32Array;
  indices: (index: number) => Uint16Array;
  update: () => void;
  get: (index: number) => number;
  set: (index: number, value: number) => void;
  min: (index: number) => number;
  max: (index: number) => number;
  neutral: (index: number) => number;
  hasBodyBase?: (index: number) => boolean;
  parts?: Int16Array;
};

function isCubism2(inner: CubismInternalModel): inner is Cubism2InternalModel {
  return 'getModelContext' in inner.coreModel;
}

export function createRig(inner: CubismInternalModel): Rig {
  if (isCubism2(inner)) {
    const model = inner.coreModel as Cubism2Core;
    const ctx = model.getModelContext() as Cubism2Context;
    return {
      old: true, height: model.getCanvasHeight(), ids: ctx._$pb,
      parameterCount: ctx._$qo, meshCount: inner.drawDataCount,
      points: (i) => model.getTransformedPoints(i), indices: (i) => model.getIndexArray(i),
      update: () => ctx.update(), get: (i) => model.getParamFloat(i),
      set: (i, value) => { model.setParamFloat(i, value); },
      min: (i) => ctx.getParamMin(i), max: (i) => ctx.getParamMax(i), neutral: () => 0,
      hasBodyBase: (i) => /^B_BODY[._]/i.test(String(ctx.getDrawData(i)?.getTargetBaseDataID())),
    };
  }
  const model = inner.coreModel;
  const core = model.getModel();
  const drawables = core.drawables as typeof core.drawables & { parentPartIndices?: Int16Array };
  return {
    old: false, height: model.getCanvasHeight(), ids: core.parameters.ids,
    parameterCount: model.getParameterCount(), meshCount: model.getDrawableCount(),
    points: (i) => model.getDrawableVertices(i), indices: (i) => model.getDrawableVertexIndices(i),
    update: () => model.update(), get: (i) => model.getParameterValueByIndex(i),
    set: (i, value) => model.setParameterValueByIndex(i, value),
    min: (i) => model.getParameterMinimumValue(i), max: (i) => model.getParameterMaximumValue(i),
    neutral: (i) => model.getParameterDefaultValue(i), parts: drawables.parentPartIndices,
  };
}

type Channel = 'hair' | 'cloth' | 'accessory';
type Parameter = { index: number; lo: number; hi: number; base: number };
type HairParameter = Parameter & { fringe: boolean; seed: number; lag: number; vertical: boolean; axis: number; extra: number };
type HairMesh = { base: Float32Array; influences: { parameter: HairParameter; delta: Float32Array }[] };
type ClothMesh = { side: Float32Array; corner: boolean; length: number; width: number };
type LiftMesh = { data: Float32Array; bend: number; short: boolean };
type Mesh = {
  index: number;
  saved: Float32Array;
  weights: Partial<Record<Channel, Float32Array>>;
  active?: boolean;
  hair?: HairMesh;
  cloth?: ClothMesh;
  lift?: LiftMesh;
};
type WindMap = {
  rig: Rig;
  entries: Mesh[];
  liftReach: number;
  hair: HairParameter[];
  hairActive?: boolean;
};

function bounds(vertices: Float32Array) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let j = 0; j < vertices.length; j += 2) {
    left = Math.min(left, vertices[j]);
    right = Math.max(right, vertices[j]);
    top = Math.min(top, vertices[j + 1]);
    bottom = Math.max(bottom, vertices[j + 1]);
  }
  return { left, right, top, bottom };
}

function addWeights(entries: Map<number, Mesh>, index: number, type: Channel, weights: Float32Array) {
  let entry = entries.get(index);
  if (!entry) {
    entry = { index, saved: new Float32Array(weights.length * 2), weights: {} };
    entries.set(index, entry);
  }
  entry.weights[type] = weights;
  return entry;
}

function smooth(value: number) {
  const u = Math.min(1, Math.max(0, value));
  return u * u * (3 - 2 * u);
}

// Sample the rig's own geometry at isolated authored parameter limits.
function buildWindMap(rig: Rig, labels: Map<string, string> | undefined): WindMap {
  const { old, height, points, set, update } = rig;
  const entries = new Map<number, Mesh>();
  const groups = { hair: [] as HairParameter[], cloth: [] as Parameter[], accessory: [] as Parameter[] };
  const pose = new Float32Array(rig.parameterCount);
  let savedCount = 0;
  try {
    for (let i = 0; i < pose.length; i++) {
      pose[i] = rig.get(i);
      savedCount++;
      set(i, rig.neutral(i));
      const raw = String(rig.ids[i]);
      const id = (raw + ' ' + (labels?.get(raw) || '')).toLowerCase();
      if (/eye|lash|mouth|brow|face|bodyangle|anglebody|haircolor|opacity|visible|switch|onoff|目|瞳|まつげ|眉|口|色変|切替|表示/.test(id)) continue;
      const type = /hair|bang|ahoge|kami|髪|髮|毛束/.test(id) ? 'hair'
        : /ribbon|himo|tie|scarf|tassel|pendant|necklace|earring|fluffy|リボン|ひも|紐|ネクタイ|マフラー|ネックレス|丝带/.test(id) ? 'accessory'
        : /cloth|skirt|sleeve|coat|jacket|hem|suso|衣|裙|スカート|裾|袖|コート/.test(id) ? 'cloth' : null;
      if (!type) continue;
      const parameter = { index: i, lo: rig.min(i), hi: rig.max(i), base: rig.get(i) };
      if (type === 'hair') {
        groups.hair.push({
          ...parameter,
          fringe: /front|bang|maegami|前髪|前发|前髮/.test(id),
          seed: windSeed(id),
          lag: /back|rear|ushiro|後|后/.test(id) ? 1.95 : /side|yoko|横|側|侧/.test(id) ? .9 : 0,
          vertical: /y\d*$/i.test(raw),
          axis: 0,
          extra: 0,
        });
      } else {
        groups[type].push(parameter);
      }
    }
    type SampleGroup = { type: Channel; parameters: Parameter[]; hair?: HairParameter };
    const sampleGroups: SampleGroup[] = [
      ...groups.hair.map((parameter): SampleGroup => ({ type: 'hair', parameters: [parameter], hair: parameter })),
      { type: 'cloth', parameters: groups.cloth }, { type: 'accessory', parameters: groups.accessory },
    ];
    for (const { type, parameters, hair } of sampleGroups) {
      if (!parameters.length) continue;
      for (const parameter of parameters) set(parameter.index, parameter.lo);
      update();
      const low = Array.from({ length: rig.meshCount }, (_, i) => points(i)?.slice());
      for (const parameter of parameters) set(parameter.index, parameter.hi);
      update();
      for (let i = 0; i < rig.meshCount; i++) {
        const a = low[i];
        const b = points(i);
        if (!a?.length || !b) continue;
        const weights = new Float32Array(a.length / 2);
        let peak = 0;
        for (let j = 0; j < a.length; j += 2) {
          const distance = Math.hypot(b[j] - a[j], b[j + 1] - a[j + 1]) / height;
          if (distance < .00008) continue;
          weights[j / 2] = distance / (distance + (type === 'hair' ? .030 : .017));
          peak = Math.max(peak, weights[j / 2]);
        }
        if (!peak) continue;
        if (!hair) {
          addWeights(entries, i, type, weights);
          continue;
        }
        let mesh = entries.get(i)?.hair;
        if (!mesh) {
          mesh = { base: new Float32Array(a.length), influences: [] };
          addWeights(entries, i, type, weights).hair = mesh;
        }
        const delta = new Float32Array(a.length);
        for (let j = 0; j < a.length; j += 2) {
          const dx = b[j] - a[j];
          const dy = b[j + 1] - a[j + 1];
          delta[j] = dx;
          delta[j + 1] = dy;
          hair.axis += (hair.vertical ? (old ? -dy : dy) : dx) * Math.hypot(dx, dy);
        }
        mesh.influences.push({ parameter: hair, delta });
      }
      for (const parameter of parameters) set(parameter.index, parameter.base);
    }
    update();
    const liftReach = mapHair(rig, entries);
    mapCloth(rig, entries);
    return { rig, entries: [...entries.values()], liftReach, hair: groups.hair };
  } finally {
    for (let i = 0; i < savedCount; i++) set(i, pose[i]);
  }
}

function mapHair(rig: Rig, entries: Map<number, Mesh>) {
  const { old, points, height, indices } = rig;
  const down = old ? 1 : -1;
  let crown = Infinity;
  for (const entry of entries.values()) {
    if (!entry.weights.hair) continue;
    const vertices = points(entry.index);
    for (let j = 1; j < vertices.length; j += 2) crown = Math.min(crown, down * vertices[j]);
  }
  let fringeEnd = crown;
  let left = Infinity;
  let right = -Infinity;
  let end = crown;
  for (const entry of entries.values()) {
    const { hair, weights: { hair: weights } } = entry;
    if (!weights || !hair) continue;
    const vertices = points(entry.index);
    for (let j = 0; j < weights.length; j++) {
      const depth = (down * vertices[2 * j + 1] - crown) / height;
      weights[j] = smooth((depth - .010) / .075);
    }
    const box = bounds(vertices);
    const bottom = old ? box.bottom : -box.top;
    if (hair.influences.some(({ parameter }) => parameter.fringe)) fringeEnd = Math.max(fringeEnd, bottom);
    if (hair.influences.some(({ parameter }) => parameter.lag > 0)) {
      left = Math.min(left, box.left);
      right = Math.max(right, box.right);
      end = Math.max(end, bottom);
    }
  }
  let liftReach = 0;
  if (!(right > left)) return liftReach;
  // Keep the crown and triangles crossing the pinned region fixed across adjacent hair meshes.
  const unit = fringeEnd > crown ? fringeEnd - crown : (right - left) * .72;
  const short = end - crown < 2.15 * unit;
  const pin = crown + (short ? 1.08 : 1.18) * unit;
  for (const entry of entries.values()) {
    if (!entry.hair?.influences.some(({ parameter }) => parameter.lag > 0)) continue;
    const vertices = points(entry.index);
    const data = new Float32Array(vertices.length);
    for (let j = 0; j < vertices.length; j += 2) {
      data[j] = Math.max(0, vertices[j + 1] * down - pin);
      data[j + 1] = Math.max(-1, Math.min(1, 2 * (vertices[j] - left) / (right - left) - 1));
    }
    const triangles = indices(entry.index);
    for (let j = 0; j < triangles.length; j += 3) {
      const a = 2 * triangles[j];
      const b = 2 * triangles[j + 1];
      const c = 2 * triangles[j + 2];
      if (Math.min(vertices[a + 1] * down, vertices[b + 1] * down, vertices[c + 1] * down) <= pin) data[a] = data[b] = data[c] = 0;
    }
    let free = false;
    for (let j = 0; j < data.length; j += 2) {
      if (data[j] > 0) {
        free = true;
        liftReach = Math.max(liftReach, data[j]);
      }
    }
    if (free) entry.lift = { data, bend: unit * .92, short };
  }
  return liftReach;
}

function mapCloth(rig: Rig, entries: Map<number, Mesh>) {
  const { old, height, points, indices, parts } = rig;
  const down = old ? 1 : -1;
  const panels: { entry: Mesh; box: ReturnType<typeof bounds> }[] = [];
  function clothBox(index: number) {
    const box = bounds(points(index));
    return old ? box : { ...box, top: -box.bottom, bottom: -box.top };
  }
  for (const entry of entries.values()) {
    if (entry.weights.cloth) panels.push({ entry, box: clothBox(entry.index) });
  }
  function overlappingWaist(box: ReturnType<typeof bounds>) {
    const span = box.bottom - box.top;
    if (span < height * .16 || box.right - box.left < height * .14) return false;
    return panels.some(({ box: other }) => other.bottom - other.top > height * .13 && other.right - other.left > height * .09
      && box.top < other.top - height * .1 && box.bottom > other.top
      && box.bottom - other.top < Math.min(span * .32, height * .09)
      && Math.min(box.right, other.right) - Math.max(box.left, other.left) > height * .09);
  }
  // Cubism 2 rigs can share a torso mesh with a jacket. Use the underlapping skirt to locate its corner.
  if (rig.hasBodyBase && panels.length) {
    for (let i = 0; i < rig.meshCount; i++) {
      const vertices = points(i);
      if (entries.get(i)?.weights.cloth || !vertices?.length || !rig.hasBodyBase(i)) continue;
      const box = clothBox(i);
      if (!overlappingWaist(box)) continue;
      const entry = addWeights(entries, i, 'cloth', new Float32Array(vertices.length / 2).fill(1));
      panels.push({ entry, box });
    }
  }
  for (const { entry, box } of panels) {
    let { left, right, top, bottom } = box;
    const span = bottom - top;
    if (!span || right === left) {
      delete entry.weights.cloth;
      continue;
    }
    const corner = overlappingWaist(box);
    let joined = false;
    for (const other of panels) {
      const b = other.box;
      if (!corner && Math.abs(b.top - box.top) < span * .08 && Math.abs(b.bottom - box.bottom) < span * .12
        && (Math.min(b.right, box.right) >= Math.max(b.left, box.left)
        || (parts && parts[entry.index] >= 0 && parts[entry.index] === parts[other.entry.index]))) {
        if (other.entry !== entry) joined = true;
        left = Math.min(left, b.left);
        right = Math.max(right, b.right);
        top = Math.min(top, b.top);
        bottom = Math.max(bottom, b.bottom);
      }
    }
    const vertices = points(entry.index);
    const weights = entry.weights.cloth!;
    const side = new Float32Array(weights.length);
    const length = bottom - top;
    let lock = top + length * (corner ? .78 : .30);
    if (!corner) {
      for (const { box: b } of panels) {
        if (b.top < top - height * .1 && b.bottom > top && b.bottom < top + length * .52
          && Math.min(b.right, right) - Math.max(b.left, left) > (right - left) * .45) lock = Math.max(lock, b.bottom);
      }
    }
    entry.cloth = { side, corner, length, width: right - left };
    for (let j = 0; j < weights.length; j++) {
      const y = down * vertices[2 * j + 1];
      side[j] = Math.min(1, Math.max(-1, (vertices[2 * j] - left) / (right - left) * 2 - 1));
      weights[j] = smooth((y - lock) / (bottom - lock)) * (joined ? 1 : Math.min(1, weights[j] * 2));
      if (corner) weights[j] *= Math.max(0, (Math.abs(side[j]) - .58) / .42);
    }
    // Pin every corner of a triangle crossing the garment's waistline.
    if (corner) continue;
    const triangles = indices(entry.index);
    for (let j = 0; j < triangles.length; j += 3) {
      const a = triangles[j];
      const b = triangles[j + 1];
      const c = triangles[j + 2];
      if (Math.min(vertices[a * 2 + 1] * down, vertices[b * 2 + 1] * down, vertices[c * 2 + 1] * down) <= lock) weights[a] = weights[b] = weights[c] = 0;
    }
  }
}

function updateHair(map: WindMap, wind: WindSample, seed: number) {
  map.hairActive = Boolean(wind.hair && wind.strength && map.hair.length);
  if (!map.hairActive) return;
  const { rig } = map;
  // Snapshot the post-physics geometry before the SDK's ordinary update and parameter restore.
  rig.update();
  for (const entry of map.entries) {
    if (entry.hair) entry.hair.base.set(rig.points(entry.index));
  }
  for (const parameter of map.hair) {
    const span = parameter.hi - parameter.lo;
    if (!span) continue;
    const base = rig.get(parameter.index);
    const phase = wind.phase + seed - parameter.lag + .20 * parameter.seed;
    const gust = windAmount(wind, seed + .27 * parameter.seed);
    const swing = .8 * Math.sin(phase) + .2 * Math.sin(phase * 1.67 + parameter.seed);
    const flutter = wind.strength / 100 * (1 + .32 * Math.min(2, wind.gust / 100)) * swing;
    const drive = parameter.vertical ? .042 * Math.abs(gust) + .036 * flutter : .19 * gust + wind.direction * .13 * flutter;
    const wanted = base + span * wind.hair / 100 * drive * (parameter.axis < 0 ? -1 : 1);
    const limit = Math.min(parameter.hi, Math.max(parameter.lo, wanted));
    rig.set(parameter.index, limit);
    parameter.extra = (wanted - limit) / span;
  }
}

function pinHairRoots(hair: HairMesh, vertices: Float32Array, saved: Float32Array, weights: Float32Array) {
  for (let j = 0; j < weights.length; j++) {
    const root = 1 - weights[j];
    const x = 2 * j;
    vertices[x] += (hair.base[x] - saved[x]) * root;
    vertices[x + 1] += (hair.base[x + 1] - saved[x + 1]) * root;
  }
  for (const { parameter, delta } of hair.influences) {
    if (!parameter.extra) continue;
    for (let j = 0; j < weights.length; j++) {
      const tip = weights[j] * weights[j] * parameter.extra;
      const x = 2 * j;
      vertices[x] += tip * delta[x];
      vertices[x + 1] += tip * delta[x + 1];
    }
  }
}

function deformWind(map: WindMap, wind: WindSample, seed: number) {
  const { height: h, old, points } = map.rig;
  const phase = wind.phase + seed;
  const force = windAmount(wind, seed);
  const accessoryX = accessoryWind(wind, phase, force) * h * .055;
  const accessoryY = Math.abs(accessoryX) * (old ? -1 : 1) * (.26 + .12 * Math.sin(phase * 1.3 + 2.2));
  const response = wind.period / (wind.period + .72);
  const clothGain = clothWind(wind, seed, wind.strength, force, response);
  const clothNear = .88 + response * .10 * Math.sin(phase - .15);
  const clothTip = clothTipMotion(phase, response);
  const clothRipple = .19 * Math.sin(phase * 1.34 - .6);
  const lift = wind.lift / 100 * wind.strength / 100;
  const up = old ? -1 : 1;
  for (const entry of map.entries) {
    const vertices = points(entry.index);
    // Insertion order is significant when a mesh responds to several channels.
    for (const channel of Object.keys(entry.weights) as Channel[]) {
      if (channel === 'hair' ? !(map.hairActive && wind.hair) : channel === 'cloth' ? !clothGain : !accessoryX) continue;
      if (!entry.active) {
        entry.saved.set(vertices);
        entry.active = true;
      }
      const weights = entry.weights[channel]!;
      if (channel === 'hair') {
        pinHairRoots(entry.hair!, vertices, entry.saved, weights);
      } else if (channel === 'cloth') {
        const { side, corner, length, width } = entry.cloth!;
        const travel = clothGain * Math.min(.052 * h, .19 * length);
        const edge = corner ? width * .038 * (1 - Math.exp(-Math.abs(travel) / (width * .038))) : 0;
        for (let j = 0; j < weights.length; j++) {
          const u = weights[j];
          if (!u) continue;
          const lateral = side[j] * wind.direction;
          if (corner) {
            if (lateral <= 0) continue;
            vertices[j * 2] += wind.direction * edge * u;
            vertices[j * 2 + 1] += -up * edge * .18 * u;
          } else {
            const drift = travel * u * (clothNear + (clothTip - clothNear) * u);
            const rise = .085 * length * Math.abs(drift) / (.40 * length + Math.abs(drift));
            vertices[j * 2] += drift;
            vertices[j * 2 + 1] += up * rise * u * (.56 + .22 * lateral + clothRipple * lateral);
          }
        }
      } else {
        for (let j = 0; j < weights.length; j++) {
          const w = weights[j];
          vertices[2 * j] += accessoryX * w;
          vertices[2 * j + 1] += accessoryY * w * w;
        }
      }
    }
    if (!lift || !entry.lift) continue;
    if (!entry.active) {
      entry.saved.set(vertices);
      entry.active = true;
    }
    const { data, bend, short } = entry.lift;
    for (let j = 0; j < data.length; j += 2) {
      const depth = data[j];
      const side = data[j + 1];
      if (!depth) continue;
      const edge = short ? Math.max(0, (side * wind.direction - .59) / .41) : 1;
      if (!edge) continue;
      const reach = Math.min(depth, bend);
      const tail = depth - reach;
      const lag = phase - .92 * side * wind.direction - .62 * depth / bend;
      const wave = .75 * Math.sin(lag) + .25 * Math.sin(1.57 * lag + .4);
      const angle = (short ? .93 : 1.13) + (.12 + .08 * wind.gust / (100 + wind.gust)) * wave;
      const theta = angle * reach / bend;
      const arcX = bend * (1 - Math.cos(theta)) / angle;
      const arcY = reach - bend * Math.sin(theta) / angle;
      const gain = lift * edge;
      vertices[j] += wind.direction * gain * (arcX + tail * Math.sin(angle));
      const rise = gain * (arcY + tail * (1 - Math.cos(angle)));
      vertices[j + 1] += up * (short ? Math.min(depth * .18, rise) : rise);
    }
  }
}

export type Live2DWindBinding = { readonly liftReachPixels: number; pose?: Live2DPose; getPose(): Live2DPose };

export function bindLive2DWind(sprite: Live2DModel, key: string, sample: () => WindSample | undefined): Live2DWindBinding | undefined {
  const inner = sprite.internalModel as CubismInternalModel;
  if (!inner.coreModel) return undefined;
  const seed = windSeed(key);
  let map: WindMap | undefined;
  const pixelsPerUnit = isCubism2(inner) ? 1 : inner.pixelsPerUnit;
  const binding: Live2DWindBinding = {
    get liftReachPixels() { return (map?.liftReach ?? 0) * pixelsPerUnit; },
    getPose() { return this.pose ??= new Live2DPose(inner, createRig(inner)); },
  };
  function targetWind() {
    const wind = sample();
    const strength = wind && windTargetStrength(wind, key);
    return wind && strength ? { ...wind, strength } : undefined;
  }
  inner.on('beforeModelUpdate', () => {
    binding.pose?.applyParameters();
    const wind = targetWind();
    if (!wind) return;
    map ??= buildWindMap(createRig(inner), physicsLabels.get(inner));
    updateHair(map, wind, seed);
  });
  function drawWithWind(draw: () => void) {
    const wind = map && targetWind();
    const pose = binding.pose;
    if ((!map || !wind) && !pose?.state) return draw();
    try {
      pose?.moveParts();
      if (map && wind) deformWind(map, wind, seed);
      draw();
    } finally {
      if (map && wind) for (const entry of map.entries) {
        if (!entry.active) continue;
        map.rig.points(entry.index).set(entry.saved);
        entry.active = false;
      }
      pose?.restore();
    }
  }
  if (isCubism2(inner)) {
    // The current loader runs clipping in coreModel.draw. Deform before clipping reads the vertices.
    const core = inner.coreModel;
    const draw = core.draw;
    core.draw = () => drawWithWind(() => draw.call(core));
  } else {
    const renderer = inner.renderer;
    const draw = renderer.drawModel;
    renderer.drawModel = () => drawWithWind(() => draw.call(renderer));
  }
  return binding;
}
