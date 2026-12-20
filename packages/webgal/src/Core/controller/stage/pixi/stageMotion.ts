import { Container, Matrix, type Application, type Transform } from 'pixi.js';
import type { GltfCharacterRuntime } from '@/Core/Modules/gltf/gltfCharacter';
import type PixiStage from './PixiController';
import { poseMix, startPose } from './stageFigurePose';
import { assetSetter, fileType } from '@/Core/util/gameAssetsAccess/assetSetter';
import { cameraPreview } from '@/Core/util/syncWithEditor/runtime/cameraPreview';
import type { FigureWalk, FigurePose, PoseTarget } from '@/Core/Modules/stage/stageInterface';
import type { IScene } from '@/Core/controller/scene/sceneInterface';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { WebGAL } from '@/Core/WebGAL';
import { poseData, type CubismInternalModel } from './stageWindLive2D';
import { bfxPickFigure } from './stageLive2dPalettePick';
import { StageWind, motionState, sampleMotion, previewMotion, clearMotion, exportTime, motionTime } from './stageWind';
import {
  refreshLive2dPalette, startLive2dColor, type Live2dColor,
} from './stageLive2dPalette';

type WalkArgs = [amp: number, rate: number, x?: number, y?: number, side?: number];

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
type WalkTransform = Transform & { bfxOriginal?: Transform['updateTransform']; bfxStep?: WalkSample };

