import type { FigurePose, PoseTarget } from '@/Core/Modules/stage/stageInterface';
import type { CubismInternalModel, Rig } from './stageWindLive2D';

export function startPose(to: PoseTarget, previous: FigurePose | null | undefined, start: number): FigurePose {
  return { to, from: to.ms && previous?.to || null, start, session: performance.timeOrigin };
}

export function poseMix(pose: FigurePose, now: number) {
  const offline = (globalThis as { __exportCurrentSimulationMs?: number }).__exportCurrentSimulationMs;
  if (!pose.to.ms || pose.start === undefined || (pose.session !== performance.timeOrigin && !Number.isFinite(offline))) return 1;
  const t = Math.min(1, Math.max(0, (now - pose.start) / pose.to.ms));
  return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
}

type Label = { Id: string; Name: string };
type LegacyParts = {
  _$F2: { _$p2(): { id: string } }[];
  _$C2(i: number): { _$IP: number };
};

function indexParts(inner: CubismInternalModel, rig: Rig) {
  const groups = new Map<string, number[]>();
  function add(id: string, i: number) {
    const group = groups.get(id);
    if (group) group.push(i);
    else groups.set(id, [i]);
  }
  if ('getModelContext' in inner.coreModel) {
    // Cubism 2 stores the owning part on the draw context, not the drawable id.
    const context = inner.coreModel.getModelContext() as unknown as LegacyParts;
    for (let i = 0; i < rig.meshCount; i++) add(context._$F2[context._$C2(i)._$IP]._$p2().id, i);
  } else {
    const { parts } = inner.coreModel.getModel();
    const parents = (parts as typeof parts & { parentIndices: Int16Array }).parentIndices;
    for (let i = 0; i < rig.meshCount; i++) {
      for (let p = rig.parts?.[i] ?? -1; p >= 0; p = parents?.[p] ?? -1) add(parts.ids[p], i);
    }
  }
  return groups;
}

export class Live2DPose {
  private readonly byId = new Map<string, number>();
  private readonly groups: Map<string, number[]>;
  private buffers?: Map<number, Float32Array>;
  private moved?: Map<number, Float32Array>;
  public readonly data;
  public state?: FigurePose | null;
  public mix = 1;

  public constructor(inner: CubismInternalModel, private readonly rig: Rig) {
    const settings = inner.settings as typeof inner.settings & { bfxParameters?: Label[]; bfxParts?: Label[] };
    const names = new Map(settings.bfxParameters?.map(p => [p.Id, p.Name]));
    const labels = new Map(settings.bfxParts?.map(p => [p.Id, p.Name]));
    this.groups = indexParts(inner, rig);
    const params = Array.from({ length: rig.parameterCount }, (_, i) => {
      const id = String(rig.ids[i]);
      this.byId.set(id, i);
      return { id, name: names.get(id) || id, min: rig.min(i), max: rig.max(i), i, value: rig.get(i) };
    });
    const parts = Array.from(this.groups.keys(), id => ({ id, name: labels.get(id) || id }));
    this.data = { params, parts };
  }

  public applyParameters() {
    if (!this.state) return;
    const { from, to } = this.state;
    const offline = (globalThis as { __exportCurrentSimulationMs?: number }).__exportCurrentSimulationMs;
    const t = this.mix = poseMix(this.state, typeof offline === 'number' && Number.isFinite(offline) ? offline : performance.now());
    for (const id in t < 1 && from ? { ...from.p, ...to.p } : to.p) {
      const i = this.byId.get(id);
      if (i === undefined) continue;
      const base = this.rig.get(i);
      this.rig.set(i, (from?.p?.[id] ?? base) * (1 - t) + (to.p?.[id] ?? base) * t);
    }
  }

  public moveParts() {
    if (!this.state) return;
    const rig = this.rig;
    const t = this.mix;
    const from = t < 1 ? this.state.from?.d : undefined;
    const to = this.state.to.d;
    for (const id in from ? { ...from, ...to } : to) {
      const indices = this.groups.get(id);
      if (!indices) continue;
      const a = from?.[id], b = to?.[id], unit = rig.height * .01;
      const dx = ((a?.[0] || 0) * (1 - t) + (b?.[0] || 0) * t) * unit;
      const dy = ((a?.[1] || 0) * (1 - t) + (b?.[1] || 0) * t) * unit * (rig.old ? 1 : -1);
      if (!dx && !dy) continue;
      const pin = (b || a)[2];
      let lo = Infinity, hi = -Infinity;
      if (pin) for (const i of indices) {
        const v = rig.points(i);
        for (let j = 1; j < v.length; j += 2) {
          lo = Math.min(lo, v[j]);
          hi = Math.max(hi, v[j]);
        }
      }
      for (const i of indices) {
        const v = rig.points(i);
        // Parent and child offsets can target the same mesh. Save its original vertices only once.
        this.moved ??= new Map();
        this.buffers ??= new Map();
        if (!this.moved.has(i)) {
          if (!this.buffers.has(i)) this.buffers.set(i, new Float32Array(v.length));
          this.buffers.get(i)!.set(v);
          this.moved.set(i, this.buffers.get(i)!);
        }
        for (let j = 0; j < v.length; j += 2) {
          const u = pin && hi > lo ? Math.min(1, (rig.old ? v[j + 1] - lo : hi - v[j + 1]) / (hi - lo) * 1.3) : 1;
          const k = u * u * (3 - 2 * u);
          v[j] += dx * k;
          v[j + 1] += dy * k;
        }
      }
    }
  }

  public restore() {
    if (!this.moved) return;
    for (const [i, original] of this.moved) this.rig.points(i).set(original);
    this.moved.clear();
  }
}
