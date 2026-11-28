import { cameraClone, cameraGeometry, normalizeCameraConfig, sampleCameraTrack, type CameraPlan } from 'webgal-parser/src/camera';
import {
  applyCameraGeometry, buildStageCamera, readCameraGeometry, readCameraStage,
} from '@/Core/controller/stage/pixi/cameraStage';
import type { WebGALPixiContainer } from '@/Core/controller/stage/pixi/WebGALPixiContainer';
import { WebGAL } from '@/Core/WebGAL';

function sourceLabel(source: string) {
  const parts = String(source).split('/').filter(Boolean);
  const index = parts.lastIndexOf('figure');
  return (index >= 0 ? parts[index + 1] : parts.find((part) => part !== '.')) || '立绘';
}

type PreviewSnapshot = {
  target: string;
  container: WebGALPixiContainer;
  geometry: ReturnType<typeof readCameraGeometry>;
  borrowed: boolean;
};
let preview: { signature: string; plan: CameraPlan; originals: PreviewSnapshot[] } | undefined;

export const cameraPreview = {
  version: '1.2.1',
  activeToken: null as string | null,

  status() {
    const { objects, size } = readCameraStage();
    return {
      ready: Boolean(WebGAL.gameplay.pixiStage?.currentApp) && !WebGAL.gameplay.isFastPreview,
      size,
      actors: objects.filter((object) => object.kind === 'figure').map((object) => ({
        id: object.target, name: sourceLabel(object.source), ready: object.ready,
      })),
      preview: Boolean(preview),
      scope: preview?.plan.config.scope,
    };
  },

  clearPreview() {
    if (!preview) return;
    const old = preview;
    preview = undefined;
    const stage = WebGAL.gameplay.pixiStage;
    for (const { target, container, geometry, borrowed } of old.originals) {
      if (!container.destroyed) applyCameraGeometry(container, geometry);
      if (borrowed) stage?.unlockStageObject(target);
    }
    stage?.requestRender();
  },

  preview(value: unknown, time: unknown) {
    const config = normalizeCameraConfig(value);
    const signature = JSON.stringify(config);
    const stage = WebGAL.gameplay.pixiStage;
    if (!stage || !cameraPreview.status().ready) throw new Error('请先载入运镜前画面');
    if (!preview || preview.signature !== signature) {
      cameraPreview.clearPreview();
      const plan = buildStageCamera(config);
      const originals: PreviewSnapshot[] = [];
      if (!plan.tracks.length) {
        if (config.independent) return { duration: plan.duration, targets: [], poses: plan.poses };
        throw new Error('当前画面没有所选背景或立绘');
      }
      for (const track of plan.tracks) {
        if (stage.getAllLockedObject().includes(track.target)) throw new Error('对象正在播放动画，请先载入运镜前画面再预览');
      }
      for (const track of plan.tracks) {
        const container = stage.getStageObjByKey(track.target)?.pixiContainer;
        if (!container || (!container.children.length && track.target !== 'stage-main')) {
          throw new Error('对象还在加载，请稍后预览');
        }
        originals.push({ target: track.target, container, geometry: readCameraGeometry(container), borrowed: false });
      }
      for (const snapshot of originals) {
        stage.lockStageObject(snapshot.target);
        snapshot.borrowed = true;
        const track = plan.tracks.find((item) => item.target === snapshot.target)!;
        track.frames[0] = { ...cameraClone(snapshot.geometry), duration: 0 };
      }
      preview = { signature, plan, originals };
    }
    const at = Math.max(0, Math.min(preview.plan.duration, Number(time) || 0));
    for (const track of preview.plan.tracks) {
      const geometry = sampleCameraTrack(track.frames, at, config.ease);
      const container = stage.getStageObjByKey(track.target)?.pixiContainer;
      if (container && !container.destroyed) applyCameraGeometry(container, geometry);
    }
    stage.requestRender();
    return { duration: preview.plan.duration, targets: preview.plan.tracks.map((track) => track.target), poses: preview.plan.poses };
  },

  plan(config: unknown) {
    const plan = buildStageCamera(config);
    return {
      duration: plan.duration, poses: plan.poses,
      tracks: plan.tracks.map(({ target, base, anchor, start, last, frames }) => ({ target, base, anchor, start, last, frames })),
    };
  },

  figureParameters(value: unknown, index: number, id: string) {
    const config = normalizeCameraConfig(value);
    const { objects } = readCameraStage();
    const actor = objects.find((item) => item.target === id && item.kind === 'figure');
    const slotX = actor?.container?.__cameraSlotX;
    if (!actor?.ready || !slotX) throw new Error('请先载入画面并选择立绘');
    const track = buildStageCamera(config).tracks.find((item) => item.target === id);
    const frame = config.action === 'move' ? Math.min(index, config.points.length - 1) + 1 : 1;
    const transform = cameraGeometry(track?.frames[frame] || actor.transform);
    const x = {
      left: actor.anchor.x + transform.position.x - slotX.left,
      center: actor.anchor.x + transform.position.x - slotX.center,
      right: actor.anchor.x + transform.position.x - slotX.right,
    };
    return { id, position: actor.position, x, transform };
  },

  objects() {
    const { objects, size } = readCameraStage();
    return {
      size,
      objects: objects.flatMap(({ target, source, kind, container, ready }) => {
        if (kind === 'stage' || !ready || !container) return [];
        const { x, y, width, height } = container.getBounds();
        return [{ id: target, kind, name: sourceLabel(source), transform: readCameraGeometry(container), bounds: { x, y, width, height } }];
      }),
    };
  },
};

declare global {
  interface Window {
    WebGALCamera?: typeof cameraPreview;
  }
}

if (typeof window !== 'undefined') window.WebGALCamera = cameraPreview;
