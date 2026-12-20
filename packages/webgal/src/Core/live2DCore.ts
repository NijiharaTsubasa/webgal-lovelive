import { installLive2DRetarget } from './live2dRetarget';
import { bindLive2DWind, installWindPhysicsLabels } from './controller/stage/pixi/stageWindLive2D';
import { prepareLive2dPaletteModel } from './controller/stage/pixi/stageLive2dPalette';

declare global {
  var __bfxFigureSway: boolean | undefined;
}


/** 眨眼参数，毫秒 */
export interface BlinkParam {
  blinkInterval: number; // 眨眼间隔
  blinkIntervalRandom: number; // 眨眼间隔随机范围
  closingDuration: number; // 闭眼
  closedDuration: number; // 保持闭眼
  openingDuration: number; // 睁眼
}

export const baseBlinkParam: BlinkParam = {
  blinkInterval: 24 * 60 * 60 * 1000, // 24小时
  blinkIntervalRandom: 1000,
  closingDuration: 100,
  closedDuration: 50,
  openingDuration: 150,
};

export interface FocusParam {
  x: number; // 焦点X位置
  y: number; // 焦点Y位置
  instant: boolean; // 是否瞬间切换焦点
}

export const baseFocusParam: FocusParam = {
  x: 0,
  y: 0,
  instant: false,
};

type PositioningType =
  | 'M_2_3' // ('W_4_5_12' 及以前) | ('M_2_3')， WebGAL 4.5.12及以前版本, MyGO 2.3及以前版本
  | 'M_2_4' // ('W_4_5_13' 及以后) | ('M_2_4' | 'M_2_5')， WebGAL 4.5.13及以后版本, MyGO 2.4, MyGO 2.5
  | 'M_3_0_0' // ('BC_1_0_0' 及以后) | ('M_3_0_0')， BandoriCraft 1.0.0及以后版本, MyGO3.0.0
  | 'M_3_1_0'; // ('M_3_1_0' 及以后)， MyGO 3.1.0及以后版本

export class Live2DCore {
  public isAvailable = false;

  public Live2DModel: any;
  public SoundManager: any;
  public Config: any;
  public reserveCoreMemory?: (size: number) => void;

  public positioningType: PositioningType = 'M_3_1_0';

  // 临时记录未初始化前的数据
  // 旧版表情混合模式
  private _legacyExpressionBlendMode = false;
  public get legacyExpressionBlendMode() {
    return this._legacyExpressionBlendMode;
  }
  public set legacyExpressionBlendMode(value: boolean) {
    this._legacyExpressionBlendMode = value;
    if (this.isAvailable) {
      this.Config.legacyExpressionBlendMode = value;
    }
  }

  // 配置以 MiB 为单位，Cubism Core 接收字节数。
  private _cubismMemoryReservedSize = 32;
  public get CubismMemoryReservedSize() {
    return this._cubismMemoryReservedSize;
  }
  public set CubismMemoryReservedSize(size: number) {
    this._cubismMemoryReservedSize = size;
    if (this.isAvailable && this.reserveCoreMemory) {
      this.reserveCoreMemory(this.CubismMemoryReservedSize * 1024 * 1024);
    }
  }

  public constructor() {
    this.initLive2D();
  }

