/* eslint-disable max-params */
import * as PIXI from 'pixi.js';
import { registerPerform } from '@/Core/util/pixiPerformManager/pixiPerformManager';
import { WebGAL } from '@/Core/WebGAL';
import type { PixiEffectOptions } from '../effectOptions';
// import { SCREEN_CONSTANTS } from '@/Core/util/constants';
import rainTextureUrl from '@/assets/tex/rain.png';

type ContainerType = 'foreground' | 'background';

interface RaindropSprite extends PIXI.Sprite {
  vy: number;
  vx: number;
}

const pixiRain = (
  tickerKey: string,
  containerType: ContainerType,
  speed: number, // 下落速度
  maxNumber: number, // 最大数量
  scale: number, // 大小
  angle: number, // 角度
  total: number,
  options?: PixiEffectOptions,
) => {
  if (options?.preview) tickerKey += ':preview';
  if (options) {
    const count = Math.round(total * options.density);
    const near = Math.ceil(count * (options.front ?? (total === 3000 ? 1 / 3 : 0.25)));
    maxNumber = containerType === 'foreground' ? near : count - near;
    scale *= options.size;
    angle += options.angle;
  }
  const pixiStage = WebGAL.gameplay.pixiStage!;
  const app = pixiStage.currentApp!;

  const effectsContainer =
    containerType === 'foreground' ? pixiStage.foregroundEffectsContainer : pixiStage.backgroundEffectsContainer;

  const screenWidth = WebGAL.stageWidth;
  const screenHeight = WebGAL.stageHeight;

  const container: PIXI.Container & { bfResize?: (width: number, height: number, size: number) => void } =
    new PIXI.Container();

  container.angle = angle;

  const angleInRadians = container.rotation;
  const absCos = Math.abs(Math.cos(angleInRadians));
  const absSin = Math.abs(Math.sin(angleInRadians));

  let stageWidth = screenWidth * absCos + screenHeight * absSin;
  let stageHeight = screenWidth * absSin + screenHeight * absCos;

  container.width = stageWidth;
  container.height = stageHeight;
  container.pivot.set(stageWidth / 2, stageHeight / 2);
  container.position.set(screenWidth / 2, screenHeight / 2);

  effectsContainer.addChild(container);

  let elapsed = 0;
  if (options) container.alpha = options.alpha(0, 0);

  const particleContainer = new PIXI.ParticleContainer(maxNumber || 1, {
    scale: true,
    position: true,
    rotation: true,
    alpha: true,
    uvs: false,
  });

  container.addChild(particleContainer);

  const raindropTextures: PIXI.Texture[] = [];
  const raindrops: RaindropSprite[] = [];

  const SPRITE_WIDTH = 128;
  const SPRITE_HEIGHT = 640;
  const NUM_SPRITES = 5;

  const styleWeights = [10, 5, 2, 2, 1]; // 样式权重

  const getWeightedRandomIndex = (weights: number[]): number => {
    if (!weights || weights.length === 0) {
      return 0;
    }
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    if (totalWeight <= 0) {
      return Math.floor(Math.random() * weights.length);
    }
    let random = Math.random() * totalWeight;
    for (let i = 0; i < weights.length; i++) {
      if (random < weights[i]) {
        return i;
      }
      random -= weights[i];
    }
    return weights.length - 1;
  };

  const resetRaindrop = (raindrop: RaindropSprite, isInitialSpawn = false) => {
    const randomScaleFactor = Math.random() * 0.5 + 0.5; // 随机缩放因子
    raindrop.scale.set(scale * randomScaleFactor);
    raindrop.anchor.set(0.5);

    if (isInitialSpawn) {
      raindrop.x = Math.random() * stageWidth;
      raindrop.y = Math.random() * stageHeight;
    } else {
      raindrop.x = Math.random() * stageWidth;
      raindrop.y = -Math.random() * 50 - raindrop.height;
    }

    raindrop.alpha = Math.random() * 0.5 + 0.5; // 随机透明度
    raindrop.vy = (Math.random() * 0.4 + 0.8) * speed; // 随机垂直速度
  };

  const createRaindropInstance = (): RaindropSprite => {
    let textureIndex: number;
    if (raindropTextures.length === NUM_SPRITES) {
      textureIndex = getWeightedRandomIndex(styleWeights);
    } else {
      textureIndex = Math.floor(Math.random() * raindropTextures.length);
    }
    textureIndex = Math.max(0, Math.min(textureIndex, raindropTextures.length - 1));

    const raindrop = new PIXI.Sprite(raindropTextures[textureIndex]) as RaindropSprite;
    if (options?.tint != null) raindrop.tint = options.tint;
    resetRaindrop(raindrop, true);
    return raindrop;
  };

  const tickerFn = (delta: number) => {
    if (options) {
      elapsed += delta / 60;
      container.alpha = options.alpha(elapsed * 1000, 0);
      delta *= options.speed;
    }
    for (const raindrop of raindrops) {
      raindrop.y += raindrop.vy * delta;
      if (
        raindrop.y - raindrop.height / 2 > stageHeight ||
        raindrop.x < -raindrop.width ||
        raindrop.x > stageWidth + raindrop.width
      ) {
        resetRaindrop(raindrop, false);
      }
    }
  };

  if (options?.preview) {
    container.bfResize = (width, height, size) => {
      stageWidth = width;
      stageHeight = height;
      scale *= size;
      if (size !== 1) {
        for (const sprite of raindrops) sprite.scale.set(sprite.scale.x * size);
      }
    };
  }

  const setupRaindropsAndAnimation = () => {
    raindropTextures.length = 0;
    while (raindrops.length > 0) raindrops.pop();
    particleContainer.removeChildren();

    const baseTexture = PIXI.BaseTexture.from(rainTextureUrl);

    const finalizeSetup = () => {
      if (container.destroyed) return;
      if (baseTexture.valid) {
        for (let i = 0; i < NUM_SPRITES; i++) {
          const frame = new PIXI.Rectangle(i * SPRITE_WIDTH, 0, SPRITE_WIDTH, SPRITE_HEIGHT);
          raindropTextures.push(new PIXI.Texture(baseTexture, frame));
        }
      }

      if (raindropTextures.length === 0) {
        console.error(`Failed to create any raindrop textures. Cannot create sprites.`);
        return;
      }
      if (!raindropTextures[0]?.valid) {
        console.warn(`First raindrop texture is invalid after creation. Sprites might not render correctly.`);
      }

      for (let i = 0; i < maxNumber; i++) {
        const raindrop = createRaindropInstance();
        particleContainer.addChild(raindrop);
        raindrops.push(raindrop);
      }

      pixiStage.registerAnimation(
        {
          setStartState: () => {},
          setEndState: () => {},
          tickerFunc: tickerFn,
        },
        tickerKey,
      );
      if (options?.preview) pixiStage.requestLightingRender();
    };

    if (baseTexture.valid) {
      finalizeSetup();
    } else {
      baseTexture.once('loaded', () => {
        finalizeSetup();
      });
      baseTexture.once('error', (errorEvent) => {
        console.error(`Error loading base texture ${rainTextureUrl}:`, errorEvent);
        finalizeSetup();
      });
    }
  };

  setupRaindropsAndAnimation();

  return {
    container,
    tickerKey,
    dispose: () => {
      for (const texture of raindropTextures) texture.destroy(false);
      raindropTextures.length = 0;
    },
  };
};

registerPerform('rain', {
  fg: (options) => pixiRain('rain-foreground-ticker', 'foreground', 30, 50, 0.4, 1, 200, options),
  bg: (options) => pixiRain('rain-background-ticker', 'background', 20, 150, 0.3, 1, 200, options),
});
