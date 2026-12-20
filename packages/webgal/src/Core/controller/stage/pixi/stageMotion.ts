import { Container, Matrix, type Application, type Transform } from 'pixi.js';
import type { GltfCharacterRuntime } from '@/Core/Modules/gltf/gltfCharacter';
import type PixiStage from './PixiController';
import { poseMix, startPose } from './stageFigurePose';
import { assetSetter, fileType } from '@/Core/util/gameAssetsAccess/assetSetter';
import type { FigureWalk, FigurePose, PoseTarget } from '@/Core/Modules/stage/stageInterface';
import type { IScene } from '@/Core/controller/scene/sceneInterface';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { WebGAL } from '@/Core/WebGAL';
import { bfxPickFigure } from './stageLive2dPalettePick';
import { StageWind } from './stageWind';
import {
  hasLive2dPaletteAnimation, refreshLive2dPalette, startLive2dColor, type Live2dColor,
} from './stageLive2dPalette';

const handheldKey = '__BFX_setHandheld';
export const handheldDefaults = {
  enabled: true, strength: 24, period: 6, horizontal: 70, vertical: 55, roll: 12, cover: 1, fade: 650,
};
type Handheld = typeof handheldDefaults;
interface HandheldState {
  previous: Handheld;
  to: Handheld;
  start: number;
  phase: number;
  session?: number;
}
type WalkArgs = [amp: number, rate: number, x?: number, y?: number, side?: number];

