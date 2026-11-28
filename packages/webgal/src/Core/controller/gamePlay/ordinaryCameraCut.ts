import axios from 'axios';
import { cameraGeometry, cameraSameGeometry } from 'webgal-parser/src/camera';
import { DEFAULT_BG_OUT_DURATION } from '@/Core/constants';
import { Live2D, WebGAL } from '@/Core/WebGAL';
import { getBooleanArgByKey, getNumberArgByKey, getStringArgByKey } from '@/Core/util/getSentenceArg';
import type PixiStage from '@/Core/controller/stage/pixi/PixiController';
import type { IStageObject } from '@/Core/controller/stage/pixi/PixiController';
import { isOrdinaryCameraPlayback } from '@/Core/controller/stage/pixi/cameraStage';
import { commandType, type IScene } from '@/Core/controller/scene/sceneInterface';
import { webgalStore } from '@/store/store';
import type { Matrix } from 'pixi.js';

const cutLimit = 1000;
const controlCommands = [commandType.changeScene, commandType.callScene, commandType.return, commandType.jumpLabel, commandType.choose];

function ordinaryStillImage(url: string): boolean {
  return typeof url === 'string' && !url.includes('{') && /\.(?:png|jpe?g|webp|svg)$/i.test(url);
}

type CrowdActor = { id: string; url: string; duration?: number };

function ordinaryCameraGroup(scene: IScene, index: number, limit = Infinity) {
  const names = new Set<string>();
  const figures = new Map<string, CrowdActor>();
  const images = new Set<string>();
  let hasCamera = false;
  let hasStageMove = false;
  let hasHardBackground = false;
  let hardBackground = '';
  let stageCutBackground = '';
  let stillCut = true;
  let stageCut = true;
  for (let lineIndex = index; lineIndex < scene.sentenceList.length && lineIndex < limit && lineIndex < index + cutLimit; lineIndex++) {
    const line = scene.sentenceList[lineIndex];
    if (getStringArgByKey(line, 'when') || controlCommands.includes(line.command)) return;
    if (line.command === commandType.setAnimation && getStringArgByKey(line, 'target') === 'stage-main' && !line.content.includes('{')) {
      names.add(line.content);
    }
    if (line.command === commandType.changeBg) {
      const enter = getStringArgByKey(line, 'enter');
      const duration = enter ? WebGAL.animationManager.getAnimations().find((item) => item.name === enter)?.effects
        .reduce((total, frame) => total + frame.duration, 0) ?? 0
        : getNumberArgByKey(line, 'enterDuration') ?? getNumberArgByKey(line, 'duration') ?? DEFAULT_BG_OUT_DURATION;
      if (!ordinaryStillImage(line.content) || hardBackground || duration > 1) stillCut = false;
      else hardBackground = line.content;
      if (ordinaryStillImage(line.content) && !enter && duration <= 1) hasHardBackground = true;
      if (stageCutBackground || !ordinaryStillImage(line.content)) stageCut = false;
      else stageCutBackground = line.content;
    }
    if (line.command === commandType.setCamera) {
      hasCamera = true;
      if (/"scope"\s*:\s*"stage"/.test(line.content) && /"action"\s*:\s*"move"/.test(line.content)) hasStageMove = true;
    }
    if (line.command === commandType.changeFigure) {
      const id = getStringArgByKey(line, 'id');
      const url = line.content;
      if (ordinaryStillImage(url)) images.add(url);
      else if (url && url !== 'none') stageCut = false;
      if (id && !figures.has(id) && /\.model3\.json$/i.test(url) && !url.includes('{') &&
          !getStringArgByKey(line, 'bounds') && !getStringArgByKey(line, 'enter') && !getBooleanArgByKey(line, 'clear')) {
        figures.set(id, { id, url, duration: getNumberArgByKey(line, 'enterDuration') ?? undefined });
      }
    }
    if (!getBooleanArgByKey(line, 'next')) break;
  }
  if (!hasCamera) return;
  return {
    names: [...names],
    figures: hasStageMove || hasHardBackground && names.size ? [...figures.values()] : [],
    background: stillCut ? hardBackground : '',
    incoming: stageCut && names.size ? stageCutBackground : '',
    images: [...images],
  };
}

let animationTable: Promise<Set<string>> | undefined;
const animationLoads = new Map<string, Promise<void>>();

function loadAnimationTable() {
  return animationTable ??= axios.get<string[]>('./game/animation/animationTable.json').then(({ data }) => new Set(data));
}

function loadCutAnimation(name: string) {
  let request = animationLoads.get(name);
  if (!request) {
    request = axios.get(`./game/animation/${name}.json`).then(({ data: effects }) => {
      if (effects) WebGAL.animationManager.addAnimation({ name, effects });
    }).catch((error) => console.error(error));
    animationLoads.set(name, request);
  }
  return request;
}

