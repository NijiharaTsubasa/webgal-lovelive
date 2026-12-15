import {
  cameraClone,
  cameraGeometry,
  normalizeCameraConfig,
  cameraObjectPose,
  cameraPoseGeometry,
  cameraSameGeometry,
  parseCameraPack,
  planCamera,
  type CameraAxes,
  type CameraGeometry,
  type CameraObject,
  type CameraTrack,
} from 'webgal-parser/src/camera';
import { WebGAL } from '@/Core/WebGAL';
import { FIGURE_POSITIONS, figureStateKeyByPosition, normalizeFigureBounds } from '@/Core/Modules/stage/stageInterface';
import type { IFigurePosition, IStageState } from '@/Core/Modules/stage/stageInterface';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { isCharacterLoadingBusy, prepareStageCharacters } from '@/Core/util/sceneCharacterLoading';
import { offlineExportHost } from '@/Core/util/offlineExportHost';
import { logger } from '@/Core/util/logger';
import type PixiStage from './PixiController';
import type { WebGALPixiContainer } from './WebGALPixiContainer';
import { assignPixiTransform } from './stageEffectTransform';

export const CAMERA_PACK_KEY = '__WEBGAL_CAMERA';
export function hasCameraComposition(): boolean {
  return Boolean(stageStateManager.getCalculationStageState().GameVar[CAMERA_PACK_KEY]);
}

export function getActiveStageCamera() {
  const controller = WebGAL.gameplay.performController;
  return controller.performList.find((perform) => perform.performName === 'webgal-camera')
    ?? controller.getPerformByName('webgal-camera');
}

export function updateCameraTarget(target: string, source?: string, change?: CameraAxes, single = false) {
  const raw = stageStateManager.getCalculationStageState().GameVar[CAMERA_PACK_KEY];
  if (!raw) return;
  const active = getActiveStageCamera();
  if (!source && !single) active?.dropTarget?.(target);
  if (single && change) active?.adjustAxes?.(target, change);
  let pack;
  try {
    pack = parseCameraPack(raw);
  } catch {
    return;
  }
  const index = pack.entries.findIndex((entry) => entry.target === target);
  if (index < 0) return;
  const entry = pack.entries[index];
  const previous = source ? cameraClone(entry.last) : undefined;
  if (!source && !single) {
    pack.entries.splice(index, 1);
  } else {
    const manual = Boolean(change?.position || change?.scale);
    if (source) entry.source = source;
    if (change?.rotation != null && Number.isFinite(change.rotation)) {
      entry.base.rotation = entry.last.rotation = change.rotation;
      entry.pose.rotation = 0;
      if (entry.groupPose) {
        entry.groupPose.rotation = 0;
        if (entry.adjustment) entry.adjustment.rotation = 0;
      }
    }
    if (manual && change) {
      for (const key of ['base', 'last'] as const) {
        const geometry = entry[key];
        entry[key] = cameraGeometry({
          ...geometry,
          ...change,
          position: { ...geometry.position, ...change.position },
          scale: { ...geometry.scale, ...change.scale },
        });
      }
      const { pose } = entry;
      delete entry.groupPose;
      if (change.scale?.x != null) pose.zoomX = 1;
      if (change.scale?.y != null) pose.zoomY = 1;
      const projected = cameraPoseGeometry(entry.base, entry.anchor, pose, readCameraStage().size);
      pose.offsetX = (pose.offsetX || 0) + entry.last.position.x - projected.position.x;
      pose.offsetY = (pose.offsetY || 0) + entry.last.position.y - projected.position.y;
    }
    active?.dropTarget?.(target, entry, manual && !single);
  }
  stageStateManager.setStageVar({ key: CAMERA_PACK_KEY, value: JSON.stringify(pack) });
  return previous;
}

export interface CameraStageObject extends CameraObject {
  position: IFigurePosition;
  container?: WebGALPixiContainer;
  ready: boolean;
}