function startWalk([amp, rate, x, y, side]: WalkArgs, now: number, prior?: FigureWalk | null): FigureWalk {
  return { amp, rate, x: x!, y: y!, side, start: now, session: performance.timeOrigin, phase: prior ? walkPhase(prior, now) % 2 : 0 };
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
  private readonly layer = new Container();
  public readonly wind: StageWind;

  public constructor(private readonly stage: PixiStage, app: Application) {
    const { mainStageContainer, stageWidth, stageHeight } = stage;
    this.layer.pivot.set(stageWidth / 2, stageHeight / 2);
    this.layer.position.copyFrom(this.layer.pivot);
    app.stage.addChild(this.layer);
    this.layer.addChild(mainStageContainer);
    this.wind = new StageWind(stage, this.layer);
    let activeLastDraw = false;
    const update = this.layer.updateTransform;
    this.layer.updateTransform = () => {
      const now = motionTime();
      const camera = motionState('setHandheld');
      const active = Boolean(camera && (camera.to.strength > 0 || now < camera.start + camera.to.fade)
        || this.wind.hasAnimation(now));
      if (activeLastDraw && !active) stage.updateTickerStatus();
      activeLastDraw = active;
      this.refresh(now, camera);
      cameraPreview.drawDepth(stage);
      update.call(this.layer);
    };
    Object.assign(window, { BeifengSceneMotionPreview: {
      set: previewMotion, figure: this.figure.bind(this), figurePresent: this.figurePresent.bind(this),
      poseData: this.poseData.bind(this), pickParts: this.pickParts.bind(this), clear: this.clear.bind(this),
    } });
  }

  public figurePresent(key: string, file?: string) {
    const object = this.stage.getStageObjByKey(key);
    return Boolean(object?.pixiContainer?.children.length
      && (!file || object.sourceUrl === file || object.sourceUrl?.endsWith('/' + file)
        || (/config\.json\+/i.test(file) && object.sourceUrl === assetSetter(file, fileType.figure))));
  }

  public pickParts(key: string, file: string) {
    const object = this.stage.getStageObjByKey(key);
    if (!object || !this.figurePresent(key, file)) throw new Error('请等当前立绘在预览中显示后再选块。');
    return bfxPickFigure(this.stage, object);
  }

  public poseData(key: string) {
    const object = this.stage.getStageObjByKey(key);
    if (object?.gltfRuntime) return object.gltfRuntime.poseData();
    const sprite = object?.pixiContainer?.children[0] as { internalModel?: CubismInternalModel } | undefined;
    return sprite?.internalModel?.coreModel ? poseData(sprite.internalModel).data : null;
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
    this.stage.updateTickerStatus();
    this.stage.requestRender();
  }

  private figureMeta(object: { key: string; isExiting?: boolean; bfxExitMeta?: FigureMotion }) {
    const exit = object.isExiting && object.bfxExitMeta;
    const meta: FigureMotion = exit || stageStateManager.getCalculationStageState().figureMetaData[object.key] || {};
    const draft = this.figureDraft;
    if (draft?.key !== object.key) return meta;
    const visual = { ...meta };
    for (const [key, value] of Object.entries(draft.values)) {
      Object.assign(visual, { [key]: value === 'inherit' ? (draft.base ?? meta)[key as keyof FigureMotion] : value });
    }
    return visual;
  }

  public updateCharacterPose(object: { key: string; isExiting?: boolean }, runtime: GltfCharacterRuntime) {
    const pose = this.figureMeta(object).bfxPose;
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
    this.stage.updateTickerStatus();
    this.stage.requestRender();
  }

  public clear(owner: unknown) {
    if (this.figureDraft && this.figureDraft.owner === owner) {
      this.figureDraft = undefined;
      this.stage.updateTickerStatus();
      this.stage.requestRender();
    }
    clearMotion(owner);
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
    this.stage.updateTickerStatus();
    this.stage.requestRender();
  }

  public rememberExitMotion(id: string) {
    const meta = stageStateManager.getCalculationStageState().figureMetaData[id];
    const current = this.stage.getStageObjByKey(id);
    if (current?.pixiContainer && meta) Object.assign(current, { bfxExitMeta: { ...meta } });
  }

  public applyColors(
    id: string, values: ColorArgs,
    show: boolean, exists: boolean, duration: number, colorAt: number | null,
  ) {
    const meta = stageStateManager.getCalculationStageState().figureMetaData[id];
    const keep = show && exists;
    for (const channel of colorKeys) {
      const value = values[channel];
      if ((keep && value === 'inherit') || ((value == null || !show) && (!meta?.[channel] || keep))) continue;
      const next = show ? readColor(value ?? null, channel) : null;
      const now = exportTime() === undefined ? motionTime() : colorAt ?? motionTime();
      const color = show && value != null && duration > 0
        ? startLive2dColor(keep ? meta?.[channel] : null, next, duration, now) : next;
      stageStateManager.setFigureMetaData([id, channel, color, false]);
    }
  }

  public hasAnimation() {
    const camera = motionState('setHandheld');
    const now = motionTime();
    const walk = this.figureDraft?.values.bfxWalk;
    const meta = stageStateManager.getCalculationStageState().figureMetaData;
    return Boolean((walk === 'inherit' ? this.figureDraft?.base?.bfxWalk : walk?.rate)
      || this.stage.figureObjects.some(object => meta[object.key]?.bfxWalk)
      || camera && (camera.to.strength > 0 || now < camera.start + camera.to.fade) || this.wind.hasAnimation(now));
  }

  private refresh(now: number, camera = motionState('setHandheld')) {
    const active = camera && (camera.to.strength > 0 || now < camera.start + camera.to.fade);
    if (active && camera) {
      const c = sampleMotion(camera, now);
      const { stageWidth: w, stageHeight: h } = this.stage;
      const gain = c.strength / 100;
      this.layer.position.set(w / 2 + w * .014 * gain * c.horizontal / 100 * wave(c.phase, 1.2),
        h / 2 + h * .017 * gain * c.vertical / 100 * wave(c.phase * .83, 3.1));
      this.layer.rotation = .022 * gain * c.roll / 100 * wave(c.phase * .74, .6);
      this.layer.scale.set(1 + c.cover / 100 * gain);
    } else if (this.layer.rotation || this.layer.scale.x !== 1 || this.layer.x !== this.layer.pivot.x || this.layer.y !== this.layer.pivot.y) {
      this.layer.position.copyFrom(this.layer.pivot);
      this.layer.scale.set(1);
      this.layer.rotation = 0;
    }
    this.wind.refresh(now);
    for (const object of this.stage.figureObjects) {
      const container = object.pixiContainer;
      if (!container || container.destroyed) continue;
      const meta = this.figureMeta(object);
      if (object.sourceType === 'live2d') {
        const pose = meta.bfxPose;
        for (const child of container.children) {
          refreshLive2dPalette(child, meta, now);
          const inner = (child as { internalModel?: CubismInternalModel & { bfxPoseData?: ReturnType<typeof poseData> } }).internalModel;
          if (!inner?.coreModel) continue;
          const rig = pose ? poseData(inner) : inner.bfxPoseData;
          if (!rig) continue;
          rig.state = pose;
        }
      }
      const transform = container.transform as WalkTransform;
      if (meta.bfxWalk) {
        transform.bfxStep = sampleWalk(meta.bfxWalk, now);
        if (!transform.bfxOriginal) {
          transform.bfxOriginal = transform.updateTransform;
          transform.updateTransform = function (this: WalkTransform, parent) {
            this._parentID = -1;
            this.bfxOriginal!.call(this, parent);
            moveMatrix(this.worldTransform, this.pivot, this.bfxStep!, parent.worldTransform);
          };
        }
      } else if (transform.bfxOriginal) {
        transform.updateTransform = transform.bfxOriginal;
        transform._parentID = -1;
        delete transform.bfxOriginal;
        delete transform.bfxStep;
      }
    }
  }

  public walkLocalMatrix(container: Container, matrix: Matrix) {
    const step = (container.transform as WalkTransform).bfxStep;
    return step ? moveMatrix(matrix.clone(), container.pivot, step, Matrix.IDENTITY) : matrix;
  }
}