function exportTime() {
  const value = (globalThis as typeof globalThis & { __exportCurrentSimulationMs?: number }).__exportCurrentSimulationMs;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function motionTime() { return exportTime() ?? performance.now(); }

export function readHandheld(input: unknown): Handheld {
  const value = typeof input === 'string' ? JSON.parse(input) : input;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('需要 JSON 对象');
  const out = { ...handheldDefaults, enabled: value.enabled !== false };
  for (const key of Object.keys(handheldDefaults) as (keyof Handheld)[]) {
    if (key === 'enabled') continue;
    const number = Number(value[key] ?? handheldDefaults[key]);
    const limit = key === 'period' ? 18 : key === 'fade' ? 5000 : key === 'cover' ? 6 : 100;
    if (Number.isFinite(number)) out[key] = Math.max(key === 'period' ? .5 : 0, Math.min(limit * 10, number));
  }
  return out;
}

export function sampleHandheld(state: HandheldState, now: number) {
  const dt = Math.max(0, now - state.start);
  const u = state.to.fade ? Math.min(1, dt / state.to.fade) : 1;
  const mix = u * u * (3 - 2 * u);
  const out = { ...state.to, phase: state.phase + dt / 1000 / state.to.period * 2 * Math.PI };
  for (const key of Object.keys(state.to) as (keyof Handheld)[]) {
    if (key !== 'enabled') out[key] = state.previous[key] + (out[key] - state.previous[key]) * mix;
  }
  return out;
}

function wave(phase: number, seed: number) {
  return .57 * Math.sin(phase + seed) + .28 * Math.sin(.611 * phase + 1.9 * seed) + .15 * Math.sin(1.463 * phase - .7 * seed);
}

function walkPhase(walk: FigureWalk, now: number) {
  const start = walk.session === performance.timeOrigin || exportTime() !== undefined ? walk.start : 0;
  return walk.phase + Math.max(0, now - start) * walk.rate / 1000;
}

export function sampleWalk(walk: FigureWalk, now: number) {
  const phase = walkPhase(walk, now);
  const odd = Math.floor(phase) % 2;
  const u = phase % 1;
  const ramp = u < .5 ? u * 2 : (1 - u) * 2;
  const ease = ramp <= .5 ? (2 * ramp) ** 2 / 2 : (2 - (2 * (1 - ramp)) ** 2) / 2;
  const t = walk.side === undefined ? (1 - Math.cos(2 * Math.PI * u)) / 2 : ease;
  return {
    up: walk.amp * t * (walk.side !== undefined && odd ? .875 : 1),
    dx: (walk.side || 0) * t * (odd ? -1 : 1),
    sx: 1 + walk.x * t / 100,
    sy: 1 + walk.y * t / 100,
  };
}
const colorKeys = ['hairColor', 'irisColor'] as const;
type FigureColors = Partial<Record<(typeof colorKeys)[number], Live2dColor>>;
type FigureMotion = FigureColors & { bfxPose?: FigurePose | null; bfxWalk?: FigureWalk | null };
type ColorArgs = Partial<Record<(typeof colorKeys)[number], string | null>>;
type FigurePreviewValues = ColorArgs & { bfxPose?: { to: PoseTarget }; bfxWalk?: WalkArgs | 'inherit' | null; colorDuration?: number };

function readColor(value: string | null, channel: typeof colorKeys[number]) {
  if (!value) return null;
  const color = channel === 'hairColor' ? value.split('@')[0] : value;
  return /^#[\da-f]{6}$/i.test(color) || /^grad(?:,\d+(?:\.\d+)?)?(?:,#[\da-f]{6}){2,5}$/i.test(color) ? value : null;
}

type WalkSample = ReturnType<typeof sampleWalk>;
type WalkTransform = { update: Transform['updateTransform']; sample: WalkSample };

function startWalk([amp, rate, x = 0, y = 0, side]: WalkArgs, now: number, prior?: FigureWalk | null): FigureWalk {
  return { amp, rate, x, y, side, start: now, session: performance.timeOrigin, phase: prior ? walkPhase(prior, now) % 2 : 0 };
}

function moveMatrix(matrix: Matrix, pivot: { x: number; y: number }, step: WalkSample, parent: Matrix) {
  const { up, dx, sx, sy } = step;
  matrix.tx += matrix.a * (1 - sx) * pivot.x + matrix.c * (1 - sy) * pivot.y + parent.a * dx - parent.c * up;
  matrix.ty += matrix.b * (1 - sx) * pivot.x + matrix.d * (1 - sy) * pivot.y + parent.b * dx - parent.d * up;
  matrix.a *= sx;
  matrix.b *= sx;
  matrix.c *= sy;
  matrix.d *= sy;
  return matrix;
}

export class StageMotion {
  private readonly figureBaselines = new WeakMap<IScene, Map<number, { key: string; meta: FigureMotion }>>();
  private figureDraft?: {
    owner: unknown; key: string; line: number; base?: FigureMotion; wanted?: FigurePreviewValues;
    values: FigureColors & { bfxPose?: FigurePose; bfxWalk?: FigureWalk | 'inherit' | null };
  };
  private readonly exitMotion = new WeakMap<Container, FigureMotion>();
  private readonly layer = new Container();
  public readonly wind: StageWind;
  private readonly walkTransforms = new WeakMap<Container, WalkTransform>();
  private saved?: { raw: string; state: HandheldState };
  private cameraDraft?: { owner: unknown; state: HandheldState };
  private handheldApplied = false;

  public constructor(private readonly stage: PixiStage, app: Application) {
    const { mainStageContainer, stageWidth, stageHeight } = stage;
    this.layer.pivot.set(stageWidth / 2, stageHeight / 2);
    this.layer.position.copyFrom(this.layer.pivot);
    app.stage.addChild(this.layer);
    this.layer.addChild(mainStageContainer);
    this.wind = new StageWind(stage, this.layer);
    Object.assign(window, { BeifengSceneMotionPreview: this });
  }

  private camera(withPreview = true) {
    if (withPreview && this.cameraDraft) return this.cameraDraft.state;
    const raw = stageStateManager.getCalculationStageState().GameVar[handheldKey];
    if (typeof raw !== 'string' || !raw) return undefined;
    if (this.saved?.raw !== raw) {
      const state = JSON.parse(raw) as HandheldState;
      if (state.session !== performance.timeOrigin && exportTime() === undefined) {
        state.start = performance.now() - state.to.fade;
        state.previous = state.to;
      }
      this.saved = { raw, state };
    }
    return this.saved.state;
  }

  private handheldTransition(to: Handheld, now: number): HandheldState {
    const prior = this.camera(false);
    const previous = prior ? sampleHandheld(prior, now) : { ...to, strength: 0, cover: 0, phase: 0 };
    if (!to.enabled) to = { ...(prior?.to ?? to), enabled: false, strength: 0, cover: 0, fade: to.fade };
    return { previous, to, start: now, phase: previous.phase };
  }

  public setHandheld(input: unknown, historical: boolean) {
    const to = readHandheld(input);
    const authoredTime = input && typeof input === 'object' && '__at' in input ? input.__at : undefined;
    const offline = exportTime();
    const now = offline !== undefined && typeof authoredTime === 'number' && Number.isFinite(authoredTime)
      ? authoredTime : motionTime();
    const state = this.handheldTransition(to, now);
    if (historical && offline === undefined) state.start -= to.fade;
    stageStateManager.setStageVar({ key: handheldKey, value: JSON.stringify({ ...state, session: performance.timeOrigin }) });
    this.stage.requestLightingRender();
  }

  public setWind(input: unknown, historical: boolean) {
    this.wind.setWind(input, historical);
  }

  // Same-origin Terre dialogs share this interface with the original Beifeng engine.
  public set(owner: unknown, kind: string, input: unknown, replay = false) {
    if (kind === 'setWind') {
      this.cameraDraft = undefined;
      this.wind.set(owner, input, replay);
      return;
    }
    if (kind !== 'setHandheld') return;
    this.wind.clearDraft();
    const now = motionTime();
    const state = this.handheldTransition(readHandheld(input), now);
    if (!replay) {
      state.previous = state.to;
      if (this.cameraDraft && this.cameraDraft.owner === owner) {
        state.phase = sampleHandheld(this.cameraDraft.state, now).phase;
      }
    }
    this.cameraDraft = { owner, state };
    this.stage.requestLightingRender();
  }

  public figurePresent(key: string, file?: string) {
    const object = this.stage.getStageObjByKey(key);
    return Boolean(object?.pixiContainer?.children.length
      && (!file || object.sourceUrl === file || object.sourceUrl === assetSetter(file, fileType.figure) || object.sourceUrl.endsWith('/' + file)));
  }

  public pickParts(key: string, file: string) {
    const object = this.stage.getStageObjByKey(key);
    if (!object || !this.figurePresent(key, file)) throw new Error('请等当前立绘在预览中显示后再选块。');
    if (object.sourceType !== 'live2d') throw new Error('选块染色仅适用于 Live2D 立绘。');
    return bfxPickFigure(this.stage, object);
  }

  public poseData(key: string) {
    const object = this.stage.getStageObjByKey(key);
    if (object?.gltfRuntime) return object.gltfRuntime.poseData();
    const sprite = object?.pixiContainer?.children[0];
    if (object?.sourceType !== 'live2d' || !sprite) return null;
    return this.wind.live2dBinding(sprite, key, object.sourceExt === 'json')?.getPose().data ?? null;
  }

  public applyPose(key: string, raw: string | null,
    show: boolean, exists: boolean, poseAt: number | null) {
    const old = stageStateManager.getCalculationStageState().figureMetaData[key]?.bfxPose;
    if (raw === null && (!old || show)) return;
    let next: FigurePose | null = null;
    if (show && raw && raw !== 'off') {
      const target = JSON.parse(decodeURIComponent(raw)) as PoseTarget | null;
      if (target) next = startPose(target, exists ? old : undefined,
        exportTime() !== undefined ? poseAt ?? motionTime() : motionTime());
    }
    stageStateManager.setFigureMetaData([key, 'bfxPose', next, false]);
    this.stage.requestLightingRender();
  }

  public pose(key: string) {
    return this.figureDraft?.key === key && this.figureDraft.values.bfxPose ? this.figureDraft.values.bfxPose
      : stageStateManager.getCalculationStageState().figureMetaData[key]?.bfxPose;
  }

  public updateCharacterPose(key: string, runtime: GltfCharacterRuntime) {
    const pose = this.pose(key);
    return runtime.setPose(pose, pose ? poseMix(pose, motionTime()) : 1);
  }

  public rememberFigure(scene: IScene, key: string, line: number, exists: boolean) {
    let lines = this.figureBaselines.get(scene);
    if (!lines) this.figureBaselines.set(scene, lines = new Map());
    const current = stageStateManager.getCalculationStageState().figureMetaData[key];
    const meta = exists ? { bfxWalk: current?.bfxWalk, bfxPose: current?.bfxPose,
      hairColor: current?.hairColor, irisColor: current?.irisColor } : {};
    lines.set(line, { key, meta });
    if (this.figureDraft?.key === key && this.figureDraft.line === line) this.figureDraft.base = meta;
  }

  public figure(owner: unknown, key: string, line: number, values: FigurePreviewValues) {
    const now = motionTime();
    const prior = this.figureDraft && this.figureDraft.owner === owner && this.figureDraft.key === key ? this.figureDraft : undefined;
    const entry = this.figureBaselines.get(WebGAL.sceneManager.sceneData.currentScene)?.get(line);
    const base = entry?.key === key ? entry.meta : prior?.base;
    const meta = stageStateManager.getCalculationStageState().figureMetaData[key];
    const draft: NonNullable<StageMotion['figureDraft']> = { owner, key, line, base, values: {} };
    if (values.bfxPose) {
      draft.values.bfxPose = values.bfxPose.to.ms
        ? { to: values.bfxPose.to, from: (base ?? meta)?.bfxPose?.to, start: now, session: performance.timeOrigin }
        : values.bfxPose;
    }
    if ('bfxWalk' in values) {
      const previous = prior?.values.bfxWalk || meta?.bfxWalk;
      draft.values.bfxWalk = Array.isArray(values.bfxWalk)
        ? startWalk(values.bfxWalk, now, previous === 'inherit' ? null : previous) : values.bfxWalk;
    }
    if ('colorDuration' in values) draft.wanted = values;
    for (const channel of colorKeys) {
      if (!(channel in values)) continue;
      const value = values[channel];
      const duration = values.colorDuration;
      if (!duration || value === 'inherit') draft.values[channel] = value;
      else if (prior?.wanted && prior.wanted[channel] === value && prior.wanted.colorDuration === duration) {
        draft.values[channel] = prior.values[channel];
      } else {
        const from = prior?.wanted && prior.wanted[channel] !== value && prior.values[channel] !== 'inherit'
          ? prior.values[channel] : (base ?? meta)?.[channel];
        draft.values[channel] = startLive2dColor(from, value ?? null, duration, now);
      }
    }
    this.figureDraft = draft;
    this.stage.requestLightingRender();
  }

  public clear(owner: unknown) {
    let changed = this.wind.clear(owner);
    if (this.figureDraft && this.figureDraft.owner === owner) { this.figureDraft = undefined; changed = true; }
    if (this.cameraDraft && this.cameraDraft.owner === owner) { this.cameraDraft = undefined; changed = true; }
    if (changed) this.stage.requestLightingRender();
  }

  public applyWalk(id: string, raw: string | null, show: boolean, exists: boolean, walkAt: number | null) {
    const old = stageStateManager.getCalculationStageState().figureMetaData[id]?.bfxWalk;
    const keep = show && exists;
    if ((keep && raw === 'inherit') || ((raw === null || !show) && (!old || keep))) return;
    let next: FigureWalk | null = null;
    if (show && raw !== null && raw !== 'off') {
      const [amp, rate, x = 0, y = 0, side] = raw.split(',').map(Number);
      if ([amp, rate, x, y].every(Number.isFinite) && (side === undefined ? amp >= 0 : Number.isFinite(side))
        && rate > 0 && x > -100 && y > -100) {
        const now = exportTime() !== undefined ? walkAt ?? motionTime() : motionTime();
        next = startWalk([amp, rate, x, y, side], now, keep ? old : undefined);
      }
    }
    stageStateManager.setFigureMetaData([id, 'bfxWalk', next, false]);
    this.stage.requestLightingRender();
  }

  public rememberExitMotion(id: string) {
    const meta = stageStateManager.getCalculationStageState().figureMetaData[id];
    const current = this.stage.getStageObjByKey(id);
    if (current?.pixiContainer && meta) this.exitMotion.set(current.pixiContainer, { ...meta });
  }

  public applyColors(
    id: string, values: ColorArgs,
    show: boolean, exists: boolean, duration: number, colorAt: number | null,
  ) {
    const meta = stageStateManager.getCalculationStageState().figureMetaData[id];
    const keep = show && exists;
    let changed = false;
    for (const channel of colorKeys) {
      const value = values[channel];
      if ((keep && value === 'inherit') || ((value == null || !show) && (!meta?.[channel] || keep))) continue;
      const next = show ? readColor(value ?? null, channel) : null;
      const now = exportTime() === undefined ? motionTime() : colorAt ?? motionTime();
      const color = show && value != null && duration > 0
        ? startLive2dColor(keep ? meta?.[channel] : null, next, duration, now) : next;
      stageStateManager.setFigureMetaData([id, channel, color, false]);
      changed = true;
    }
    if (changed) this.stage.requestLightingRender();
  }

  private colors(key: string) {
    const meta = stageStateManager.getCalculationStageState().figureMetaData[key];
    const draft = this.figureDraft;
    if (draft?.key !== key) return meta;
    const colors = { ...meta };
    for (const channel of colorKeys) {
      if (!(channel in draft.values)) continue;
      const value = draft.values[channel];
      colors[channel] = value === 'inherit' ? (draft.base ?? meta)?.[channel] : value;
    }
    return colors;
  }

  private walk(key: string) {
    const walk = stageStateManager.getCalculationStageState().figureMetaData[key]?.bfxWalk;
    const draft = this.figureDraft;
    if (draft?.key !== key || !('bfxWalk' in draft.values)) return walk;
    return draft.values.bfxWalk === 'inherit' ? draft.base ? draft.base.bfxWalk : walk : draft.values.bfxWalk;
  }

  public hasAnimation() {
    const camera = this.camera();
    const now = motionTime();
    return Boolean(camera && (camera.to.strength > 0 || now < camera.start + camera.to.fade)
      || this.wind.hasAnimation(now)
      || this.stage.figureObjects.some(object => {
        if (!object.isExiting) return this.walk(object.key) || hasLive2dPaletteAnimation(this.colors(object.key), now);
        const exit = object.pixiContainer && this.exitMotion.get(object.pixiContainer);
        return exit && (exit.bfxWalk || hasLive2dPaletteAnimation(exit, now));
      }));
  }

  public refresh() {
    const now = motionTime();
    const camera = this.camera();
    if (camera && (camera.to.strength > 0 || now < camera.start + camera.to.fade)) {
      const c = sampleHandheld(camera, now);
      const { stageWidth: w, stageHeight: h } = this.stage;
      const gain = c.strength / 100;
      this.layer.position.set(w / 2 + w * .014 * gain * c.horizontal / 100 * wave(c.phase, 1.2),
        h / 2 + h * .017 * gain * c.vertical / 100 * wave(c.phase * .83, 3.1));
      this.layer.rotation = .022 * gain * c.roll / 100 * wave(c.phase * .74, .6);
      this.layer.scale.set(1 + c.cover / 100 * gain);
      this.handheldApplied = true;
    } else if (this.handheldApplied) {
      this.layer.position.copyFrom(this.layer.pivot);
      this.layer.scale.set(1);
      this.layer.rotation = 0;
      this.handheldApplied = false;
    }
    this.wind.refresh(now);
    for (const object of this.stage.figureObjects) {
      const container = object.pixiContainer;
      if (!container || container.destroyed) continue;
      const sprite = container.children[0];
      const exit = object.isExiting && this.exitMotion.get(container);
      if (sprite) {
        if (object.sourceType === 'live2d') {
          const pose = exit ? exit.bfxPose : this.pose(object.key);
          const palette = exit || this.colors(object.key);
          for (const child of container.children) {
            refreshLive2dPalette(child, palette, now);
            const binding = this.wind.live2dBinding(child, object.key, object.sourceExt === 'json', !!pose);
            const rig = pose ? binding?.getPose() : binding?.pose;
            if (!rig) continue;
            rig.state = pose;
          }
        }
      }
      const step = object.isExiting ? exit && exit.bfxWalk : this.walk(object.key);
      const animated = this.walkTransforms.get(container);
      const transform = container.transform;
      if (step) {
        const sample = sampleWalk(step, now);
        if (animated) animated.sample = sample;
        else {
          const state = { update: transform.updateTransform, sample };
          this.walkTransforms.set(container, state);
          transform.updateTransform = function (parent) {
            this._parentID = -1;
            state.update.call(this, parent);
            moveMatrix(this.worldTransform, this.pivot, state.sample, parent.worldTransform);
          };
        }
      } else if (animated) {
        transform.updateTransform = animated.update;
        transform._parentID = -1;
        this.walkTransforms.delete(container);
      }
    }
  }

  public walkSample(container: Container) { return this.walkTransforms.get(container)?.sample; }

  public walkLocalMatrix(container: Container, matrix: Matrix) {
    const step = this.walkSample(container);
    return step ? moveMatrix(matrix.clone(), container.pivot, step, Matrix.IDENTITY) : matrix;
  }
}
