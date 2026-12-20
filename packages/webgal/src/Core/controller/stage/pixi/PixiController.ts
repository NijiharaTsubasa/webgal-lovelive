import { offlineExportHost, scheduleAssetMount } from '@/Core/util/offlineExportHost';
import { lightingRuntime } from '@/Core/Modules/lighting/lightingRuntime';
import {
  getFigureBaseX,
  normalizeFigureBounds,
  IFigureAssociatedAnimation,
  IFigureMetadata,
  IFigurePosition,
  ITransform,
} from '@/Core/Modules/stage/stageInterface';
import { Live2D, WebGAL } from '@/Core/WebGAL';
import { baseBlinkParam, baseFocusParam, BlinkParam, FocusParam } from '@/Core/live2DCore';
import { isIOS } from '@/Core/initializeScript';
import { WebGALPixiContainer } from '@/Core/controller/stage/pixi/WebGALPixiContainer';
import { addSpineBgImpl, addSpineFigureImpl } from '@/Core/controller/stage/pixi/spine';
// import { SCREEN_CONSTANTS } from '@/Core/util/constants';
import { logger } from '@/Core/util/logger';
import { v4 as uuid } from 'uuid';
import { cloneDeep, isEqual } from 'lodash';
import * as PIXI from 'pixi.js';
import type { Cubism2InternalModel, Cubism4InternalModel, InternalModel } from 'pixi-live2d-display-webgal';
import { INSTALLED } from 'pixi.js';
import { GifResource } from './GifResource';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { queryStageObjectReferenceBox, type QueryTargetReferenceBoxResult } from './referenceBox';
import { assignPixiTransform } from './stageEffectTransform';
import { createGltfCharacter, gltfCanvasSize, type GltfCharacterRuntime } from '@/Core/Modules/gltf/gltfCharacter';
import { takePreparedGltfCharacter } from '@/Core/Modules/gltf/gltfSceneResidency';
import { GltfCharacterSprite } from './GltfCharacterSprite';
import { webgalStore } from '@/store/store';
import { hasCameraComposition, isCameraOfflineExport, isOrdinaryCameraPlayback, reconcileCameraAnchor } from './cameraStage';
import { cameraPreview } from '@/Core/util/syncWithEditor/runtime/cameraPreview';
import { loadCameraCutLive2d, mountImageInCameraCut, takeCameraCutModel } from '@/Core/controller/gamePlay/ordinaryCameraCut';
import { getAnimateDuration } from '@/Core/Modules/animationFunctions';
import { StageMotion } from './stageMotion';

export interface IAnimationObject {
  setStartState: Function;
  setEndState: Function;
  tickerFunc: PIXI.TickerCallback<number>;
  getEndStateEffect?: Function;
  forceStopWithoutSetEndState?: Function;
}

interface IStageAnimationObject {
  // 一般与作用目标有关
  key: string;
  targetKey?: string;
  animationObject: IAnimationObject;
}

export interface IStageObject {
  // 唯一标识
  uuid: string;
  // 一般与作用目标有关
  key: string;
  pixiContainer: WebGALPixiContainer | null;
  // 相关的源 url
  sourceUrl: string;
  sourceExt: string;
  sourceType: 'img' | 'live2d' | 'spine' | 'gltf' | 'gif' | 'video' | 'stage';
  gltfRuntime?: GltfCharacterRuntime;
  gltfLayoutOnly?: boolean;
  disposeGltf?: () => void;
  spineAnimation?: string;
  /** 创建这个立绘时用的身份，见 syncPixiStageState 的 getFigureIdentity */
  figureIdentity?: string;
  isExiting?: boolean;
  lightingReceiverKey?: string;
}

export interface ILive2DRecord {
  target: string;
  motion: string;
  expression: string;
  blink: BlinkParam;
  focus: FocusParam;
}

// export interface IRegisterTickerOpr {
//   tickerGeneratorFn: (targetKey: string, duration: number) => PIXI.TickerCallback<number>;
//   key: string;
//   target: string;
//   duration: number;
// }

interface SetContainerInitialPositionOptions {
  container: WebGALPixiContainer;
  childContainer: any;
  originalWidth: number;
  originalHeight: number;
  position: IFigurePosition | 'bg';
  isLive2DFigure: boolean;
  overrideBounds?: [number, number, number, number];
  transform?: {
    xOffset?: number;
    yOffset?: number;
    xScale?: number;
    yScale?: number;
  };
  isJsonlFigure?: boolean;
}

interface SpeechTarget {
  key: string;
  members: string[];
}

// @ts-ignore
window.PIXI = PIXI;

INSTALLED.push(GifResource);

export default class PixiStage {
  public static assignTransform<T extends ITransform>(target: T, source?: ITransform, convertAlpha = true) {
    assignPixiTransform(target, source, convertAlpha);
  }

  /**
   * 当前的 PIXI App
   */
  public currentApp: PIXI.Application | null = null;
  public readonly mainStageContainer: WebGALPixiContainer;
  public readonly stageMotion: StageMotion;
  public readonly foregroundEffectsContainer: PIXI.Container;
  public readonly backgroundEffectsContainer: PIXI.Container;
  public readonly figureContainer: PIXI.Container;
  public figureObjects = this.createReactiveList<IStageObject>([]);
  public stageWidth = WebGAL.stageWidth;
  public stageHeight = WebGAL.stageHeight;
  public assetLoader = new PIXI.Loader();
  public readonly backgroundContainer: PIXI.Container;
  public backgroundObjects = this.createReactiveList<IStageObject>([]);
  public mainStageObject: IStageObject;
  /**
   * 添加 Spine 立绘
   * @param key 立绘的标识，一般和立绘位置有关
   * @param url 立绘图片url
   * @param presetPosition
   */
  public addSpineFigure = addSpineFigureImpl.bind(this);
  public addSpineBg = addSpineBgImpl.bind(this);
  // 注册到 Ticker 上的函数
  private stageAnimations = this.createReactiveList<IStageAnimationObject>([]);
  private loadQueue: { url: string; callback: () => void; name?: string }[] = [];
  private live2dFigureRecorder: Array<ILive2DRecord> = [];
  // 存储当前口型值，用于在motion更新后重新应用
  private currentMouthValues: Map<string, number> = new Map();
  private boundMouthModels = new WeakSet<InternalModel>();
  private dialogueSpeechTarget: SpeechTarget | undefined;
  private startedDialogueSpeechTarget: SpeechTarget | undefined;
  private vocalSpeechTarget: SpeechTarget | undefined;
  // Offline envelopes can outlast the dialogue that selected their members.
  private exportSpeechTargets = new Map<string, SpeechTarget>();
  // 锁定变换对象（对象可能正在执行动画，不能应用变换）
  private lockTransformTarget: Array<string> = [];
  // 手动请求渲染防抖标记
  private isRenderPending = false;
  // 更新 ticker 状态的防抖标记
  private isTickerUpdatePending = false;
  private stageEffectsAnimating = false;
  private lightingPresentationActive = true;
  private referenceBoxWaiters = new Map<string, Set<() => void>>();

  /**
   * 暂时没用上，以后可能用
   * @private
   */
  private MAX_TEX_COUNT = 10;

  private figureCash: any;
  public constructor() {
    const app = new PIXI.Application({
      backgroundAlpha: 0,
      preserveDrawingBuffer: true,
      autoStart: false,
    });
    // @ts-ignore

    window.PIXIapp = this; // @ts-ignore
    window.__PIXI_APP__ = app;
    // 清空原节点
    const pixiContainer = document.getElementById('pixiContianer');
    if (pixiContainer) {
      pixiContainer.innerHTML = '';
      pixiContainer.appendChild(app.view);
    }

    // 设置样式
    app.renderer.view.style.position = 'absolute';
    app.renderer.view.style.display = 'block';
    app.renderer.view.id = 'pixiCanvas';
    // @ts-ignore
    app.renderer.autoResize = true;
    app.renderer.resize(this.stageWidth, this.stageHeight);
    if (isIOS) {
      app.renderer.view.style.zIndex = '-5';
    }

    // 添加主舞台容器
    this.mainStageContainer = new WebGALPixiContainer();
    // 设置可排序
    this.mainStageContainer.sortableChildren = true;
    this.mainStageContainer.setBaseX(this.stageWidth / 2);
    this.mainStageContainer.setBaseY(this.stageHeight / 2);
    this.mainStageContainer.pivot.set(this.stageWidth / 2, this.stageHeight / 2);

    this.mainStageObject = {
      uuid: uuid(),
      key: 'stage-main',
      pixiContainer: this.mainStageContainer,
      sourceUrl: '',
      sourceType: 'stage',
      sourceExt: '',
    };

    // 添加 4 个 Container 用于做渲染
    this.foregroundEffectsContainer = new PIXI.Container(); // 前景特效
    this.foregroundEffectsContainer.zIndex = 3;
    this.figureContainer = new PIXI.Container();
    this.figureContainer.sortableChildren = true; // 允许立绘启用 z-index
    this.figureContainer.zIndex = 2;
    this.backgroundEffectsContainer = new PIXI.Container(); // 背景特效
    this.backgroundEffectsContainer.zIndex = 1;
    this.backgroundContainer = new PIXI.Container();
    this.backgroundContainer.zIndex = 0;
    this.mainStageContainer.addChild(
      this.foregroundEffectsContainer,
      this.figureContainer,
      this.backgroundEffectsContainer,
      this.backgroundContainer,
    );
    this.currentApp = app;
    this.stageMotion = new StageMotion(this, app);
    if (!offlineExportHost) app.ticker.add(this.updateStageEffects, this, PIXI.UPDATE_PRIORITY.LOW + 1);
    let showTitle = webgalStore.getState().GUI.showTitle;
    webgalStore.subscribe(() => {
      const nextShowTitle = webgalStore.getState().GUI.showTitle;
      if (nextShowTitle === showTitle) return;
      showTitle = nextShowTitle;
      this.updateTickerStatus();
    });
    // loader 防死
    const reload = () => {
      setTimeout(reload, 500);
      this.callLoader();
    };
    reload();
    this.initialize();
    this.requestRender();
  }