export function readCameraStage(
  state = stageStateManager.getCalculationStageState(),
  stage = WebGAL.gameplay.pixiStage,
) {
  const size = {
    width: stage?.stageWidth || WebGAL.stageWidth || 1920,
    height: stage?.stageHeight || WebGAL.stageHeight || 1080,
  };
  const objects: CameraStageObject[] = [];
  const add = (target: string, kind: CameraObject['kind'], source: string, position: IFigurePosition = 'center') => {
    const mounted = stage?.getStageObjByKey(target);
    const bounds = state.live2dMotion.find((motion) => motion.target === target)?.overrideBounds;
    const figureIdentity = JSON.stringify([source, position, normalizeFigureBounds(bounds)]);
    const sameSource = kind === 'stage' || (kind === 'figure' && mounted?.figureIdentity
      ? mounted.figureIdentity === figureIdentity
      : mounted?.sourceUrl === source);
    const container = sameSource && !mounted?.isExiting ? mounted?.pixiContainer ?? undefined : undefined;
    const ready = Boolean(container && !container.destroyed && (target === 'stage-main' || container.children.length > 0));
    const fallbackSlotX: Partial<Record<IFigurePosition, number>> = {
      left: size.width / 2 - 430, right: size.width / 2 + 430,
      left13: size.width / 3, right13: size.width * 2 / 3,
      left14: size.width / 4, right14: size.width * 3 / 4,
    };
    objects.push({
      target, kind, source, position,
      anchor: ready && container ? container.getBasePosition()
        : { x: kind === 'figure' ? fallbackSlotX[position] ?? size.width / 2 : size.width / 2, y: size.height / 2 },
      transform: cameraGeometry(state.effects.find((effect) => effect.target === target)?.transform),
      container, ready,
    });
  };
  add('stage-main', 'stage', 'stage');
  if (state.bgName) add('bg-main', 'background', state.bgName);
  for (const position of FIGURE_POSITIONS) {
    const source = state[figureStateKeyByPosition[position]];
    if (source) add(`fig-${position}`, 'figure', source, position);
  }
  for (const figure of state.freeFigure) {
    if (figure.name) add(figure.key, 'figure', figure.name, figure.basePosition || 'center');
  }
  return { size, objects };
}

export function planStageCamera(
  config: unknown,
  { objects, size }: ReturnType<typeof readCameraStage>,
  pack: unknown,
) {
  return planCamera(config, objects, size, pack, resolveCameraFocus);
}

export function resolveCameraFocus(object: CameraObject, base: CameraGeometry, height: number) {
  const actor = object as CameraStageObject;
  const container = actor.container;
  if (!actor.ready || !container?.getLocalBounds) return;
  const bounds = container.getLocalBounds();
  if (!bounds || !Number.isFinite(bounds.width) || bounds.width <= 0) return;
  const x = (bounds.x + bounds.width / 2 - (container.pivot?.x || 0)) * base.scale.x;
  const y = (bounds.y + bounds.height * height - (container.pivot?.y || 0)) * base.scale.y;
  const rotation = Number(container.rotation) || 0;
  return {
    x: actor.anchor.x + base.position.x + Math.cos(rotation) * x - Math.sin(rotation) * y,
    y: actor.anchor.y + base.position.y + Math.sin(rotation) * x + Math.cos(rotation) * y,
  };
}

export function buildStageCamera(config: unknown, stage = readCameraStage()) {
  return planStageCamera(config, stage, stageStateManager.getCalculationStageState().GameVar[CAMERA_PACK_KEY]);
}

export function writeStageCamera(plan: ReturnType<typeof buildStageCamera>) {
  for (const track of plan.tracks) stageStateManager.updateEffect({ target: track.target, transform: track.last });
  stageStateManager.setStageVar({ key: CAMERA_PACK_KEY, value: JSON.stringify(plan.pack) });
}

export function readCameraGeometry(container: WebGALPixiContainer): CameraGeometry {
  return { rotation: container.rotation, position: { x: container.x, y: container.y }, scale: { x: container.scale.x, y: container.scale.y } };
}

export function applyCameraGeometry(container: WebGALPixiContainer, geometry: CameraGeometry) {
  container.x = geometry.position.x;
  container.y = geometry.position.y;
  container.scale.x = geometry.scale.x;
  container.scale.y = geometry.scale.y;
  if (geometry.rotation != null) container.rotation = geometry.rotation;
}

export function applyCameraAppearance(
  target: string, container: WebGALPixiContainer,
  cache: { container?: WebGALPixiContainer; signature?: string; track?: CameraTrack } = {},
) {
  if (container.destroyed) return;
  if (WebGAL.gameplay.pixiStage?.hasNonCameraAnimation(target)) {
    cache.container = undefined;
    return;
  }
  const transform = stageStateManager.getCalculationStageState().effects.find((effect) => effect.target === target)?.transform;
  if (!transform) return;
  const { position, scale, x, y, ...appearance } = transform as typeof transform & { x?: number; y?: number };
  if (cache.track?.rotates) delete appearance.rotation;
  const signature = JSON.stringify(appearance);
  if (cache.container === container && cache.signature === signature) return;
  assignPixiTransform(container, appearance);
  cache.container = container;
  cache.signature = signature;
}

