type Point = { x: number; y: number };
export type CameraAxes = { position?: Partial<Point>; scale?: Partial<Point>; rotation?: number };
export type CameraSize = { width: number; height: number };
export type CameraGeometry = { position: Point; scale: Point; rotation?: number };
export type CameraEase = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';
export type CameraAdjustment = { offsetX: number; offsetY: number; scaleX: number; scaleY: number; rotation?: number };
export type CameraDepth = { id: string; bg: number; others: number; all?: true; blurIds?: string[]; focusIds?: string[] };

export interface CameraPose extends Point {
  zoom: number;
  zoomX?: number;
  zoomY?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
}

type CameraFullPose = Required<Omit<CameraPose, 'rotation'>> & Pick<CameraPose, 'rotation'>;

export interface CameraPoint extends CameraFullPose {
  duration: number;
  focus: 'point' | 'figure';
  target: string;
  height: number;
  objects?: Record<string, CameraAdjustment>;
  depth?: CameraDepth;
}

export interface CameraConfig {
  version: 1;
  scope: 'objects' | 'stage';
  action: 'move' | 'restore' | 'capture';
  restoreAll: boolean;
  ease: CameraEase;
  targets: { background: boolean; figures: 'all' | string[] };
  points: CameraPoint[];
  independent?: true;
}

export interface CameraObject {
  target: string;
  source: string;
  kind: 'stage' | 'background' | 'figure';
  anchor: Point;
  transform?: CameraAxes;
}

export type CameraFrame = CameraGeometry & { duration: number };
export interface CameraTrack {
  target: string;
  kind: CameraObject['kind'];
  source: string;
  anchor: Point;
  base: CameraGeometry;
  start: CameraGeometry;
  frames: CameraFrame[];
  last: CameraGeometry;
  poses: CameraPose[];
  rotates: boolean;
  manual?: CameraAxes;
}

export interface CameraEntry {
  target: string;
  source: string;
  anchor: Point;
  base: CameraGeometry;
  last: CameraGeometry;
  pose: CameraPose;
  groupPose?: CameraFullPose;
  adjustment?: CameraAdjustment;
}

export interface CameraPack {
  version: 1;
  entries: CameraEntry[];
  depth?: CameraDepth;
}

export interface CameraPlan {
  config: CameraConfig;
  duration: number;
  tracks: CameraTrack[];
  pack: CameraPack;
  poses: CameraFullPose[];
  size: CameraSize;
  previousDepth?: CameraDepth;
  hasDepth: boolean;
}

const identityPose: CameraFullPose = { zoom: 1, zoomX: 1, zoomY: 1, offsetX: 0, offsetY: 0, x: 0.5, y: 0.5 };

export function cameraClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function record(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(message);
  return value as Record<string, unknown>;
}

function normalizeAdjustment(value: unknown = {}): CameraAdjustment {
  const input = record(value, '独立对象参数无效');
  const adjustment = {
    ...(input.rotation !== undefined ? { rotation: input.rotation } : {}),
    offsetX: input.offsetX ?? 0, offsetY: input.offsetY ?? 0,
    scaleX: input.scaleX ?? 1, scaleY: input.scaleY ?? 1,
  } as CameraAdjustment;
  if (!Object.values(adjustment).every(Number.isFinite) || Math.abs(adjustment.rotation ?? 0) > 7200000 ||
      Math.abs(adjustment.offsetX) > 1000000 || Math.abs(adjustment.offsetY) > 1000000 ||
      adjustment.scaleX < 0.01 || adjustment.scaleX > 100 || adjustment.scaleY < 0.01 || adjustment.scaleY > 100) {
    throw new Error('独立对象移动、旋转或缩放超出范围');
  }
  return adjustment;
}