export function initializeUserAnimations() {
  void loadAnimationTable().then((names) => Promise.all([...names].map(loadCutAnimation))).catch((error) => console.error(error));
}

function prepareCutAnimations(group: ReturnType<typeof ordinaryCameraGroup>) {
  if (!group || group.names.every((name) => WebGAL.animationManager.getAnimations().some((item) => item.name === name))) return;
  return loadAnimationTable().then((table) => Promise.all(group.names.filter((name) => table.has(name)).map(loadCutAnimation)));
}

export function prepareOrdinaryCameraAnimations(scene: IScene, index: number, limit = Infinity) {
  return prepareCutAnimations(ordinaryCameraGroup(scene, index, limit));
}

type CutModel = import('pixi-live2d-display-webgal').Live2DModel;
type Bounds = [number, number, number, number];
interface CrowdEntry {
  scene: IScene;
  index: number;
  actors: CrowdActor[];
  models: Map<string, CutModel>;
  ready: boolean;
  mounting: boolean;
  pending?: Promise<void>;
}

let crowdEntry: CrowdEntry | undefined;
let pendingCut: object | undefined;
let mountCut = false;
let incomingBackground = '';
let cutExitPose: { background: IStageObject; matrix: Matrix } | undefined;

export function loadCameraCutLive2d(stage: PixiStage, url: string, bounds: Bounds, warm = false): Promise<CutModel> {
  return Live2D.Live2DModel.from(url, {
    autoInteract: false,
    autoUpdate: !warm,
    overWriteBounds: { x0: bounds[0], y0: bounds[1], x1: bounds[2], y1: bounds[3] },
  }).then(async (model: CutModel) => {
    const textureResources = model.textures.map((texture) => texture?.baseTexture.resource as { bitmap?: unknown } | undefined);
    if (model.internalModel.textureFlipY === false && textureResources.every((resource) => resource?.bitmap) && isOrdinaryCameraPlayback()) {
      const prepare = stage.currentApp?.renderer.plugins.prepare;
      if (prepare) {
        for (const texture of model.textures) prepare.add(texture);
        await prepare.upload();
      }
    }
    return model;
  });
}

function discardCrowdEntry() {
  const entry = crowdEntry;
  crowdEntry = undefined;
  if (entry) for (const model of entry.models.values()) model.destroy();
}

function prepareCrowdEntry(stage: PixiStage, scene: IScene, index: number, group: ReturnType<typeof ordinaryCameraGroup>) {
  if (crowdEntry?.scene === scene && crowdEntry.index === index) return crowdEntry;
  discardCrowdEntry();
  if (!group?.figures.length || Live2D.isAvailable !== true) return;
  const actors = group.figures.filter(({ id }) => !stage.getStageObjByKey(id));
  const duration = actors[0]?.duration ?? 0;
  if (actors.length < 2 || duration <= 0 || !actors.every((actor) => actor.duration === duration)) return;
  const entry: CrowdEntry = { scene, index, actors, models: new Map(), ready: false, mounting: false };
  crowdEntry = entry;
  entry.pending = Promise.all(actors.map(async ({ id, url }) => {
    if (!stage.assetLoader.resources[url]) await new Promise<void>((resolve) => stage.loadAsset(url, resolve));
    if (crowdEntry !== entry) return;
    const model = await loadCameraCutLive2d(stage, url, [0, 0, 0, 0], true);
    if (crowdEntry === entry) entry.models.set(id, model);
    else model.destroy();
  })).then(() => { entry.ready = entry.models.size === actors.length; }, () => {
    if (crowdEntry === entry) discardCrowdEntry();
  });
  return entry;
}

export function takeCameraCutModel(id: string, url: string, bounds: Bounds): CutModel | undefined {
  const entry = crowdEntry;
  if (!entry?.mounting || !entry.actors.some((actor) => actor.id === id && actor.url === url) || bounds.some(Boolean)) return;
  const model = entry.models.get(id);
  if (model) {
    entry.models.delete(id);
    model.autoUpdate = true;
  }
  return model;
}

export function cancelOrdinaryCameraCut() {
  pendingCut = undefined;
  cutExitPose = undefined;
  discardCrowdEntry();
}

export function isOrdinaryCameraCutPending() {
  return Boolean(pendingCut);
}

export function mountImageInCameraCut(url: string, kind: 'background' | 'figure', duration = 0) {
  return kind === 'background' ? (mountCut && duration <= 1) || incomingBackground === url : mountCut && ordinaryStillImage(url);
}