export function reconcileCameraAnchor(stage: PixiStage, container: WebGALPixiContainer) {
  if (container.destroyed || WebGAL.gameplay.pixiStage !== stage || isCharacterLoadingBusy()) return;
  try {
    const state = stageStateManager.getCalculationStageState();
    const pack = parseCameraPack(state.GameVar[CAMERA_PACK_KEY]);
    const { objects, size } = readCameraStage(state, stage);
    const object = objects.find((candidate) => candidate.container === container);
    const entry = pack.entries.find((item) => item.target === object?.target && item.source === object?.source);
    if (!object?.ready || !entry) return;
    applyCameraAppearance(entry.target, container);
    if (stage.getAllLockedObject().includes(entry.target) || !cameraSameGeometry(object.transform, entry.last)) return;
    if (entry.groupPose) {
      entry.pose = cameraObjectPose(entry.base, object.anchor, entry.groupPose, entry.adjustment, size);
    }
    const final = cameraPoseGeometry(entry.base, object.anchor, entry.pose, size);
    entry.anchor = cameraClone(object.anchor);
    entry.last = cameraClone(final);
    stageStateManager.updateEffect({ target: entry.target, transform: final });
    stageStateManager.setStageVar({ key: CAMERA_PACK_KEY, value: JSON.stringify(pack) });
    applyCameraGeometry(container, final);
    stageStateManager.commit({ syncPixiStage: false, applyPixiEffects: false });
    stage.requestRender();
  } catch (error) {
    logger.warn('[运镜] 模型构图恢复失败', error);
  }
}

const cameraHost = globalThis as typeof globalThis & {
  __WEBVIDEO_OFFLINE_EXPORT__?: boolean;
  __pwClock?: { controller?: { _embedder?: { performanceNow(): number; setTimeout(callback: () => void, delay: number): void } } };
};

export function isCameraOfflineExport(): boolean {
  return Boolean(cameraHost.__WEBVIDEO_OFFLINE_EXPORT__ || offlineExportHost);
}

export function isOrdinaryCameraPlayback(): boolean {
  return !cameraHost.__pwClock && !isCameraOfflineExport();
}

/** Historical preview needs preceding assets to compute focus and slot anchors. */
export async function prepareCameraStageForPreview(isLatest: () => boolean, content?: string, cameraEditor = false) {
  if (offlineExportHost?.shouldRenderGltfFrames?.() === false) return;
  const state: IStageState = stageStateManager.getCalculationStageState();
  let focus: Set<string> | undefined;
  if (cameraEditor) {
    try {
      const config = normalizeCameraConfig(content);
      focus = new Set(config.action === 'move' ? config.points.flatMap((point) =>
        point.focus === 'figure' ? [point.target] : []) : []);
    } catch {
      return;
    }
  }
  if (offlineExportHost) {
    // A stage-only shot uses the logical stage transform. Object tracks and
    // figure focus also need the fitted sprite bounds, but never its pixels.
    try {
      const config = normalizeCameraConfig(content);
      if (config.scope === 'stage' && !config.restoreAll &&
          config.points.every(point => point.focus !== 'figure' && !Object.keys(point.objects ?? {}).length)) return;
    } catch {
      // The executor can still substitute variables before running setCamera.
    }
  } else if (!cameraEditor) {
    await prepareStageCharacters(state, new AbortController().signal);
    if (!isLatest()) return;
  }
  // A glTF prefix needs the fitted canvas bounds. The final preview commit mounts real actors.
  stageStateManager.commit({ skipAnimation: true, gltfLayoutOnly: Boolean(offlineExportHost) || cameraEditor });
  const stage = WebGAL.gameplay.pixiStage;
  if (!stage) return;
  const targets = readCameraStage(state, stage).objects
    .filter((object) => object.kind !== 'stage' && (!focus || focus.has(object.target))).map((object) => object.target);
  const embedder = cameraHost.__pwClock?.controller?._embedder;
  const now = embedder ? () => embedder.performanceNow() : () => performance.now();
  const wallTimer = offlineExportHost?.scheduleResourceTask ?? (embedder ? embedder.setTimeout.bind(embedder) : setTimeout);
  const started = now();
  while (isLatest() && targets.some((target) => {
    const object = stage.getStageObjByKey(target);
    const resourceError = cameraEditor && object?.sourceUrl && stage.assetLoader?.resources[object.sourceUrl]?.error;
    return !object?.pixiContainer?.children.length && !(cameraEditor && resourceError);
  })) {
    if (now() - started > 5000) {
      if (cameraEditor) return;
      throw new Error('预览定位等待舞台素材超时，请确认资源可加载后重试');
    }
    await new Promise<void>((resolve) => wallTimer(resolve, 16));
  }
}