export function normalizeCameraConfig(value: unknown): CameraConfig {
  const config = record(typeof value === 'string' ? JSON.parse(value) : value, '运镜配置版本或格式无效');
  if (config.version !== 1) throw new Error('运镜配置版本或格式无效');
  const { scope, action, ease } = config;
  if ((scope !== 'objects' && scope !== 'stage') || (action !== 'move' && action !== 'restore' && action !== 'capture')) {
    throw new Error('运镜模式无效');
  }
  if (ease !== 'linear' && ease !== 'easeIn' && ease !== 'easeOut' && ease !== 'easeInOut') {
    throw new Error('运镜缓动无效');
  }
  const targets = scope === 'stage' && !config.targets ? { background: false, figures: [] } : config.targets;
  const { background, figures } = (targets || {}) as Record<string, unknown>;
  if (typeof background !== 'boolean' || (figures !== 'all' && (!Array.isArray(figures) ||
      figures.length > 64 || figures.some((id) => typeof id !== 'string' || !id.trim() || id.length > 100)))) {
    throw new Error('运镜对象无效');
  }
  if (!Array.isArray(config.points) || config.points.length < 1 || config.points.length > 8) {
    throw new Error('运镜路径需要 1～8 段');
  }

  const points = config.points.map((input): CameraPoint => {
    if (!input || typeof input !== 'object') throw new Error('运镜路径无效');
    const p = (scope === 'stage' ? { height: 0.3, focus: 'point', target: '', ...input } : input) as CameraPoint;
    for (const [key, min, max] of [['zoom', 0.1, 10], ['x', -2, 3], ['y', -2, 3],
      ['duration', 0, 600000], ['height', 0, 1]] as const) {
      if (!Number.isFinite(p[key]) || p[key] < min || p[key] > max) {
        throw new Error('运镜参数超出范围：' + key);
      }
    }
    if ((p.focus !== 'point' && p.focus !== 'figure') || typeof p.target !== 'string' || p.target.length > 100 ||
        (p.focus === 'figure' && !p.target.trim())) throw new Error('请选择取景人物');
    const zoomX = p.zoomX ?? p.zoom;
    const zoomY = p.zoomY ?? p.zoom;
    const offsetX = p.offsetX ?? 0;
    const offsetY = p.offsetY ?? 0;
    if (![zoomX, zoomY, offsetX, offsetY].every(Number.isFinite) || zoomX < 0.1 || zoomX > 10 || zoomY < 0.1 || zoomY > 10 ||
        Math.abs(offsetX) > 100000 || Math.abs(offsetY) > 100000) throw new Error('X／Y 移动或缩放超出范围');
    const point: CameraPoint = {
      zoom: p.zoom, zoomX, zoomY, offsetX, offsetY, x: p.x, y: p.y,
      duration: Math.round(p.duration), focus: p.focus, target: p.target, height: p.height,
    };
    if (p.rotation !== undefined) {
      if (!Number.isFinite(p.rotation) || Math.abs(p.rotation) > 3600000) throw new Error('旋转角度超出范围');
      point.rotation = p.rotation;
    }
    const depth = p.depth;
    if (depth && typeof depth.id === 'string' && Number.isFinite(depth.bg) && Number.isFinite(depth.others)) {
      point.depth = {
        id: depth.id, bg: Math.min(30, Math.max(0, depth.bg)), others: Math.min(30, Math.max(0, depth.others)),
        ...(depth.all === true ? { all: true } : Array.isArray(depth.blurIds) ? { blurIds: depth.blurIds }
          : Array.isArray(depth.focusIds) ? { focusIds: depth.focusIds } : {}),
      };
    }
    if (p.objects !== undefined) {
      const objects = Object.entries(record(p.objects, '独立运镜对象无效'));
      if (objects.length > 128) throw new Error('独立运镜对象无效');
      point.objects = Object.fromEntries(objects.map(([id, adjustment]) => {
        if (!id.trim() || id.length > 100 || id === 'stage-main') throw new Error('独立对象 ID 无效');
        return [id, normalizeAdjustment(adjustment)];
      }));
    }
    return point;
  });
  if (scope === 'objects' && !background && Array.isArray(figures) && !figures.length &&
      !points.some((point) => Object.keys(point.objects ?? {}).length) && config.independent !== true) {
    throw new Error('请至少选择一个运镜对象');
  }
  if (points.reduce((total, point) => total + point.duration, 0) > 3600000) throw new Error('整段运镜最长 3600 秒');
  return {
    version: 1, scope, action,
    restoreAll: config.restoreAll === true,
    ease,
    targets: { background, figures: figures === 'all' ? 'all' : [...new Set<string>(figures)] },
    points,
    ...(config.independent === true ? { independent: true } : {}),
  };
}

