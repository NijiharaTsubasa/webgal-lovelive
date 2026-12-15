import { filters } from 'pixi.js';
import {
  cameraClone, cameraGeometry, easeCamera, normalizeCameraConfig, parseCameraPack, sampleCameraTrack,
  type CameraDepth, type CameraPlan,
} from 'webgal-parser/src/camera';
import {
  applyCameraGeometry, buildStageCamera, CAMERA_PACK_KEY, readCameraGeometry, readCameraStage,
} from '@/Core/controller/stage/pixi/cameraStage';
import type PixiStage from '@/Core/controller/stage/pixi/PixiController';
import type { WebGALPixiContainer } from '@/Core/controller/stage/pixi/WebGALPixiContainer';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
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
let preview: { signature: string; plan: CameraPlan; originals: PreviewSnapshot[]; at: number } | undefined;
let savedPack: unknown;
let savedDepth: CameraDepth | undefined;
let hadDepth = false;
const depthFilters = new WeakMap<WebGALPixiContainer, { filter: InstanceType<typeof filters.BlurFilter>; destroy: () => void }>();

export const cameraPreview = {
  version: '1.2.1',
  activeToken: null as string | null,
  depthMove: null as { plan: CameraPlan; epoch: number } | null,

  status() {
    const { objects, size } = readCameraStage();
    return {
      ready: objects[0].ready && Boolean(WebGAL.gameplay.pixiStage?.currentApp) && !WebGAL.gameplay.isFastPreview,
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
    const stage = WebGAL.gameplay.pixiStage;
    if (!stage?.currentApp || WebGAL.gameplay.isFastPreview) throw new Error('请先载入运镜前画面');
    const { objects, size } = readCameraStage();
    const visible = objects.filter((object) => object.ready);
    const signature = JSON.stringify([config, visible.map((object) => object.target)]);
    if (!preview || preview.signature !== signature) {
      cameraPreview.clearPreview();
      const focus = config.action === 'move' && config.points.find((point) =>
        point.focus === 'figure' && !visible.some((object) => object.target === point.target));
      if (focus) throw new Error('取景立绘尚未就绪：' + focus.target);
      const plan = buildStageCamera(config, { objects: visible, size });
      const originals: PreviewSnapshot[] = [];
      const { background, figures } = config.targets;
      if (!plan.tracks.length && config.scope === 'objects' && objects.some((object) => !object.ready &&
        (object.kind === 'background' ? background : figures === 'all' || figures.includes(object.target)))) {
        throw new Error('所选背景或立绘尚未就绪');
      }
      if (!plan.tracks.length && !plan.hasDepth) {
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
      preview = { signature, plan, originals, at: 0 };
    }
    const at = Math.max(0, Math.min(preview.plan.duration, Number(time) || 0));
    preview.at = at;
    for (const track of preview.plan.tracks) {
      const geometry = sampleCameraTrack(track.frames, at, config.ease);
      const container = stage.getStageObjByKey(track.target)?.pixiContainer;
      if (container && !container.destroyed) applyCameraGeometry(container, { ...geometry, rotation: geometry.rotation || 0 });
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

  drawDepth(stage: PixiStage) {
    const raw = stageStateManager.getCalculationStageState().GameVar[CAMERA_PACK_KEY];
    if (savedPack !== raw) {
      savedPack = raw;
      try {
        savedDepth = parseCameraPack(raw).depth;
      } catch {
        savedDepth = undefined;
      }
    }
    const move = cameraPreview.depthMove;
    const plan = preview?.plan ?? move?.plan;
    let from = savedDepth;
    let to = savedDepth;
    let t = 1;
    if (plan?.hasDepth && plan.config.action !== 'capture') {
      const elapsed = move ? performance.now() - move.epoch : 0;
      let time = preview?.at ?? elapsed;
      from = plan.previousDepth;
      for (const point of plan.config.points) {
        to = plan.config.action === 'move' ? point.depth : undefined;
        if (time < point.duration) {
          t = easeCamera(Math.max(0, time / point.duration), plan.config.ease);
          break;
        }
        time -= point.duration;
        from = to;
        if (plan.config.action === 'restore') break;
      }
      if (!preview && elapsed >= plan.duration) {
        cameraPreview.depthMove = null;
        stage.requestCameraDepthRender();
      }
    }
    if (!from && !to && !hadDepth) return;
    hadDepth = Boolean(from || to);
    const focused = (depth: CameraDepth | undefined, key: string) => depth?.id === key || depth?.focusIds?.includes(key);
    const hasFocus = (depth: CameraDepth | undefined) => Boolean((depth?.id || depth?.focusIds?.length) &&
      stage.figureObjects.some((object) => focused(depth, object.key)));
    const startFocus = hasFocus(from);
    const endFocus = from === to ? startFocus : hasFocus(to);
    for (const object of [...stage.backgroundObjects, ...stage.figureObjects]) {
      const container = object.pixiContainer;
      if (!container || container.destroyed) continue;
      const background = stage.backgroundObjects.includes(object);
      const key = object.lightingReceiverKey || object.key;
      const amount = (depth: CameraDepth | undefined, active: boolean) => {
        if (!depth) return 0;
        if (background) return depth.bg;
        return depth.all || depth.blurIds?.includes(key) || (active && !focused(depth, key)) ? depth.others : 0;
      };
      const strength = amount(from, startFocus) * (1 - t) + amount(to, endFocus) * t;
      let owned = depthFilters.get(container);
      if (strength > 0.01) {
        if (!owned) {
          const filter = new filters.BlurFilter(strength, 3);
          filter.repeatEdgePixels = background;
          const destroy = () => filter.destroy();
          owned = { filter, destroy };
          depthFilters.set(container, owned);
          container.once('destroyed', destroy);
        }
        const { filter } = owned;
        if (filter.blur !== strength) filter.blur = strength;
        if (!container.filters?.includes(filter)) container.filters = [...container.filters || [], filter];
      } else if (owned) {
        const { filter, destroy } = owned;
        container.filters = (container.filters || []).filter((item) => item !== filter);
        depthFilters.delete(container);
        container.removeListener('destroyed', destroy);
        destroy();
      }
    }
  },
};

declare global {
  interface Window {
    WebGALCamera?: typeof cameraPreview;
  }
}

if (typeof window !== 'undefined') window.WebGALCamera = cameraPreview;