  public requestRender() {
    if (this.isRenderPending) return;
    this.isRenderPending = true;

    requestAnimationFrame(() => {
      this.isRenderPending = false;
      if (webgalStore.getState().GUI.showTitle || !this.lightingPresentationActive) return;
      if (!this.currentApp?.ticker.started) {
        this.updateStageEffects();
        this.currentApp?.render();
      }
    });
  }

  public requestLightingRender() {
    this.updateTickerStatus();
    this.requestRender();
  }

  public requestCameraDepthRender() {
    this.updateTickerStatus();
    this.requestRender();
  }

  public setLightingPresentationActive(active: boolean) {
    this.lightingPresentationActive = active;
    this.requestLightingRender();
  }

  private updateStageEffects() {
    if (offlineExportHost) return;
    this.stageMotion.refresh();
    cameraPreview.drawDepth(this);
    lightingRuntime?.refresh();
    const animating = Boolean(cameraPreview.depthMove) || this.stageMotion.hasAnimation() || (lightingRuntime?.needsAnimation() ?? false);
    if (this.stageEffectsAnimating === animating) return;
    this.stageEffectsAnimating = animating;
    this.updateTickerStatus();
  }

  public getFigureObjects() {
    return this.figureObjects;
  }

  public getAllLockedObject() {
    return this.lockTransformTarget;
  }

  public hasNonCameraAnimation(target: string): boolean {
    return this.stageAnimations.some((item) => item.targetKey === target && !item.key.startsWith('camera:'));
  }

  /**
   * 注册动画
   * @param animationObject
   * @param key
   * @param target
   */
  public registerAnimation(animationObject: IAnimationObject | null, key: string, target = 'default') {
    if (!animationObject) return;
    this.stageAnimations.push({ animationObject, key: key, targetKey: target });
    // 上锁
    this.lockStageObject(target);
    animationObject.setStartState();
    this.currentApp?.ticker.add(animationObject.tickerFunc);
  }

  /**
   * 移除动画
   * @param key
   */
  public removeAnimationByIndex(index: number) {
    if (index >= 0) {
      const thisTickerFunc = this.stageAnimations[index];
      this.currentApp?.ticker.remove(thisTickerFunc.animationObject.tickerFunc);
      thisTickerFunc.animationObject.setEndState();
      this.unlockStageObject(thisTickerFunc.targetKey ?? 'default');
      this.stageAnimations.splice(index, 1);
    }
  }

  public removeAnimationWithoutSetEndState(key: string) {
    const index = this.stageAnimations.findIndex((e) => e.key === key);
    if (index >= 0) {
      const thisTickerFunc = this.stageAnimations[index];
      this.currentApp?.ticker.remove(thisTickerFunc.animationObject.tickerFunc);
      if (thisTickerFunc.animationObject.forceStopWithoutSetEndState) {
        thisTickerFunc.animationObject.forceStopWithoutSetEndState();
      }
      this.unlockStageObject(thisTickerFunc.targetKey ?? 'default');
      this.stageAnimations.splice(index, 1);
    }
  }

  public removeAllAnimations() {
    while (this.stageAnimations.length > 0) {
      this.removeAnimationByIndex(0);
    }
  }

  public removeAnimation(key: string) {
    const index = this.stageAnimations.findIndex((e) => e.key === key);
    this.removeAnimationByIndex(index);
  }

  public removeAnimationByTargetKey(targetKey: string) {
    let index = this.stageAnimations.findIndex((e) => e.targetKey === targetKey);
    while (index !== -1) {
      this.removeAnimationByIndex(index);
      index = this.stageAnimations.findIndex((e) => e.targetKey === targetKey);
    }
  }

  // eslint-disable-next-line max-params
  public performMouthSyncAnimation(
    key: string,
    targetAnimation: IFigureAssociatedAnimation | undefined,
    mouthState: string,
    _presetPosition: string,
  ) {
    const members = this.speechMembers(key);
    if (members.length !== 1 || members[0] !== key) {
      const items = stageStateManager.getCalculationStageState().figureAssociatedAnimation;
      for (const id of members) {
        this.performFigureMouthSyncAnimation(id, items.find(item => item.targetId === id), mouthState);
      }
      return;
    }
    this.performFigureMouthSyncAnimation(key, targetAnimation, mouthState);
  }

  private performFigureMouthSyncAnimation(
    key: string,
    targetAnimation: IFigureAssociatedAnimation | undefined,
    mouthState: string,
  ) {
    if (!targetAnimation) return;
    const target = this.getStageObjByKey(key);
    if (!target?.pixiContainer || target.sourceType === 'live2d' || target.sourceType === 'gltf') return;
    const currentFigure = target.pixiContainer;
    const mouthTextureUrls: any = {
      open: targetAnimation.mouthAnimation.open,
      half_open: targetAnimation.mouthAnimation.halfOpen,
      closed: targetAnimation.mouthAnimation.close,
    };

    // Load mouth texture (reuse if already loaded)
    const url = mouthTextureUrls[mouthState];
    if (!url || /[\\/]$/.test(url)) return;
    this.loadAsset(url, () => {
      const texture = this.assetLoader.resources[url]?.texture;
      const sprite = currentFigure?.children?.[0] as PIXI.Sprite;
      if (!texture || !sprite) {
        return;
      }
      sprite.texture = texture;
      this.requestRender();
    });
  }

  // eslint-disable-next-line max-params
  public performBlinkAnimation(
    key: string,
    targetAnimation: IFigureAssociatedAnimation,
    blinkState: string,
    presetPosition: string,
  ) {
    const target = this.getStageObjByKey(key);
    if (!target?.pixiContainer || target.sourceType === 'live2d' || target.sourceType === 'gltf') return;
    const currentFigure = target.pixiContainer;
    const blinkTextureUrls: any = {
      open: targetAnimation.blinkAnimation.open,
      closed: targetAnimation.blinkAnimation.close,
    };

    // Load eye texture (reuse if already loaded)
    const url = blinkTextureUrls[blinkState];
    if (!url || /[\\/]$/.test(url)) return;
    this.loadAsset(url, () => {
      const texture = this.assetLoader.resources[url]?.texture;
      const sprite = currentFigure?.children?.[0] as PIXI.Sprite;
      if (!texture || !sprite) {
        return;
      }
      sprite.texture = texture;
      this.requestRender();
    });
  }

  /**
   * 添加背景
   * @param key 背景的标识，一般和背景类型有关
   * @param url 背景图片url
   */
  public addBg(key: string, url: string) {
    // const loader = this.assetLoader;
    const loader = this.assetLoader;
    // 准备用于存放这个背景的 Container
    const thisBgContainer = new WebGALPixiContainer();

    // 是否有相同 key 的背景
    const setBgIndex = this.backgroundObjects.findIndex((e) => e.key === key);
    const isBgSet = setBgIndex >= 0;

    // 已经有一个这个 key 的背景存在了
    if (isBgSet) {
      // 挤占
      this.removeStageObjectByKey(key);
    }

    // 挂载
    this.backgroundContainer.addChild(thisBgContainer);
    const bgUuid = uuid();
    const setting = stageStateManager.getViewStageState().animationSettings.find((entry) => entry.target === key);
    const duration = setting?.enterAnimationName ? getAnimateDuration(setting.enterAnimationName) : setting?.enterDuration ?? Infinity;
    const immediate = mountImageInCameraCut(url, 'background', duration) && Boolean(loader.resources[url]?.texture);
    const sourceExt = this.getExtName(url);
    this.backgroundObjects.push({
      uuid: bgUuid,
      key: key,
      pixiContainer: thisBgContainer,
      sourceUrl: url,
      sourceType: sourceExt === 'gif' ? 'gif' : 'img',
      sourceExt,
    });

    // 完成图片加载后执行的函数
    const setup = () => {
      const mount = async () => {
        const texture = loader.resources?.[url]?.texture;
        if (texture && this.getStageObjByUuid(bgUuid)) {
          const resource = texture.baseTexture.resource;
          if (((duration > 1 && !immediate) || !isOrdinaryCameraPlayback()) && sourceExt !== 'gif' &&
              resource instanceof PIXI.ImageResource && typeof createImageBitmap === 'function') {
            resource.createBitmap = true;
            resource.preserveBitmap = true;
            await resource.process().catch(() => { resource.createBitmap = false; });
            if (!this.getStageObjByUuid(bgUuid)) return;
          }
          /**
           * 重设大小
           */
          const bgSprite = new PIXI.Sprite(texture);
          this.setContainerInitialPosition({
            container: thisBgContainer,
            childContainer: bgSprite,
            originalWidth: texture.width,
            originalHeight: texture.height,
            position: 'bg',
            isLive2DFigure: false,
          });
          this.requestRender();
        }
      };
      if (loader.resources[url]?.texture && immediate) void mount();
      else scheduleAssetMount(mount);
    };

    /**
     * 加载器部分
     */
    this.cacheGC();
    if (!loader.resources?.[url]?.texture) {
      this.loadAsset(url, setup);
    } else {
      // 复用
      setup();
    }
  }