function getCameraDuration(config: CameraConfig): number {
  if (config.action === 'capture') return 0;
  if (config.action === 'restore') return config.points[0].duration;
  return config.points.reduce((duration, point) => duration + point.duration, 0);
}

export function cameraGeometry(transform?: CameraAxes): CameraGeometry {
  const number = (value: number | undefined, fallback: number) => Number.isFinite(value) ? value! : fallback;
  return {
    ...(transform?.rotation !== undefined ? { rotation: number(transform.rotation, 0) } : {}),
    position: { x: number(transform?.position?.x, 0), y: number(transform?.position?.y, 0) },
    scale: { x: number(transform?.scale?.x, 1), y: number(transform?.scale?.y, 1) },
  };
}

export function cameraSameGeometry(first?: CameraAxes, second?: CameraAxes): boolean {
  const a = cameraGeometry(first);
  const b = cameraGeometry(second);
  return Math.abs((a.rotation || 0) - (b.rotation || 0)) < 0.000001 && (['position', 'scale'] as const).every((key) =>
    Math.abs(a[key].x - b[key].x) < 0.00001 && Math.abs(a[key].y - b[key].y) < 0.00001,
  );
}

export function cameraPoseGeometry(base: CameraGeometry, anchor: Point, pose: CameraPose, size: CameraSize): CameraGeometry {
  const zoomX = pose.zoomX ?? pose.zoom;
  const zoomY = pose.zoomY ?? pose.zoom;
  return {
    ...(base.rotation != null || pose.rotation ? { rotation: (base.rotation || 0) + (pose.rotation || 0) * Math.PI / 180 } : {}),
    position: {
      x: zoomX * (anchor.x + base.position.x - pose.x * size.width) + size.width / 2 - anchor.x + (pose.offsetX || 0),
      y: zoomY * (anchor.y + base.position.y - pose.y * size.height) + size.height / 2 - anchor.y + (pose.offsetY || 0),
    },
    scale: { x: base.scale.x * zoomX, y: base.scale.y * zoomY },
  };
}

function inverseGeometry(current: CameraGeometry, anchor: Point, pose: CameraPose, size: CameraSize): CameraGeometry {
  const zoomX = pose.zoomX ?? pose.zoom;
  const zoomY = pose.zoomY ?? pose.zoom;
  return {
    ...(current.rotation != null || pose.rotation ? { rotation: (current.rotation || 0) - (pose.rotation || 0) * Math.PI / 180 } : {}),
    position: {
      x: pose.x * size.width + (anchor.x + current.position.x - size.width / 2 - (pose.offsetX || 0)) / zoomX - anchor.x,
      y: pose.y * size.height + (anchor.y + current.position.y - size.height / 2 - (pose.offsetY || 0)) / zoomY - anchor.y,
    },
    scale: { x: current.scale.x / zoomX, y: current.scale.y / zoomY },
  };
}

export function cameraObjectPose(
  base: CameraGeometry, anchor: Point, pose: CameraPose, adjustment: CameraAdjustment | undefined, size: CameraSize,
): CameraFullPose {
  const a = normalizeAdjustment(adjustment);
  const zx = pose.zoomX ?? pose.zoom;
  const zy = pose.zoomY ?? pose.zoom;
  const zoomX = zx * a.scaleX;
  const zoomY = zy * a.scaleY;
  return {
    ...pose, ...(a.rotation != null ? { rotation: (pose.rotation || 0) + a.rotation } : {}),
    zoom: Math.sqrt(zoomX * zoomY), zoomX, zoomY,
    offsetX: (pose.offsetX || 0) + zx * a.offsetX + zx * (1 - a.scaleX) * (anchor.x + base.position.x - pose.x * size.width),
    offsetY: (pose.offsetY || 0) + zy * a.offsetY + zy * (1 - a.scaleY) * (anchor.y + base.position.y - pose.y * size.height),
  };
}