export function isHardCameraCut() {
  return mountCut;
}

export function captureCameraCutExitPose(incoming: string) {
  if (incomingBackground !== incoming || !ordinaryStillImage(incoming)) return;
  const background = WebGAL.gameplay.pixiStage?.getStageObjByKey('bg-main');
  const container = background?.pixiContainer;
  if (!background || !ordinaryStillImage(background.sourceUrl) || background.sourceUrl === incoming ||
      !container?.children.length) return;
  const pending = WebGAL.gameplay.performController.getPendingPerforms();
  if (pending.some(({ perform, script }) =>
    (script.command === commandType.setCamera && perform.duration > 0) ||
    (script.command === commandType.changeFigure && script.content && script.content !== 'none' && !ordinaryStillImage(script.content)))) return;
  const named = pending.find(({ script }) => script.command === commandType.setAnimation && getStringArgByKey(script, 'target') === 'stage-main');
  const frames = named && WebGAL.animationManager.getAnimations().find((item) => item.name === named.script.content)?.effects;
  if (!frames?.length || frames[0].duration !== 0 || !frames.every((frame) =>
    cameraSameGeometry(cameraGeometry(frame), cameraGeometry(frames[0])) && frame.rotation === frames[0].rotation)) return;
  container.toGlobal({ x: 0, y: 0 });
  cutExitPose = { background, matrix: container.worldTransform.clone() };
}

export function applyCameraCutExitPose() {
  if (!cutExitPose) return;
  const { background, matrix } = cutExitPose;
  cutExitPose = undefined;
  const container = background.pixiContainer;
  if (!background.key.startsWith('bg-main-off') || !container?.parent) return;
  container.parent.toGlobal({ x: 0, y: 0 });
  const local = container.parent.worldTransform.clone().invert().append(matrix);
  container.transform.setFromMatrix(local);
  const { x, y } = container.pivot;
  container.position.set(local.tx + local.a * x + local.c * y, local.ty + local.b * x + local.d * y);
}

export async function advanceOrdinaryCameraCut(advance: () => void | Promise<void>) {
  const { sceneData: data } = WebGAL.sceneManager;
  const stage = WebGAL.gameplay.pixiStage;
  if (!isOrdinaryCameraPlayback() || !stage) return advance();
  if (pendingCut) return;
  const scene = data.currentScene;
  const index = data.currentSentenceId;
  const group = ordinaryCameraGroup(scene, index);
  const animationReady = prepareCutAnimations(group);
  const crowd = prepareCrowdEntry(stage, scene, index, group);
  const previous = WebGAL.stageManager.getViewStageState().bgName;
  const urls = group?.background && group.background !== previous ? [group.background, ...group.images] : undefined;
  const incoming = group?.incoming && group.incoming !== previous ? group.incoming : '';
  const advanceAndPrepare = async () => {
    await advance();
    const next = ordinaryCameraGroup(data.currentScene, data.currentSentenceId);
    void prepareCutAnimations(next)?.catch((error) => console.error(error));
    prepareCrowdEntry(stage, data.currentScene, data.currentSentenceId, next);
  };
  if (!urls && !animationReady && !incoming && !crowd) return advanceAndPrepare();

  const commit = async () => {
    mountCut = Boolean(urls);
    incomingBackground = incoming;
    if (crowd?.ready) crowd.mounting = true;
    try { await advanceAndPrepare(); } finally {
      mountCut = false;
      incomingBackground = '';
      if (crowdEntry === crowd) discardCrowdEntry();
    }
  };
  const missing = (urls ?? [incoming]).filter((url) => url && !stage.assetLoader.resources[url]?.texture);
  if (!missing.length && !animationReady && (!crowd || crowd.ready)) return commit();
  const pending = {};
  pendingCut = pending;
  await new Promise<void>((resolve) => {
    const finish = () => { clearTimeout(timeout); resolve(); };
    const timeout = setTimeout(finish, 5000);
    void Promise.all([animationReady, crowd?.pending, ...missing.map((url) => new Promise<void>((loaded) => stage.loadAsset(url, loaded)))])
      .then(async () => {
        if (pendingCut !== pending || !missing.length) return;
        const prepare = stage.currentApp?.renderer.plugins.prepare;
        if (!prepare) return;
        for (const url of missing) {
          const texture = stage.assetLoader.resources[url]?.texture;
          if (texture) prepare.add(texture);
        }
        await prepare.upload();
      }).then(finish, finish);
  });
  if (pendingCut !== pending) return;
  pendingCut = undefined;
  if (data.currentScene === scene && data.currentSentenceId === index && !WebGAL.sceneManager.lockSceneWrite &&
      !webgalStore.getState().GUI.showTitle) await commit();
}