  /**
   * 添加视频背景
   * @param key 背景的标识，一般和背景类型有关
   * @param url 背景图片url
   */
  public addVideoBg(key: string, url: string) {
    const loader = this.assetLoader;
    // 准备用于存放这个背景的 Container
    const thisBgContainer = new WebGALPixiContainer();

    // 是否有相同 key 的背景
    const setBgIndex = this.backgroundObjects.findIndex((e) => e.key === key);
    const isBgSet = setBgIndex >= 0;

    // 已经有一个这个 key 的背景存在了
    if (isBgSet) {
      // 挤占
      this.removeStageObjectByKey(key);
    }

    // 挂载
    this.backgroundContainer.addChild(thisBgContainer);
    const bgUuid = uuid();
    this.backgroundObjects.push({
      uuid: bgUuid,
      key: key,
      pixiContainer: thisBgContainer,
      sourceUrl: url,
      sourceType: 'video',
      sourceExt: this.getExtName(url),
    });

    // 完成加载后执行的函数
    const setup = () => {
      // TODO：找一个更好的解法，现在的解法是无论是否复用原来的资源，都设置一个延时以让动画工作正常！

      scheduleAssetMount(() => {
        console.debug('start loaded video: ' + url);
        const video = document.createElement('video');
        const videoResource = new PIXI.VideoResource(video);
        videoResource.src = url;
        videoResource.source.preload = 'auto';
        videoResource.source.muted = true;
        videoResource.source.loop = true;
        videoResource.source.autoplay = true;
        videoResource.source.src = url;
        // @ts-ignore
        const texture = PIXI.Texture.from(videoResource);
        if (texture && this.getStageObjByUuid(bgUuid)) {
          /**
           * 重设大小
           */
          texture.baseTexture.resource.load().then(() => {
            const bgSprite = new PIXI.Sprite(texture);
            this.setContainerInitialPosition({
              container: thisBgContainer,
              childContainer: bgSprite,
              originalWidth: videoResource.source.videoWidth,
              originalHeight: videoResource.source.videoHeight,
              position: 'bg',
              isLive2DFigure: false,
            });
          });
        }
      });
    };

    /**
     * 加载器部分
     */
    this.cacheGC();
    if (!loader.resources?.[url]?.texture) {
      this.loadAsset(url, setup);
    } else {
      // 复用
      setup();
    }
  }

  /**
   * 添加立绘
   * @param key 立绘的标识，一般和立绘位置有关
   * @param url 立绘图片url
   * @param presetPosition
   */
  public addFigure(key: string, url: string, presetPosition: IFigurePosition = 'center') {
    const loader = this.assetLoader;
    // 准备用于存放这个立绘的 Container
    const thisFigureContainer = new WebGALPixiContainer();

    // 是否有相同 key 的立绘
    const setFigIndex = this.figureObjects.findIndex((e) => e.key === key);
    const isFigSet = setFigIndex >= 0;

    // 已经有一个这个 key 的立绘存在了
    if (isFigSet) {
      this.removeStageObjectByKey(key);
    }

    this.applyFigureMetadata(thisFigureContainer, key);

    // 挂载
    this.figureContainer.addChild(thisFigureContainer);
    const figureUuid = uuid();
    const sourceExt = this.getExtName(url);
    this.figureObjects.push({
      uuid: figureUuid,
      key: key,
      pixiContainer: thisFigureContainer,
      sourceUrl: url,
      sourceType: sourceExt === 'gif' ? 'gif' : 'img',
      sourceExt,
    });
    // 完成图片加载后执行的函数
    const setup = () => {
      // TODO：找一个更好的解法，现在的解法是无论是否复用原来的资源，都设置一个延时以让动画工作正常！
      const mount = () => {
        const texture = loader.resources?.[url]?.texture;
        if (texture && this.getStageObjByUuid(figureUuid)) {
          /**
           * 重设大小
           */
          const figureSprite = new PIXI.Sprite(texture);
          this.setContainerInitialPosition({
            container: thisFigureContainer,
            childContainer: figureSprite,
            originalWidth: texture.width,
            originalHeight: texture.height,
            position: presetPosition,
            isLive2DFigure: false,
          });
          this.notifyTargetReferenceBoxChanged(key);
          this.requestRender();
        }
      };
      if (loader.resources[url]?.texture && mountImageInCameraCut(url, 'figure')) mount();
      else scheduleAssetMount(mount);
    };

    /**
     * 加载器部分
     */
    this.cacheGC();
    if (!loader.resources?.[url]?.texture) {
      this.loadAsset(url, setup);
    } else {
      // 复用
      setup();
    }
  }

  // 聚合模型
  /* eslint-disable complexity */
  public flushGltfTextures() {
    for (const figure of this.figureObjects) {
      if (!figure.gltfRuntime?.isActive) continue;
      for (const child of figure.pixiContainer?.children ?? []) {
        const renderer = this.currentApp?.renderer;
        if (child instanceof GltfCharacterSprite && renderer instanceof PIXI.Renderer) renderer.texture.bind(child.texture.baseTexture);
      }
    }
  }

  public renderGltfPoses() {
    for (const figure of this.figureObjects) {
      if (!figure.gltfRuntime?.isActive) continue;
      figure.gltfRuntime.renderCurrentPose();
      for (const child of figure.pixiContainer?.children ?? []) {
        if (child instanceof GltfCharacterSprite) child.texture.baseTexture.update();
      }
    }
  }

  public addGltfFigure(key: string, url: string, presetPosition: IFigurePosition = 'center', gltfLayoutOnly = false) {
    this.removeStageObjectByKey(key);
    const container = new WebGALPixiContainer();
    this.applyFigureMetadata(container, key);
    const object: IStageObject = {
      uuid: uuid(),
      key,
      sourceUrl: url,
      sourceExt: 'json',
      sourceType: 'gltf',
      gltfLayoutOnly,
      pixiContainer: container,
    };
    this.figureContainer.addChild(container);
    this.figureObjects.push(object);
    const bounds = stageStateManager.getViewStageState().live2dMotion.find((item) => item.target === key)?.overrideBounds;
    const layoutSprite = (sprite: GltfCharacterSprite) => {
      this.setContainerInitialPosition({
        container,
        childContainer: sprite,
        originalWidth: sprite.width,
        originalHeight: sprite.height,
        position: presetPosition,
        isLive2DFigure: true,
        overrideBounds: bounds,
      });
      if (!['left', 'right', 'center'].includes(presetPosition)) {
        container.setBaseX(sprite.getBaseX(presetPosition, this.stageWidth));
      }
    };
    if (gltfLayoutOnly) {
      // Match the real canvas footprint without creating a renderer or loading a model.
      const { width, height } = gltfCanvasSize(this.stageWidth, this.stageHeight);
      const placeholder = PIXI.Texture.EMPTY.clone();
      placeholder.orig = new PIXI.Rectangle(0, 0, width, height);
      object.disposeGltf = () => placeholder.destroy(false);
      layoutSprite(new GltfCharacterSprite(placeholder, bounds));
      return;
    }
    let disposed = false;
    let texture: PIXI.Texture | undefined;
    let runtime: GltfCharacterRuntime | undefined;
    let windForFrame: ReturnType<StageMotion['wind']['bindCharacter']> | undefined;
    const app = this.currentApp;
    const tick = () => {
      if (disposed || !runtime || !texture || !runtime.isActive) return;
      try {
        const render = offlineExportHost?.shouldRenderGltfFrames?.() !== false;
        const speed = app?.ticker.speed ?? 1;
        const delta = ((app?.ticker.elapsedMS ?? 0) * speed) / 1000;
        if (!object.isExiting) {
          this.stageMotion.updateCharacterPose(object.key, runtime)?.catch(error => logger.error('glTF pose failed', error));
        }
        runtime.update(delta, render, !object.isExiting ? windForFrame?.(delta, speed) : undefined);
        if (render) texture.baseTexture.update();
      } catch (error) {
        logger.error('glTF character update failed', error);
        object.disposeGltf?.();
        if (this.getStageObjByUuid(object.uuid)) this.removeStageObjectByKey(object.key);
      }
    };
    object.disposeGltf = () => {
      if (disposed) return;
      disposed = true;
      app?.ticker.remove(tick);
      try {
        runtime?.dispose();
      } catch (error) {
        logger.error('glTF character disposal failed', error);
      } finally {
        runtime = undefined;
        object.gltfRuntime = undefined;
        texture?.destroy(true);
        texture = undefined;
      }
    };
    // A container may also be destroyed by an owner other than removeStageObjectByKey.
    container.once('destroyed', object.disposeGltf);
    const initialState = stageStateManager.getViewStageState();
    const prepared = takePreparedGltfCharacter(key, url, presetPosition, normalizeFigureBounds(bounds));
    const attach = async (loaded: GltfCharacterRuntime, alreadyPrepared = false) => {
        if (disposed || !this.getStageObjByUuid(object.uuid)) {
          loaded.dispose();
          return;
        }
        runtime = loaded;
        object.gltfRuntime = loaded;
        // Retiring objects retain their own runtime, and must never consume a new figure's state.
        if (!object.isExiting) {
          const state = stageStateManager.getViewStageState();
          loaded.setMotion(state.live2dMotion.find((item) => item.target === object.key)?.motion ?? '');
          loaded.setExpression(state.live2dExpression.find((item) => item.target === object.key)?.expression ?? '');
          loaded.setFocus({ ...baseFocusParam,
            ...state.live2dFocus.find((item) => item.target === object.key)?.focus });
          loaded.setBlinkParameters({
            ...baseBlinkParam,
            ...state.live2dBlink.find((item) => item.target === object.key)?.blink,
          });
          const mouth = this.getCurrentMouthValue(object.key);
          loaded.setMouth(mouth === null ? null : mouth < 50 ? 0 : Math.min(1, (mouth - 50) / 50));
        }
        if (!object.isExiting) {
          const pendingPose = this.stageMotion.updateCharacterPose(object.key, loaded);
          if (pendingPose) await pendingPose;
        }
        if (!alreadyPrepared) await loaded.prepare();
        if (disposed || !this.getStageObjByUuid(object.uuid)) {
          object.disposeGltf?.();
          return;
        }
        // Prepared actors may have been warmed before the latest Focus command.
        loaded.update(0);
        // A retiring sprite keeps its uploaded image while this canvas changes owners.
        // Give each lease its own Pixi texture instead of the canvas-keyed cache.
        texture = new PIXI.Texture(new PIXI.BaseTexture(loaded.canvas));
        const sprite = new GltfCharacterSprite(texture, bounds);
        Object.assign(sprite, { portraitSource: loaded.portraitSource });
        windForFrame = this.stageMotion.wind.bindCharacter(key, sprite);
        layoutSprite(sprite);
        texture.baseTexture.update();
        app?.ticker.add(tick);
        this.notifyTargetReferenceBoxChanged(object.key);
        this.requestRender();
      };
    const failed = (error: unknown) => {
        object.disposeGltf?.();
        // Remove only this failed instance, including if it was renamed for its exit.
        if (this.getStageObjByUuid(object.uuid)) this.removeStageObjectByKey(object.key);
        offlineExportHost?.characterFailed(error);
        logger.error('glTF character load failed', error);
      };
    if (prepared) void attach(prepared, true).catch(failed);
    else void createGltfCharacter(url, this.stageWidth, this.stageHeight, {
      motion: initialState.live2dMotion.find(item => item.target === key)?.motion ?? '',
      expression: initialState.live2dExpression.find(item => item.target === key)?.expression ?? '',
      focus: { ...baseFocusParam, ...initialState.live2dFocus.find(item => item.target === key)?.focus },
    }).then(loaded => attach(loaded)).catch(failed);
  }