export function parseCameraPack(value: unknown): CameraPack {
  if (value == null || value === '') return { version: 1, entries: [] };
  const pack = (typeof value === 'string' ? JSON.parse(value) : value) as CameraPack | null;
  if (pack?.version !== 1 || !Array.isArray(pack.entries) || pack.entries.length > 128) {
    throw new Error('已保存的运镜构图无效');
  }
  const ids = new Set<string>();
  for (const entry of pack.entries) {
    if (!entry) throw new Error('已保存的运镜对象无效');
    const { target, source } = entry;
    if (typeof target !== 'string' || typeof source !== 'string' || ids.has(target) ||
        !entry.base || !entry.last || !entry.pose || !entry.anchor) throw new Error('已保存的运镜对象无效');
    ids.add(target);
    for (const geometry of [entry.base, entry.last]) {
      for (const key of ['position', 'scale'] as const) {
        for (const axis of ['x', 'y'] as const) {
          if (!Number.isFinite(geometry[key]?.[axis])) throw new Error('已保存的构图数值无效');
        }
      }
    }
    const { pose, anchor, groupPose } = entry;
    for (const axis of ['x', 'y'] as const) {
      if (!Number.isFinite(anchor[axis]) || !Number.isFinite(pose[axis])) throw new Error('已保存的镜头位置无效');
    }
    if (!Number.isFinite(pose.zoom) || pose.zoom <= 0) throw new Error('已保存的镜头倍率无效');
    for (const zoom of [pose.zoomX, pose.zoomY]) {
      if (zoom !== undefined && (!Number.isFinite(zoom) || zoom <= 0)) throw new Error('已保存的独立缩放无效');
    }
    for (const offset of [pose.offsetX, pose.offsetY]) {
      if (offset !== undefined && !Number.isFinite(offset)) throw new Error('已保存的轴向移动无效');
    }
    if (groupPose) {
      for (const key of ['zoom', 'zoomX', 'zoomY', 'x', 'y', 'offsetX', 'offsetY'] as const) {
        if (!Number.isFinite(groupPose[key])) throw new Error('已保存的联动参数无效');
      }
      if (groupPose.zoomX <= 0 || groupPose.zoomY <= 0) throw new Error('已保存的联动缩放无效');
      normalizeAdjustment(entry.adjustment);
    }
  }
  return cameraClone(pack);
}

export function cameraPointAdjustment(points: CameraPoint[], index: number, target: string): CameraAdjustment {
  for (let i = index; i >= 0; i--) {
    const adjustments = points[i].objects;
    if (adjustments && Object.prototype.hasOwnProperty.call(adjustments, target)) return normalizeAdjustment(adjustments[target]);
  }
  return normalizeAdjustment();
}

