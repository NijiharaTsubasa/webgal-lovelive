import {
  cameraClone, cameraGeometry, cameraSameGeometry, normalizeCameraConfig, parseCameraPack, planCamera,
  sampleCameraTrack, type CameraGeometry, type CameraPlan,
} from 'webgal-parser/src/camera';
import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import type { IAnimationObject } from '@/Core/controller/stage/pixi/PixiController';
import {
  applyCameraAppearance, applyCameraGeometry, buildStageCamera, CAMERA_PACK_KEY, isCameraOfflineExport,
  isOrdinaryCameraPlayback, readCameraGeometry, readCameraStage, resolveCameraFocus, writeStageCamera,
} from '@/Core/controller/stage/pixi/cameraStage';
import { getRandomPerformName } from '@/Core/Modules/perform/performController';
import { createNonePerform, type IPerform } from '@/Core/Modules/perform/performInterface';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { getBooleanArgByKey } from '@/Core/util/getSentenceArg';
import { logger } from '@/Core/util/logger';
import { cameraPreview } from '@/Core/util/syncWithEditor/runtime/cameraPreview';
import { WebGAL } from '@/Core/WebGAL';

export const CAMERA_PERFORM_NAME = 'webgal-camera';
let fastPreviewTarget = false;

export function setCameraFastPreviewTarget(value: boolean) {
  fastPreviewTarget = value;
}

export const setCamera = (sentence: ISentence): IPerform => {
  let config: CameraPlan['config'];
  let plan: CameraPlan;
  try {
    config = normalizeCameraConfig(sentence.content);
    parseCameraPack(stageStateManager.getCalculationStageState().GameVar[CAMERA_PACK_KEY]);
    plan = buildStageCamera(config);
  } catch (error) {
    logger.warn('[运镜] 配置无效，已跳过本句', error);
    return createNonePerform();
  }

  if (!plan.tracks.length) {
    if (config.independent) {
      if (WebGAL.gameplay.isFastPreview && !fastPreviewTarget) return createNonePerform();
      return {
        ...createNonePerform({ blockingAuto: false }),
        performName: `${CAMERA_PERFORM_NAME}-idle-${getRandomPerformName()}`,
      };
    }
    logger.warn('[运镜] 当前场景没有所选运镜对象，已跳过本句');
    return createNonePerform();
  }

  const { pixiStage: stage, performController: controller } = WebGAL.gameplay;
  cameraPreview.clearPreview();
  const live = new Map(plan.tracks.map((track) => {
    const container = stage?.getStageObjByKey(track.target)?.pixiContainer;
    return [track.target, container?.children.length ? readCameraGeometry(container) : track.start] as const;
  }));
  controller.unmountPerform(CAMERA_PERFORM_NAME, true);
  for (const track of plan.tracks) {
    const name = `animation-${track.target}`;
    const entry = controller.getPerformByName(name)?.cameraEntry;
    if (entry) {
      if (config.action !== 'capture') entry.cameraGeometry = true;
    } else {
      controller.unmountPerform(name, true);
    }
  }

  // Settle conflicting transforms before planning while retaining the visible start of the replacement.
  plan = buildStageCamera(config);
  for (const track of plan.tracks) {
    track.start = live.get(track.target) ?? track.start;
    track.frames[0] = { ...cameraClone(track.start), duration: 0 };
  }
  const historical = WebGAL.gameplay.isFastPreview && !fastPreviewTarget;
  writeStageCamera(plan);
  if (!plan.tracks.length || historical || config.action === 'capture') return createNonePerform();

  const duration = plan.duration;
  const hold = getBooleanArgByKey(sentence, 'keep') === true;
  const token = getRandomPerformName();
  const keys: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let started = false;
  let epoch = 0;
  const end = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    for (const key of keys) stage?.removeAnimation(key);
    if (cameraPreview.activeToken === token) cameraPreview.activeToken = null;
  };

  return {
    performName: CAMERA_PERFORM_NAME,
    duration,
    isHoldOn: hold,
    blockingNext: () => false,
    blockingAuto: () => !hold,
    startFunction: () => {
      if (stopped) return;
      started = true;
      epoch = performance.now();
      cameraPreview.activeToken = token;
      for (const track of plan.tracks) {
        const key = `camera:${token}:${track.target}`;
        keys.push(key);
        let latest = cameraClone(track.last);
        const appearanceCache = {};
        const refreshedFrames = () => {
          const current = readCameraStage();
          const object = current.objects.find((item) => item.target === track.target);
          if (!object?.ready || cameraSameGeometry({ position: object.anchor }, { position: track.anchor })) return track.frames;
          track.anchor = cameraClone(object.anchor);
          if (config.action === 'move') {
            const fresh = planCamera(config, current.objects, current.size, { version: 1, entries: plan.pack.entries }, resolveCameraFocus);
            const freshTrack = fresh.tracks.find((item) => item.target === track.target);
            if (freshTrack) {
              track.frames = freshTrack.frames;
              track.frames[0] = { ...cameraClone(track.start), duration: 0 };
              latest = cameraGeometry(track.frames[track.frames.length - 1]);
              track.last = latest;
              const entry = plan.pack.entries.find((item) => item.target === track.target);
              if (entry) {
                entry.anchor = cameraClone(object.anchor);
                entry.last = cameraClone(latest);
                entry.pose = cameraClone(freshTrack.poses[freshTrack.poses.length - 1]);
              }
              stageStateManager.updateEffect({ target: track.target, transform: latest });
              stageStateManager.setStageVar({ key: CAMERA_PACK_KEY, value: JSON.stringify(plan.pack) });
            }
          }
          return track.frames;
        };
        const apply = (geometry: CameraGeometry) => {
          const container = stage?.getStageObjByKey(track.target)?.pixiContainer;
          if (!container || container.destroyed) return;
          applyCameraAppearance(track.target, container, appearanceCache);
          applyCameraGeometry(container, geometry);
          stage?.requestRender();
        };
        const animation: IAnimationObject = {
          setStartState: () => apply(sampleCameraTrack(track.frames, 0, config.ease)),
          tickerFunc: () => apply(sampleCameraTrack(refreshedFrames(), Math.min(duration, performance.now() - epoch), config.ease)),
          setEndState: () => { refreshedFrames(); apply(latest); },
          getEndStateEffect: () => latest,
          forceStopWithoutSetEndState: () => {},
        };
        if (duration === 0 && (isOrdinaryCameraPlayback() || (isCameraOfflineExport() && config.action === 'restore'))) {
          keys.pop();
          animation.setEndState();
        } else {
          stage?.registerAnimation(animation, key, track.target);
        }
      }
      if (hold) timer = setTimeout(() => {
        if (cameraPreview.activeToken === token) controller.unmountPerform(CAMERA_PERFORM_NAME, true);
      }, duration);
    },
    stopFunction: () => {
      if (!started) { stopped = true; return; }
      end();
    },
  };
};