  public async addJsonlFigure(key: string, jsonlPath: string, presetPosition: IFigurePosition = 'center') {
    console.log('正在使用聚合模型');
    if (Live2D.isAvailable !== true) return;

    const container = new WebGALPixiContainer();
    const figureUuid = uuid();

    const index = this.figureObjects.findIndex((e) => e.key === key);
    if (index >= 0) {
      this.removeStageObjectByKey(key);
    }

    this.applyFigureMetadata(container, key);

    this.figureContainer.addChild(container);
    this.figureObjects.push({
      uuid: figureUuid,
      key,
      pixiContainer: container,
      sourceUrl: jsonlPath,
      sourceExt: 'jsonl',
      sourceType: 'live2d',
    });

    try {
      const response = await fetch(jsonlPath);
      const jsonlText = await response.text();
      const lines = jsonlText.split('\n').filter(Boolean);

      // const paths: string[] = [];
      const modelConfigs: {
        path: string;
        id?: string;
        x?: number;
        y?: number;
        xscale?: number;
        yscale?: number;
      }[] = [];
      let paramImport: number | null = null; // 用于存储 import 参数
      const jsonlBaseDir = jsonlPath.substring(0, jsonlPath.lastIndexOf('/') + 1);

      for (const line of lines) {
        try {
          const obj = JSON.parse(line);
          // 解析 import 参数
          // ✅ 判断是否是最后一行的汇总参数（有 motions 或 expressions）
          if (obj?.motions || obj?.expressions) {
            if (obj?.import !== undefined) {
              paramImport = Number(obj.import);
              console.info('检测到汇总 import 参数:', paramImport);
            }
            continue; // ✨不要当作模型行处理！
          }
          if (obj?.path) {
            let fullPath = obj.path;
            if (!obj.path.startsWith('game/')) {
              fullPath = jsonlBaseDir + obj.path.replace(/^\.\//, '');
            }

            modelConfigs.push({
              path: fullPath,
              id: obj.id,
              x: obj.x,
              y: obj.y,
              xscale: obj.xscale,
              yscale: obj.yscale,
            });
          }
        } catch (e) {
          console.warn('JSONL parse error in line:', line);
        }
      }

      if (modelConfigs.length === 0) {
        console.warn('No valid paths in jsonl:', jsonlPath);
        return;
      }

      const currentMotionFromState = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
      let overrideBounds: [number, number, number, number] = currentMotionFromState?.overrideBounds ?? [0, 0, 0, 0];

      const models: any[] = [];
      const loadModelResults = await Promise.allSettled(
        modelConfigs.map((config) => {
          return Live2D.Live2DModel.from(config.path, {
            autoInteract: false,
            overWriteBounds: {
              x0: overrideBounds[0],
              y0: overrideBounds[1],
              x1: overrideBounds[2],
              y1: overrideBounds[3],
            },
          });
        }),
      ).catch((e) => {
        console.error('addJsonlFigure 加载模型失败:', e);
      });

      if (!loadModelResults) return;

      for (let i = 0; i < loadModelResults.length; i++) {
        const result = loadModelResults[i];
        if (result.status !== 'fulfilled') {
          console.warn(`JSONL 第${i}个模型加载失败, 原因: ${result.reason}`);
          continue;
        }
        const { x, y, xscale, yscale } = modelConfigs[i];
        const modelPath = modelConfigs[i].path;
        const model = result.value;
        if (!model) continue;
        Object.assign(model.internalModel, { bfxPartIndex: i });
        // 暂时隐藏模型，等全部模型加载后再统一显示
        model.visible = false;
        this.setContainerInitialPosition({
          container: container,
          childContainer: model,
          originalWidth: model.width,
          originalHeight: model.height,
          position: presetPosition,
          isLive2DFigure: true,
          overrideBounds: overrideBounds,
          transform: { xOffset: x, yOffset: y, xScale: xscale, yScale: yscale },
          isJsonlFigure: true,
        });
        this.bindLive2dMouth(model.internalModel, key);
        models.push(model);

        // 每个模型加载完立刻设置 PARAM_IMPORT
        if (paramImport !== null) {
          try {
            model.internalModel?.coreModel?.setParamFloat?.('PARAM_IMPORT', paramImport);
            console.info(`✅ 设置 PARAM_IMPORT = ${paramImport} 给模型: ${modelPath}`);
          } catch (e) {
            console.warn(`❌ 设置 PARAM_IMPORT 失败 (${modelPath})`, e);
          }
        }
      }

      // 应用从状态中读取的 motion 和 expression
      const motionFromState = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
      const expressionFromState = stageStateManager.getViewStageState().live2dExpression.find((e) => e.target === key);
      const blinkFromState = stageStateManager.getViewStageState().live2dBlink.find((e) => e.target === key);
      const focusFromState = stageStateManager.getViewStageState().live2dFocus.find((e) => e.target === key);
      const motionToSet = motionFromState?.motion ?? '';
      const expressionToSet = expressionFromState?.expression ?? '';
      const blinkToSet = { ...baseBlinkParam, ...(blinkFromState?.blink ?? {}) };
      const focusToSet = { ...baseFocusParam, ...(focusFromState?.focus ?? {}) };

      for (const model of models) {
        if (motionToSet) {
          // @ts-ignore
          model.motion(motionToSet, 0, 3);
        }
        if (expressionToSet) {
          // @ts-ignore
          model.expression(expressionToSet);
        }
        // 统一显示模型
        model.visible = true;
      }

      if (motionToSet) this.updateL2dMotionByKey(key, motionToSet);
      if (expressionToSet) this.updateL2dExpressionByKey(key, expressionToSet);
    } catch (e) {
      console.error('addJsonlFigure 加载失败:', e);
    }
  }
  /* eslint-disable complexity */
  // 添加视频模型
  public addVideoFigure(key: string, url: string, presetPosition: IFigurePosition = 'center') {
    const thisFigureContainer = new WebGALPixiContainer();

    // 移除已有相同 key 的立绘
    const existingIndex = this.figureObjects.findIndex((e) => e.key === key);
    if (existingIndex >= 0) {
      this.removeStageObjectByKey(key);
    }

    this.applyFigureMetadata(thisFigureContainer, key);

    // 添加容器到舞台
    this.figureContainer.addChild(thisFigureContainer);

    // 注册到立绘对象列表
    const figureUuid = uuid();
    this.figureObjects.push({
      uuid: figureUuid,
      key,
      pixiContainer: thisFigureContainer,
      sourceUrl: url,
      sourceType: 'video',
      sourceExt: this.getExtName(url),
    });

    // 延迟一帧加载避免卡顿
    scheduleAssetMount(() => {
      const video = document.createElement('video');
      video.src = url;
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = 'auto';

      // 创建 PIXI texture
      const texture = PIXI.Texture.from(video);
      const sprite = new PIXI.Sprite(texture);

      // 加载后获取原始宽高
      video.onloadedmetadata = () => {
        this.setContainerInitialPosition({
          container: thisFigureContainer,
          childContainer: sprite,
          originalWidth: video.videoWidth,
          originalHeight: video.videoHeight,
          position: presetPosition,
          isLive2DFigure: false,
        });
      };

      // 错误处理
      video.onerror = (e) => {
        console.error('视频加载失败喵！', e);
      };
    });
  }

  /**
   * 添加 wmdl 立绘
   * @param key 立绘的标识，一般和立绘位置有关
   * @param url
   * @param presetPosition
   */
  // eslint-disable-next-line max-params
  public addWmdlFigure(key: string, url: string, presetPosition: IFigurePosition) {
    if (Live2D.isAvailable !== true) return;
    try {
      this.figureCash.push(url);

      const loader = this.assetLoader;
      // 准备用于存放这个立绘的 Container
      const thisFigureContainer = new WebGALPixiContainer();
      thisFigureContainer.sortableChildren = true;

      // 是否有相同 key 的立绘
      const setFigIndex = this.figureObjects.findIndex((e) => e.key === key);
      const isFigSet = setFigIndex >= 0;

      // 已经有一个这个 key 的立绘存在了
      if (isFigSet) {
        this.removeStageObjectByKey(key);
      }

      this.applyFigureMetadata(thisFigureContainer, key);
      // 挂载
      this.figureContainer.addChild(thisFigureContainer);
      const figureUuid = uuid();
      this.figureObjects.push({
        uuid: figureUuid,
        key: key,
        pixiContainer: thisFigureContainer,
        sourceUrl: url,
        sourceType: 'live2d',
        sourceExt: 'wmdl',
      });
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const instance = this;

      const setup = (stage: PixiStage) => {
        if (thisFigureContainer && this.getStageObjByUuid(figureUuid)) {
          (async function () {
            const response = await fetch(url);
            const dataText = await response.text();
            const wmdlConfig: {
              modelRelativePath?: string;
              subModels?: Array<{
                modelRelativePath?: string;
                offsetX?: number;
                offsetY?: number;
              }>;
            } = JSON.parse(dataText);

            // live2dBounds
            let overrideBounds: [number, number, number, number] = [0, 0, 0, 0];
            const mot = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
            if (mot?.overrideBounds) {
              overrideBounds = mot.overrideBounds;
            }
            console.log(overrideBounds);

            let animation_index = 0;
            let priority_number = 3;

            // 整理主模型和子模型信息
            const modelInfos: Array<{
              modelRelativePath: string;
              offsetX: number;
              offsetY: number;
            }> = [];
            if (wmdlConfig.modelRelativePath) {
              modelInfos.push({
                modelRelativePath: wmdlConfig.modelRelativePath,
                offsetX: 0,
                offsetY: 0,
              });
            }
            if (wmdlConfig.subModels) {
              wmdlConfig.subModels.forEach((subModel) => {
                if (subModel.modelRelativePath) {
                  modelInfos.push({
                    modelRelativePath: subModel.modelRelativePath,
                    offsetX: subModel.offsetX ?? 0,
                    offsetY: subModel.offsetY ?? 0,
                  });
                }
              });
            }

            const models: any[] = [];
            const wmdlBaseDir = url.substring(0, url.lastIndexOf('/') + 1);

            const loadResult = await Promise.allSettled(
              modelInfos.map((modelInfo) =>
                Live2D.Live2DModel.from(wmdlBaseDir + modelInfo.modelRelativePath, {
                  autoInteract: false,
                  overWriteBounds: {
                    x0: overrideBounds[0],
                    y0: overrideBounds[1],
                    x1: overrideBounds[2],
                    y1: overrideBounds[3],
                  },
                }),
              ),
            ).catch((err) => {
              console.error(`WMDL 模型加载失败: ${err}`);
            });

            if (!loadResult) return;

            for (let i = 0; i < loadResult.length; i++) {
              const result = loadResult[i];
              if (result.status !== 'fulfilled') {
                console.warn(`WMDL 第${i}个模型加载失败, 原因: ${result.reason}`);
                continue;
              }
              const modelInfo = modelInfos[i];
              const model = result.value;
              Object.assign(model.internalModel, { bfxPartIndex: i });
              model.zIndex = i;
              stage.setContainerInitialPosition({
                container: thisFigureContainer,
                childContainer: model,
                originalWidth: model.width,
                originalHeight: model.height,
                position: presetPosition,
                isLive2DFigure: true,
                overrideBounds: overrideBounds,
                transform: {
                  xOffset: modelInfo.offsetX,
                  yOffset: modelInfo.offsetY,
                },
              });

              instance.bindLive2dMouth(model.internalModel, key);

              model.visible = false; // 先隐藏，等全部模型加载完再显示
              models.push(model);
            }

            // motion
            let motionToSet = '';
            const motionFromState = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
            if (motionFromState) {
              motionToSet = motionFromState.motion;
            }
            instance.updateL2dMotionByKey(key, motionToSet);

            // expression
            let expressionToSet = '';
            const expressionFromState = stageStateManager
              .getViewStageState()
              .live2dExpression.find((e) => e.target === key);
            if (expressionFromState) {
              expressionToSet = expressionFromState.expression;
            }
            instance.updateL2dExpressionByKey(key, expressionToSet);

            // blink
            let blinkToSet: BlinkParam = baseBlinkParam;
            const blinkFromState = stageStateManager.getViewStageState().live2dBlink.find((e) => e.target === key);
            if (blinkFromState) {
              blinkToSet = { ...blinkToSet, ...blinkFromState.blink };
            }
            instance.updateL2dBlinkByKey(key, blinkToSet);

            // focus
            let focusToSet: FocusParam = baseFocusParam;
            const focusFromState = stageStateManager.getViewStageState().live2dFocus.find((e) => e.target === key);
            if (focusFromState) {
              focusToSet = { ...focusToSet, ...focusFromState.focus };
            }
            instance.updateL2dFocusByKey(key, focusToSet);

            // 全部模型加载完毕，显示它们
            models.forEach((model) => {
              model.visible = true;
              model.motion(motionToSet, animation_index, priority_number);
              model.expression(expressionToSet);
              model.internalModel?.setBlinkParam(blinkToSet);
              model.internalModel?.focusController?.focus(focusToSet.x, focusToSet.y, focusToSet.instant);
            });
            // lip-sync is still a problem and you can not.
            Live2D.SoundManager.volume = 0; // @ts-ignore
          })();
        }
      };

      /**
       * 加载器部分
       */
      const resourses = Object.keys(loader.resources);
      this.cacheGC();
      if (!resourses.includes(url)) {
        this.loadAsset(url, () => setup(this));
      } else {
        // 复用
        setup(this);
      }
    } catch (error) {
      console.error('Live2d Module err: ' + error);
      Live2D.isAvailable = false;
    }
  }

  /**
   * Live2d立绘，如果要使用 Live2D，取消这里的注释
   * @param jsonPath
   */
  // eslint-disable-next-line max-params
  public addLive2dFigure(key: string, jsonPath: string, pos: IFigurePosition) {
    if (Live2D.isAvailable !== true) return;
    try {
      let stageWidth = this.stageWidth;
      let stageHeight = this.stageHeight;

      this.figureCash.push(jsonPath);

      const loader = this.assetLoader;
      // 准备用于存放这个立绘的 Container
      const thisFigureContainer = new WebGALPixiContainer();

      // 是否有相同 key 的立绘
      const setFigIndex = this.figureObjects.findIndex((e) => e.key === key);
      const isFigSet = setFigIndex >= 0;

      // 已经有一个这个 key 的立绘存在了
      if (isFigSet) {
        this.removeStageObjectByKey(key);
      }

      this.applyFigureMetadata(thisFigureContainer, key);
      // 挂载
      this.figureContainer.addChild(thisFigureContainer);
      const figureUuid = uuid();
      this.figureObjects.push({
        uuid: figureUuid,
        key: key,
        pixiContainer: thisFigureContainer,
        sourceUrl: jsonPath,
        sourceType: 'live2d',
        sourceExt: 'json',
      });
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const instance = this;

      const setup = (stage: PixiStage) => {
        if (thisFigureContainer.destroyed || !stage.getStageObjByUuid(figureUuid)) return;
        const mot = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
        const overrideBounds: [number, number, number, number] = mot?.overrideBounds ?? [0, 0, 0, 0];
        const attach = (model: import('pixi-live2d-display-webgal').Live2DModel) => {
          if (thisFigureContainer.destroyed || stage.getStageObjByUuid(figureUuid)?.pixiContainer !== thisFigureContainer) {
            model.destroy();
            return;
          }
          stage.setContainerInitialPosition({
            container: thisFigureContainer,
            childContainer: model,
            originalWidth: model.width,
            originalHeight: model.height,
            position: pos,
            isLive2DFigure: true,
            overrideBounds: overrideBounds,
          });

          let animation_index = 0;
          let priority_number = 3;

          // motion
          let motionToSet = '';
          const motionFromState = stageStateManager.getViewStageState().live2dMotion.find((e) => e.target === key);
          if (motionFromState) {
            motionToSet = motionFromState.motion;
          }
          instance.updateL2dMotionByKey(key, motionToSet);
          model.motion(motionToSet, animation_index, priority_number);

          // expression
          let expressionToSet = '';
          const expressionFromState = stageStateManager
            .getViewStageState()
            .live2dExpression.find((e) => e.target === key);
          if (expressionFromState) {
            expressionToSet = expressionFromState.expression;
          }
          instance.updateL2dExpressionByKey(key, expressionToSet);
          model.expression(expressionToSet);

          // blink
          let blinkToSet: BlinkParam = baseBlinkParam;
          const blinkFromState = stageStateManager.getViewStageState().live2dBlink.find((e) => e.target === key);
          if (blinkFromState) {
            blinkToSet = { ...blinkToSet, ...blinkFromState.blink };
          }
          instance.updateL2dBlinkByKey(key, blinkToSet);
          model.internalModel?.setBlinkParam(blinkToSet);

          // focus
          let focusToSet: FocusParam = baseFocusParam;
          const focusFromState = stageStateManager.getViewStageState().live2dFocus.find((e) => e.target === key);
          if (focusFromState) {
            focusToSet = { ...focusToSet, ...focusFromState.focus };
          }
          instance.updateL2dFocusByKey(key, focusToSet);
          model.internalModel?.focusController?.focus(focusToSet.x, focusToSet.y, focusToSet.instant);

          // lip-sync is still a problem and you can not.
          Live2D.SoundManager.volume = 0; // @ts-ignore

          instance.bindLive2dMouth(model.internalModel, key);
          instance.notifyTargetReferenceBoxChanged(key);
        };
        const fail = (error: unknown) => {
          if (!thisFigureContainer.destroyed && stage.getStageObjByUuid(figureUuid)?.pixiContainer === thisFigureContainer) {
            console.error('Live2d Model load failed: ' + jsonPath, error);
          }
        };
        const prepared = takeCameraCutModel(key, jsonPath, overrideBounds);
        if (prepared && !(prepared instanceof Promise)) attach(prepared);
        else (prepared ?? loadCameraCutLive2d(stage, jsonPath, overrideBounds)).then(attach).catch(fail);
      };

      this.cacheGC();
      if (!isCameraOfflineExport() && !loader.resources[jsonPath]) {
        this.loadAsset(jsonPath, () => setup(this));
      } else {
        // 复用
        setup(this);
      }
    } catch (error) {
      console.error('Live2d Module err: ' + error);
      Live2D.isAvailable = false;
    }
  }

  public changeModelMotionByKey(key: string, motion: string) {
    // logger.debug(`Applying motion ${motion} to ${key}`);
    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType === 'gltf') {
      target.gltfRuntime?.setMotion(motion);
      return;
    }
    if (target?.sourceType === 'live2d') {
      const figureRecordTarget = this.live2dFigureRecorder.find((e) => e.target === key);
      if (target && figureRecordTarget?.motion !== motion) {
        const container = target.pixiContainer;
        if (!container) return;
        const children = container.children;
        for (const model of children) {
          let category_name = motion;
          let animation_index = 0;
          let priority_number = 3; // @ts-ignore
          const internalModel = model?.internalModel ?? undefined; // 安全访问
          internalModel?.motionManager?.stopAllMotions?.();
          // @ts-ignore
          model.motion(category_name, animation_index, priority_number);
        }
        this.updateL2dMotionByKey(key, motion);
      }
    } else if (target?.sourceType === 'spine') {
      // 处理 Spine 动画切换
      this.changeSpineAnimationByKey(key, motion);
    }
  }