export function planCamera(
  value: unknown, objects: CameraObject[], size: CameraSize, savedPack?: unknown,
  resolveFocus?: (actor: CameraObject, baseline: CameraGeometry, height: number) => Point | undefined,
): CameraPlan {
  const config = normalizeCameraConfig(value);
  const pack = parseCameraPack(savedPack);
  const active = new Map(objects.map((object) => [object.target, object]));
  const edited = new Set(config.action === 'move' ? config.points.flatMap((point) => Object.keys(point.objects ?? {})) : []);
  const selected = objects.filter((object) => {
    if (config.action === 'restore' && config.restoreAll) {
      return pack.entries.some((entry) => entry.target === object.target && entry.source === object.source);
    }
    if (config.scope === 'stage') return object.target === 'stage-main' || edited.has(object.target);
    return edited.has(object.target) || (object.kind === 'background' ? config.targets.background :
      object.kind === 'figure' && (config.targets.figures === 'all' || config.targets.figures.includes(object.target)));
  });
  const baselineFor = (object: CameraObject) => {
    const old = pack.entries.find((entry) => entry.target === object.target && entry.source === object.source);
    const current = cameraGeometry(object.transform);
    if (config.action === 'capture' || !old) return current;
    if (cameraSameGeometry(current, old.last)) return cameraClone(old.base);
    const base = inverseGeometry(current, old.anchor, old.groupPose ?? old.pose, size);
    if (old.groupPose) {
      const adjustment = normalizeAdjustment(old.adjustment);
      if (adjustment.rotation) base.rotation = (base.rotation || 0) - adjustment.rotation * Math.PI / 180;
      base.position.x -= adjustment.offsetX;
      base.position.y -= adjustment.offsetY;
      base.scale.x /= adjustment.scaleX;
      base.scale.y /= adjustment.scaleY;
    }
    return base;
  };
  const baselines = new Map(objects.map((object) => [object.target, baselineFor(object)]));
  const poses = config.points.map((point): CameraFullPose => {
    const { x, y, zoom, zoomX, zoomY, offsetX, offsetY, rotation } = point;
    const pose = { ...(rotation !== undefined ? { rotation } : {}), zoom, zoomX, zoomY, offsetX, offsetY };
    const actor = point.focus === 'figure' ? active.get(point.target) : undefined;
    const baseline = actor && baselines.get(actor.target);
    if (!actor || !baseline) return { ...pose, x, y };
    const focus = resolveFocus?.(actor, baseline, point.height);
    return {
      ...pose,
      x: (focus?.x ?? (actor.anchor.x + baseline.position.x)) / size.width,
      y: focus ? focus.y / size.height : y,
    };
  });

  const duration = getCameraDuration(config);
  let nextEntries = pack.entries.filter((entry) => active.get(entry.target)?.source === entry.source);
  const tracks = selected.map((object): CameraTrack => {
    const { target, kind, source, anchor } = object;
    const base = baselines.get(target)!;
    const start = cameraGeometry(object.transform);
    const groupPoses = config.scope === 'stage' && kind !== 'stage' ? poses.map(() => identityPose) : poses;
    const objectPoses = groupPoses.map((pose, index) => kind === 'stage' ? pose :
      cameraObjectPose(base, anchor, pose, cameraPointAdjustment(config.points, index, target), size));
    const frames: CameraFrame[] = [{ ...cameraClone(start), duration: 0 }];
    if (config.action === 'move') {
      config.points.forEach((point, index) => {
        frames.push({ ...cameraPoseGeometry(base, anchor, objectPoses[index], size), duration: point.duration });
      });
    } else {
      frames.push({ ...cameraClone(config.action === 'restore' ? base : start), duration });
    }
    const last = cameraGeometry(frames[frames.length - 1]);
    nextEntries = nextEntries.filter((entry) => entry.target !== target);
    if (config.action !== 'restore') {
      nextEntries.push({
        target, source, base: cameraClone(base), anchor: cameraClone(anchor), last: cameraClone(last),
        pose: config.action === 'capture' ? { zoom: 1, x: 0.5, y: 0.5 } : objectPoses[objectPoses.length - 1],
        ...(config.action === 'move' && kind !== 'stage' ? {
          groupPose: groupPoses[groupPoses.length - 1],
          adjustment: cameraPointAdjustment(config.points, config.points.length - 1, target),
        } : {}),
      });
    }
    const rotates = frames.some((frame) => (frame.rotation || 0) !== (base.rotation || 0));
    if (rotates) last.rotation ??= 0;
    return { target, kind, source, anchor: cameraClone(anchor), base, start, frames, last, poses: objectPoses, rotates };
  });
  if (nextEntries.length > 128) throw new Error('运镜对象超过 128 个');
  const depth = config.action === 'capture' ? pack.depth : config.action === 'move' ? config.points.at(-1)?.depth : undefined;
  return {
    config, duration, tracks, pack: { version: 1, entries: nextEntries, ...(depth ? { depth } : {}) }, poses, size,
    previousDepth: pack.depth,
    hasDepth: Boolean(pack.depth) || config.points.some((point) => point.depth),
  };
}

export function easeCamera(t: number, ease: CameraEase): number {
  if (ease === 'easeIn') return t * t;
  if (ease === 'easeOut') return 1 - (1 - t) * (1 - t);
  if (ease === 'easeInOut') return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}

export function sampleCameraTrack(frames: CameraFrame[], time: number, ease: CameraEase): CameraGeometry {
  let previous = frames[0];
  let elapsed = 0;
  for (let index = 1; index < frames.length; index++) {
    const frame = frames[index];
    if (frame.duration > 0 && time < elapsed + frame.duration) {
      const t = easeCamera(Math.max(0, (time - elapsed) / frame.duration), ease);
      const mix = (a: number, b: number) => a + (b - a) * t;
      return {
        ...(previous.rotation != null || frame.rotation != null ? { rotation: mix(previous.rotation || 0, frame.rotation || 0) } : {}),
        position: { x: mix(previous.position.x, frame.position.x), y: mix(previous.position.y, frame.position.y) },
        scale: { x: mix(previous.scale.x, frame.scale.x), y: mix(previous.scale.y, frame.scale.y) },
      };
    }
    elapsed += frame.duration;
    previous = frame;
  }
  return cameraGeometry(previous);
}