  public initLive2D() {
    // @ts-expect-error live2dPromise is a global variable
    (window.live2dPromise as Promise<[boolean, boolean]>)
      .then(async ([live2d2dAvailable, live2d4Available]) => {
        const _isAvailable = live2d2dAvailable && live2d4Available;
        if (!_isAvailable) {
          console.warn('live2d plugin load failed');
          return;
        }
        const { Cubism2InternalModel, Cubism4InternalModel, Cubism4ModelSettings, Live2DFactory, Live2DLoader, Live2DModel, SoundManager, config, reserveCoreMemory } =
          await import('pixi-live2d-display-webgal');
        installWindPhysicsLabels(Live2DFactory);
        Live2DLoader.middlewares.unshift(async (context, next) => {
          const { settings, target, url } = context;
          if (!(settings instanceof Cubism4ModelSettings) || settings.moc !== url || context.type !== 'arraybuffer') return next();
          const displayInfo = settings.json.FileReferences.DisplayInfo;
          if (!displayInfo) return next();
          const [, info] = await Promise.all([next(), Live2DLoader.load<{
            Parameters?: Array<{ Id: string; Name: string }>; Parts?: Array<{ Id: string; Name: string }>;
          }>({ settings, url: displayInfo, type: 'json', target }).catch(() => null)]);
          Object.assign(settings, { bfxParameters: info?.Parameters, bfxParts: info?.Parts });
        });
        const from = Live2DModel.from;
        Live2DModel.from = async function (source, options) {
          const sprite = await from.call(this, source, options);
          if (sprite.internalModel instanceof Cubism4InternalModel) installLive2DRetarget(sprite.internalModel);
          return sprite;
        } as typeof from;
        const fromSync = Live2DModel.fromSync;
        Live2DModel.fromSync = function (source, options) {
          const sprite = fromSync.call(this, source, options);
          const attach = () => {
            if (sprite.internalModel instanceof Cubism4InternalModel) installLive2DRetarget(sprite.internalModel);
          };
          if (!sprite.textures?.length) sprite.once('textureLoaded', attach);
          if (sprite.internalModel) attach();
          return sprite;
        } as typeof fromSync;
        Live2DFactory.live2DModelMiddlewares.push(async ({ internalModel }, next) => {
          if (internalModel instanceof Cubism2InternalModel) {
            const { coreModel } = internalModel;
            const modelContext = coreModel.getModelContext() as ReturnType<typeof coreModel.getModelContext> & {
              update(): void;
              preDraw(drawParam: typeof coreModel.drawParamWebGL): void;
            };
            const draw = coreModel.draw.bind(coreModel);
            // The lighting pass advances the pose before binding its render target.
            // Prepare clipping on each draw, when Pixi has bound the target for that pass.
            const breathe = internalModel.updateNaturalMovements.bind(internalModel);
            internalModel.updateNaturalMovements = (dt, now) => {
              if (globalThis.__bfxFigureSway) {
                const phase = now / 1000 * 2 * Math.PI;
                coreModel.addToParamFloat(internalModel.angleXParamIndex, 15 * Math.sin(phase / 6.5345) * .5);
                coreModel.addToParamFloat(internalModel.angleYParamIndex, 8 * Math.sin(phase / 3.5345) * .5);
                coreModel.addToParamFloat(internalModel.angleZParamIndex, 10 * Math.sin(phase / 5.5345) * .5);
                coreModel.addToParamFloat(internalModel.bodyAngleXParamIndex, 4 * Math.sin(phase / 15.5345) * .5);
              }
              breathe(dt, now);
            };
            const drawInternal = internalModel.draw.bind(internalModel);
            internalModel.draw = (gl) => {
              const disableCulling = internalModel.disableCulling;
              try {
                drawInternal(gl);
              } finally {
                internalModel.disableCulling = disableCulling;
              }
            };
            coreModel.update = () => modelContext.update();
            coreModel.draw = () => {
              modelContext.preDraw(coreModel.drawParamWebGL);
              draw();
            };
          } else if (internalModel instanceof Cubism4InternalModel) {
            const { breath, coreModel } = internalModel;
            const parameter = (parameterId: string, peak: number, cycle: number) =>
              ({ parameterId, offset: 0, peak, cycle, weight: .5 });
            const breathing = [parameter(internalModel.idParamBreath, .5, 3.2345)];
            const sway = [
              parameter(internalModel.idParamAngleX, 15, 6.5345),
              parameter(internalModel.idParamAngleY, 8, 3.5345),
              parameter(internalModel.idParamAngleZ, 10, 5.5345),
              parameter(internalModel.idParamBodyAngleX, 4, 15.5345),
              ...breathing,
            ];
            internalModel.updateNaturalMovements = (dt) => {
              breath.setParameters(globalThis.__bfxFigureSway === true ? sway : breathing);
              breath.updateParameters(coreModel, dt / 1000);
            };
          }
          if (internalModel instanceof Cubism2InternalModel || internalModel instanceof Cubism4InternalModel) {
            bindLive2DWind(internalModel);
            Object.assign(internalModel, { bfxPartIndex: 0 });
            prepareLive2dPaletteModel(internalModel);
          }
          await next();
        });
        this.Live2DModel = Live2DModel;
        this.SoundManager = SoundManager;
        this.Config = config;
        this.isAvailable = true;
        this.reserveCoreMemory = reserveCoreMemory;
        console.log('Live2D plugin load success');
        this.initConfig();
        if (this.reserveCoreMemory) {
          this.reserveCoreMemory(this.CubismMemoryReservedSize * 1024 * 1024);
        }
      })
      .catch((error) => {
        this.isAvailable = false;
        console.warn('Live2D plugin load failed', error);
      })
      .finally(() => {
        // @ts-expect-error live2dPromise is a global variable
        delete window.live2dPromise;
      });
  }

  /** 初始化配置 */
  private initConfig() {
    this.Config.legacyExpressionBlendMode = this._legacyExpressionBlendMode;
  }
}