  public changeSpineAnimationByKey(key: string, animation: string) {
    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType !== 'spine') return;

    const container = target.pixiContainer;
    if (!container) return;
    // Spine figure 结构: Container -> Sprite -> Spine
    const sprite = container.children[0] as PIXI.Container;
    if (sprite?.children?.[0]) {
      const spineObject = sprite.children[0];
      // @ts-ignore
      if (spineObject.state && spineObject.spineData) {
        // @ts-ignore
        const animationExists = spineObject.spineData.animations.find((anim: any) => anim.name === animation);
        let targetCurrentAnimation = target?.spineAnimation ?? '';
        if (animationExists && targetCurrentAnimation !== animation) {
          console.log(`setting animation ${animation}`);
          target!.spineAnimation = animation;
          // @ts-ignore
          spineObject.state.setAnimation(0, animation, false);
        }
      }
    }
  }

  public changeSpineSkinByKey(key: string, skin: string) {
    if (!skin) return;

    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType !== 'spine') return;

    const container = target.pixiContainer;
    if (!container) return;
    const sprite = container.children[0] as PIXI.Container;
    if (sprite?.children?.[0]) {
      const spineObject = sprite.children[0];
      // @ts-ignore
      const skeleton = spineObject.skeleton;
      // @ts-ignore
      const skeletonData = skeleton?.data ?? spineObject.spineData;
      const skinObject =
        // @ts-ignore
        skeletonData?.findSkin?.(skin) ??
        // @ts-ignore
        skeletonData?.skins?.find((item: any) => item.name === skin);

      if (!skeleton || !skinObject) {
        logger.warn(`Spine skin not found: ${skin} on ${key}`);
        return;
      }

      try {
        // @ts-ignore
        if (typeof skeleton.setSkinByName === 'function') {
          // @ts-ignore
          skeleton.setSkinByName(skin);
        } else {
          // @ts-ignore
          skeleton.setSkin(skinObject);
        }
      } catch (error) {
        // @ts-ignore
        skeleton.setSkin?.(skinObject);
      }

      // @ts-ignore
      if (typeof skeleton.setSlotsToSetupPose === 'function') {
        // @ts-ignore
        skeleton.setSlotsToSetupPose();
      } else {
        // @ts-ignore
        skeleton.setupPoseSlots?.();
      }

      // @ts-ignore
      spineObject.state?.apply?.(skeleton);
      // @ts-ignore
      skeleton.updateWorldTransform?.();
    }
  }

  public changeModelExpressionByKey(key: string, expression: string) {
    // logger.debug(`Applying expression ${expression} to ${key}`);
    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType === 'gltf') {
      target.gltfRuntime?.setExpression(expression);
      return;
    }
    if (target?.sourceType !== 'live2d') return;
    const figureRecordTarget = this.live2dFigureRecorder.find((e) => e.target === key);
    if (target && figureRecordTarget?.expression !== expression) {
      const container = target.pixiContainer;
      if (!container) return;
      const children = container.children;
      for (const model of children) {
        // @ts-ignore
        model.expression(expression);
      }
      this.updateL2dExpressionByKey(key, expression);
    }
  }

  public changeModelBlinkByKey(key: string, blinkParam: BlinkParam) {
    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType === 'gltf') {
      target.gltfRuntime?.setBlinkParameters({ ...baseBlinkParam, ...blinkParam });
      return;
    }
    if (target?.sourceType !== 'live2d') return;
    const figureRecordTarget = this.live2dFigureRecorder.find((e) => e.target === key);
    if (target && !isEqual(figureRecordTarget?.blink, blinkParam)) {
      const container = target.pixiContainer;
      if (!container) return;
      const children = container.children;
      let newBlinkParam: BlinkParam = { ...baseBlinkParam, ...blinkParam };
      // 继承现有 BlinkParam
      if (figureRecordTarget?.blink) {
        newBlinkParam = { ...cloneDeep(figureRecordTarget.blink), ...blinkParam };
      }
      for (const model of children) {
        // @ts-ignore
        model?.internalModel?.setBlinkParam?.(newBlinkParam);
      }
      this.updateL2dBlinkByKey(key, newBlinkParam);
    }
  }

  public changeModelFocusByKey(key: string, focusParam: FocusParam) {
    const target = this.figureObjects.find((e) => e.key === key && !e.isExiting);
    if (target?.sourceType === 'gltf') {
      target.gltfRuntime?.setFocus({ ...baseFocusParam, ...focusParam });
      return;
    }
    if (target?.sourceType !== 'live2d') return;
    const figureRecordTarget = this.live2dFigureRecorder.find((e) => e.target === key);
    if (target && !isEqual(figureRecordTarget?.focus, focusParam)) {
      const container = target.pixiContainer;
      if (!container) return;
      const children = container.children;
      let newFocusParam: FocusParam = { ...baseFocusParam, ...focusParam };
      // 继承现有 FocusParam
      if (figureRecordTarget?.focus) {
        newFocusParam = { ...cloneDeep(figureRecordTarget.focus), ...focusParam };
      }
      for (const model of children) {
        // @ts-ignore
        model?.internalModel?.focusController.focus(newFocusParam.x, newFocusParam.y, newFocusParam.instant);
      }
      this.updateL2dFocusByKey(key, newFocusParam);
    }
  }

  private splitSpeechTarget(key: string) {
    return key.split('+').filter(Boolean);
  }

  private speechMembers(key: string) {
    if (this.dialogueSpeechTarget?.key === key) return this.dialogueSpeechTarget.members;
    if (this.vocalSpeechTarget?.key === key) return this.vocalSpeechTarget.members;
    return this.exportSpeechTargets.get(key)?.members ?? this.splitSpeechTarget(key);
  }

  public setDialogueSpeechTarget(key: string) {
    const target = { key, members: this.splitSpeechTarget(key) };
    this.dialogueSpeechTarget = target;
    const { __exportControlledSpeech, __exportPrefixRestore } = globalThis as typeof globalThis & {
      __exportControlledSpeech?: boolean;
      __exportPrefixRestore?: boolean;
    };
    // Prefix snippets have already had their vocal arguments removed. Keep the
    // possible targets there so expression changes can release a member before
    // the first sample. Normal rendering already identifies voiced dialogue.
    if (offlineExportHost && key.includes('+') && (__exportControlledSpeech || __exportPrefixRestore)) {
      this.exportSpeechTargets.set(key, target);
    }
    return {
      isCurrent: () => this.dialogueSpeechTarget === target && target.members.length > 0,
      stop: () => this.closeSpeechMouth(key),
      start: () => {
        const previous = this.startedDialogueSpeechTarget;
        this.startedDialogueSpeechTarget = target;
        if (!previous?.key.includes('+')) return;
        const items = stageStateManager.getCalculationStageState().figureAssociatedAnimation;
        for (const id of previous.members) {
          if (this.vocalSpeechTarget?.members.includes(id)) continue;
          this.resetFigureMouthY(id);
          this.performFigureMouthSyncAnimation(id, items.find(item => item.targetId === id), 'closed');
        }
      },
    };
  }

  public releaseSpeechFigure(key: string) {
    for (const target of new Set([
      this.dialogueSpeechTarget, this.startedDialogueSpeechTarget, this.vocalSpeechTarget, ...this.exportSpeechTargets.values(),
    ])) {
      if (target) target.members = target.members.filter(member => member !== key);
    }
    this.resetFigureMouthY(key);
    (globalThis as typeof globalThis & { __mygoReleaseExpressionMouth?: (key: string) => void })
      .__mygoReleaseExpressionMouth?.(key);
  }

  public beginVocalSpeech(key: string) {
    const members = [...this.speechMembers(key)];
    const owner = { key, members };
    this.vocalSpeechTarget = owner;
    const state = stageStateManager.getViewStageState();
    const lead = members.map(id => state.figureAssociatedAnimation.find(item => item.targetId === id)).find(Boolean);
    if (lead && key.includes('+')) this.setModelMouthY(key, 50);
    return {
      lead,
      isCurrent: () => this.vocalSpeechTarget === owner && owner.members.length > 0,
      stop: () => {
        if (this.vocalSpeechTarget === owner) this.stopVocalSpeech(owner);
      },
    };
  }

  public takeSimulatedSpeechMouth(key: string) {
    const members = this.speechMembers(key);
    const { __exportPrefixRestore } = globalThis as typeof globalThis & { __exportPrefixRestore?: boolean };
    const oldEnvelope = this.exportSpeechTargets.get(key);
    if (!__exportPrefixRestore && oldEnvelope && oldEnvelope !== this.dialogueSpeechTarget) {
      oldEnvelope.members = [];
    }
    const owner = this.vocalSpeechTarget;
    if (owner && members.some(member => owner.members.includes(member))) {
      this.stopVocalSpeech(owner);
    }
    for (const target of this.exportSpeechTargets.values()) {
      if (target.key !== key && target.members.some(member => members.includes(member))) {
        this.closeVocalMouth(target);
        target.members = [];
      }
    }
  }

  private stopVocalSpeech(owner: SpeechTarget) {
    this.closeVocalMouth(owner);
    this.vocalSpeechTarget = undefined;
  }

  private closeVocalMouth(owner: SpeechTarget) {
    const items = stageStateManager.getCalculationStageState().figureAssociatedAnimation;
    for (const id of owner.members) {
      if (owner.key.includes('+')) this.setFigureMouthY(id, 50);
      else this.resetFigureMouthY(id);
      this.performFigureMouthSyncAnimation(id, items.find(item => item.targetId === id), 'closed');
    }
  }

  public setModelMouthY(key: string, y: number) {
    for (const id of this.speechMembers(key)) this.setFigureMouthY(id, y);
  }

  private setFigureMouthY(key: string, y: number) {
    const paramY = Math.max(0, Math.min(1, (y - 50) / 50));
    const target = this.figureObjects.find((e) => e.key === key);
    if (target?.sourceType === 'gltf' && !target.isExiting) target.gltfRuntime?.setMouth(paramY);
    if (target && target.sourceType === 'live2d') {
      const container = target.pixiContainer;
      if (!container) return;
      const children = container.children;
      for (const model of children) {
        const inner = (model as PIXI.DisplayObject & { internalModel?: InternalModel }).internalModel;
        this.writeLive2dMouth(inner, paramY);
      }
    } // 存储当前口型值
    this.currentMouthValues.set(key, y);
  }

  private writeLive2dMouth(inner: InternalModel | undefined, amount: number) {
    const core = inner?.coreModel as Partial<
      Pick<Cubism2InternalModel['coreModel'], 'setParamFloat'> &
      Pick<Cubism4InternalModel['coreModel'], 'setParameterValueById'>
    > | undefined;
    core?.setParamFloat?.('PARAM_MOUTH_OPEN_Y', amount);
    core?.setParameterValueById?.('ParamMouthOpenY', amount);
  }

  private bindLive2dMouth(inner: InternalModel | undefined, key: string) {
    if (!inner || this.boundMouthModels.has(inner)) return;
    this.boundMouthModels.add(inner);
    inner.on('beforeModelUpdate', () => {
      const value = this.getCurrentMouthValue(key);
      if (value !== null) this.writeLive2dMouth(inner, Math.max(0, Math.min(1, (value - 50) / 50)));
    });
  }

  /**
   * 获取当前口型值
   * @param key 角色key
   * @returns 口型值，如果没有则返回null
   */
  public getCurrentMouthValue(key: string): number | null {
    return this.currentMouthValues.get(key) ?? null;
  }

  /**
   * Reset the stored mouth value and hand mouth control back to the model motion/expression.
   * Called when a vocal ends so the figure's normal animations can drive the mouth again.
   * @param key character key
   */
  public resetMouthY(key: string) {
    this.closeSpeechMouth(key);
    const envelope = this.exportSpeechTargets.get(key);
    if (this.dialogueSpeechTarget?.key === key && envelope && envelope !== this.dialogueSpeechTarget) return;
    this.exportSpeechTargets.delete(key);
  }

  private closeSpeechMouth(key: string) {
    if (key.includes('+')) this.setModelMouthY(key, 50);
    else for (const id of this.speechMembers(key)) this.resetFigureMouthY(id);
  }

  private resetFigureMouthY(key: string) {
    // Clear the stored mouth value so beforeModelUpdate stops overriding the motion
    this.currentMouthValues.delete(key);
    const target = this.figureObjects.find((e) => e.key === key);
    if (target?.sourceType === 'gltf' && !target.isExiting) target.gltfRuntime?.setMouth(null);
    if (target && target.sourceType === 'live2d') {
      const container = target.pixiContainer;
      if (!container) return;
      const children = container.children;
      for (const model of children) {
        const inner = (model as PIXI.DisplayObject & { internalModel?: InternalModel }).internalModel;
        this.writeLive2dMouth(inner, 0);
      }
    }
  }

  /**
   * 根据 key 获取舞台上的对象
   * @param key
   */
  public getStageObjByKey(key: string) {
    return [...this.figureObjects, ...this.backgroundObjects, this.mainStageObject].find((e) => e.key === key);
  }

  public queryTargetReferenceBox(target: string): QueryTargetReferenceBoxResult {
    return queryStageObjectReferenceBox(target, this.getStageObjByKey(target), {
      width: this.stageWidth,
      height: this.stageHeight,
    });
  }

  public waitForTargetReferenceBox(target: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const existingWaiters = this.referenceBoxWaiters.get(target);
      const waiters = existingWaiters ?? new Set<() => void>();
      if (!existingWaiters) {
        this.referenceBoxWaiters.set(target, waiters);
      }

      let timeoutId = 0;
      const resolveAndCleanup = () => {
        window.clearTimeout(timeoutId);
        waiters.delete(resolveAndCleanup);
        if (waiters.size === 0) {
          this.referenceBoxWaiters.delete(target);
        }
        resolve();
      };

      timeoutId = window.setTimeout(resolveAndCleanup, timeoutMs);
      waiters.add(resolveAndCleanup);
    });
  }

  public getStageObjByUuid(objUuid: string) {
    return [...this.figureObjects, ...this.backgroundObjects, this.mainStageObject].find((e) => e.uuid === objUuid);
  }

  public getAllStageObj() {
    return [...this.figureObjects, ...this.backgroundObjects, this.mainStageObject];
  }

  /**
   * 根据 key 删除舞台上的对象
   * @param key
   */
  public removeStageObjectByKey(key: string) {
    const indexFig = this.figureObjects.findIndex((e) => e.key === key);
    const indexBg = this.backgroundObjects.findIndex((e) => e.key === key);
    if (indexFig >= 0) {
      const bgSprite = this.figureObjects[indexFig];
      bgSprite.disposeGltf?.();
      if (bgSprite.pixiContainer)
        for (const element of bgSprite.pixiContainer.children) {
          element.destroy();
        }
      if (bgSprite.pixiContainer) {
        bgSprite.pixiContainer.destroy();
        this.figureContainer.removeChild(bgSprite.pixiContainer);
      }
      bgSprite.pixiContainer = null;
      this.figureObjects.splice(indexFig, 1);
      this.notifyTargetReferenceBoxChanged(key);
    }
    if (indexBg >= 0) {
      const bgSprite = this.backgroundObjects[indexBg];
      if (bgSprite.pixiContainer)
        for (const element of bgSprite.pixiContainer.children) {
          element.destroy();
        }
      if (bgSprite.pixiContainer) {
        bgSprite.pixiContainer.destroy();
        this.backgroundContainer.removeChild(bgSprite.pixiContainer);
      }
      bgSprite.pixiContainer = null;
      this.backgroundObjects.splice(indexBg, 1);
      this.notifyTargetReferenceBoxChanged(key);
    }
    // /**
    //  * 删掉相关 Effects，因为已经移除了
    //  */
    // const prevEffects = stageStateManager.getViewStageState().effects;
    // const newEffects = __.cloneDeep(prevEffects);
    // const index = newEffects.findIndex((e) => e.target === key);
    // if (index >= 0) {
    //   newEffects.splice(index, 1);
    // }
    // updateCurrentEffects(newEffects);
  }

  public cacheGC() {
    PIXI.utils.clearTextureCache();
  }

  public getExtName(url: string) {
    return (url.split(/[?#]/)[0].split('.').pop() ?? 'png').toLowerCase();
  }

  public getFigureMetadataByKey(key: string): IFigureMetadata | undefined {
    return stageStateManager.getViewStageState().figureMetaData[key];
  }

  public loadAsset(url: string, callback: () => void, name?: string) {
    /**
     * Loader 复用疑似有问题，转而采用先前的单独方式
     */
    this.loadQueue.unshift({ url, callback, name });
    /**
     * 尝试启动加载
     */
    this.callLoader();
  }

  private updateL2dMotionByKey(target: string, motion: string) {
    const figureTargetIndex = this.live2dFigureRecorder.findIndex((e) => e.target === target);
    if (figureTargetIndex >= 0) {
      this.live2dFigureRecorder[figureTargetIndex].motion = motion;
    } else {
      this.live2dFigureRecorder.push({ target, motion, expression: '', blink: baseBlinkParam, focus: baseFocusParam });
    }
  }

  private updateL2dExpressionByKey(target: string, expression: string) {
    const figureTargetIndex = this.live2dFigureRecorder.findIndex((e) => e.target === target);
    if (figureTargetIndex >= 0) {
      this.live2dFigureRecorder[figureTargetIndex].expression = expression;
    } else {
      this.live2dFigureRecorder.push({ target, motion: '', expression, blink: baseBlinkParam, focus: baseFocusParam });
    }
  }

  private updateL2dBlinkByKey(target: string, blink: BlinkParam) {
    const figureTargetIndex = this.live2dFigureRecorder.findIndex((e) => e.target === target);
    if (figureTargetIndex >= 0) {
      this.live2dFigureRecorder[figureTargetIndex].blink = blink;
    } else {
      this.live2dFigureRecorder.push({ target, motion: '', expression: '', blink, focus: baseFocusParam });
    }
  }

  private updateL2dFocusByKey(target: string, focus: FocusParam) {
    const figureTargetIndex = this.live2dFigureRecorder.findIndex((e) => e.target === target);
    if (figureTargetIndex >= 0) {
      this.live2dFigureRecorder[figureTargetIndex].focus = focus;
    } else {
      this.live2dFigureRecorder.push({ target, motion: '', expression: '', blink: baseBlinkParam, focus });
    }
  }

  public notifyTargetReferenceBoxChanged(target: string): void {
    const waiters = this.referenceBoxWaiters.get(target);
    if (!waiters) {
      return;
    }

    for (const resolve of [...waiters]) {
      resolve();
    }
  }

  public reconcileMountedCameraAnchor(container: WebGALPixiContainer): void {
    if (!hasCameraComposition()) return;
    // Prepared glTF actors may mount synchronously during the stage commit.
    queueMicrotask(() => reconcileCameraAnchor(this, container));
  }

  private callLoader() {
    if (!this.assetLoader.loading) {
      const front = this.loadQueue.shift();
      if (front) {
        try {
          if (this.assetLoader.resources[front.url]) {
            front.callback();
            this.callLoader();
          } else {
            if (front.name) {
              this.assetLoader.add(front.name, front.url).load(() => {
                front.callback();
                this.callLoader();
              });
            } else {
              this.assetLoader.add(front.url).load(() => {
                front.callback();
                this.callLoader();
              });
            }
          }
        } catch (error) {
          logger.fatal('PIXI Loader 故障', error);
          front.callback();
          // this.assetLoader.reset(); // 暂时先不用重置
          this.callLoader();
        }
      }
    }
  }

  public lockStageObject(targetName: string) {
    this.lockTransformTarget.push(targetName);
  }

  public unlockStageObject(targetName: string) {
    const index = this.lockTransformTarget.findIndex((name) => name === targetName);
    if (index >= 0) this.lockTransformTarget.splice(index, 1);
  }

  /**
   * 应用立绘元数据
   */
  private applyFigureMetadata(container: WebGALPixiContainer, key: string) {
    const metadata = this.getFigureMetadataByKey(key);
    if (metadata === undefined) return;

    if (metadata?.blendMode !== undefined) {
      container.blendMode = metadata.blendMode;
    }
    if (metadata?.zIndex !== undefined) {
      container.zIndex = metadata.zIndex;
    }
  }

  /**
   * 设置容器的初始定位
   */
  private setContainerInitialPosition(options: SetContainerInitialPositionOptions) {
    const {
      container,
      childContainer,
      originalWidth,
      originalHeight,
      position,
      isLive2DFigure,
      overrideBounds = [0, 0, 0, 0],
      transform: { xOffset = 0, yOffset = 0, xScale = 1, yScale = 1 } = {
        xOffset: 0,
        yOffset: 0,
        xScale: 1,
        yScale: 1,
      },
      isJsonlFigure,
    } = options;

    try {
      let positioningType = Live2D.positioningType;
      // 非 Live2D 立绘一律使用 4.5.13 定位 ('M_2_4')
      if (!isLive2DFigure) {
        positioningType = 'M_2_4';
      }
      // JSONL 立绘在 MyGO 3.0.0 仍然使用 4.5.13 定位
      if (isJsonlFigure && positioningType === 'M_3_0_0') {
        positioningType = 'M_2_4';
      }

      const scaleX = this.stageWidth / originalWidth;
      const scaleY = this.stageHeight / originalHeight;
      // 背景使用覆盖式缩放，立绘使用适应式缩放
      let targetScale = 1.0;
      if (position === 'bg') {
        targetScale = Math.max(scaleX, scaleY);
      } else {
        targetScale = Math.min(scaleX, scaleY);
        switch (positioningType) {
          case 'M_2_3':
            targetScale *= 1.5;
            break;
          case 'M_3_0_0':
          case 'M_3_1_0':
            targetScale *= 1.25;
            break;
        }
      }

      childContainer.scale.set(targetScale * xScale, targetScale * yScale);
      childContainer.anchor.set(0.5);
      childContainer.pivot.x += (overrideBounds[0] + overrideBounds[2]) * 0.5;
      childContainer.pivot.y += (overrideBounds[1] + overrideBounds[3]) * 0.5;

      switch (positioningType) {
        case 'M_2_3':
          childContainer.position.x = this.stageWidth / 2 + xOffset;
          childContainer.position.y = this.stageHeight / 1.2 + yOffset;
          break;
        case 'M_3_0_0':
        case 'M_3_1_0':
          childContainer.position.x = xOffset;
          childContainer.position.y = this.stageHeight / 1.8 + yOffset;
          break;
        default:
          childContainer.position.x = xOffset;
          childContainer.position.y = this.stageHeight / 2 + yOffset;
          break;
      }

      if (position === 'bg') {
        container.setBaseX(this.stageWidth / 2);
        container.setBaseY(this.stageHeight / 2);
      } else {
        const targetWidth = originalWidth * targetScale;
        const targetHeight = originalHeight * targetScale;
        const fixedSlots = positioningType === 'M_3_0_0' || positioningType === 'M_3_1_0';
        container.__cameraSlotX = positioningType === 'M_2_3'
          ? { left: 0, center: 0, right: 0 }
          : {
            left: fixedSlots ? this.stageWidth / 2 - 430 : targetWidth / 2,
            center: this.stageWidth / 2,
            right: fixedSlots ? this.stageWidth / 2 + 430 : this.stageWidth - targetWidth / 2,
          };
        // 立绘尽量贴底
        switch (positioningType) {
          case 'M_2_3':
            break;
          default:
            if (targetHeight < this.stageHeight) {
              container.setBaseY(this.stageHeight / 2 + (this.stageHeight - targetHeight) / 2);
            } else {
              container.setBaseY(this.stageHeight / 2);
            }
            break;
        }
        // 立绘左中右
        if (position === 'center') {
          switch (positioningType) {
            case 'M_2_3':
              break;
            default:
              container.setBaseX(this.stageWidth / 2);
              break;
          }
        }
        if (position === 'left') {
          switch (positioningType) {
            case 'M_3_0_0':
            case 'M_3_1_0':
              container.setBaseX(this.stageWidth / 2 - 430);
              break;
            default:
              container.setBaseX(targetWidth / 2);
              break;
          }
        }
        if (position === 'right') {
          switch (positioningType) {
            case 'M_3_0_0':
            case 'M_3_1_0':
              container.setBaseX(this.stageWidth / 2 + 430);
              break;
            default:
              container.setBaseX(this.stageWidth - targetWidth / 2);
              break;
          }
        }
      }

      switch (positioningType) {
        case 'M_2_3':
          break;
        default:
          container.pivot.set(0, this.stageHeight / 2);
          break;
      }
      container.addChild(childContainer);
      this.reconcileMountedCameraAnchor(container);
    } catch (error) {
      console.error('设置容器初始位置失败:', error);
    }
  }

  private async initialize() {
    // 动态加载 figureCash
    try {
      const { figureCash } = await import('@/Core/gameScripts/vocal/conentsCash');
      this.figureCash = figureCash;
    } catch (error) {
      console.error('Failed to load figureCash:', error);
    }
  }

  private createReactiveList<T extends object>(array: T[]): T[] {
    return new Proxy(array, {
      // eslint-disable-next-line max-params
      set: (target, property, value, receiver) => {
        const result = Reflect.set(target, property, value, receiver);
        this.updateTickerStatus();
        return result;
      },
      deleteProperty: (target, property) => {
        const result = Reflect.deleteProperty(target, property);
        this.updateTickerStatus();
        return result;
      },
    });
  }

  private updateTickerStatus() {
    // Keep resident actors, but stop their updates and canvas uploads while covered by the title.
    if (webgalStore.getState().GUI.showTitle || !this.lightingPresentationActive) {
      this.currentApp?.ticker.stop();
      return;
    }
    if (this.isTickerUpdatePending) return;
    this.isTickerUpdatePending = true;

    Promise.resolve().then(() => {
      this.isTickerUpdatePending = false;
      const app = this.currentApp;
      if (!app) return;
      if (webgalStore.getState().GUI.showTitle || !this.lightingPresentationActive) {
        app.ticker.stop();
        return;
      }

      const hasActiveAnimations = this.stageAnimations.length > 0;
      const allObjects = [...this.figureObjects, ...this.backgroundObjects];
      const hasDynamicObjects = allObjects.some(
        (obj) =>
          obj.sourceType === 'live2d' ||
          obj.sourceType === 'spine' ||
          obj.sourceType === 'gltf' ||
          obj.sourceType === 'video' ||
          obj.sourceType === 'gif',
      );

      this.stageEffectsAnimating = !offlineExportHost
        && (Boolean(cameraPreview.depthMove) || this.stageMotion.hasAnimation() || (lightingRuntime?.needsAnimation() ?? false));
      const shouldRun = hasActiveAnimations || hasDynamicObjects || this.stageEffectsAnimating;

      if (shouldRun) {
        if (!app.ticker.started) {
          app.ticker.start();
          logger.debug('Ticker: STARTED');
        }
      } else {
        if (app.ticker.started) {
          app.ticker.stop();
          this.updateStageEffects();
          this.currentApp?.render();
          logger.debug('Ticker: STOPPED');
        } else {
          this.requestRender();
        }
      }
    });
  }
}
