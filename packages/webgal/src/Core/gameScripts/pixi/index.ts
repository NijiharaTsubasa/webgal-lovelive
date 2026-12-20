import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { createNonePerform, type IPerform } from '@/Core/Modules/perform/performInterface';
import { call, hasPerform, type ILayerResult } from '@/Core/util/pixiPerformManager/pixiPerformManager';
import { logger } from '@/Core/util/logger';
import { WebGAL } from '@/Core/WebGAL';
import { placePixiEffect, readPixiEffectOptions } from './effectOptions';
import './effectPreview';

export const pixi = (sentence: ISentence): IPerform => {
  if (!hasPerform(sentence.content)) return createNonePerform();

  const performName = 'PixiPerform' + sentence.content;
  const exitKey = 'bfExit:' + performName;
  const options = readPixiEffectOptions(sentence.args);
  const controller = WebGAL.gameplay.performController;
  let fg: ILayerResult | undefined;
  let bg: ILayerResult | undefined;

  return {
    performName,
    pixiLayers: () => [fg, bg],
    duration: 0,
    isHoldOn: true,
    startFunction: () => {
      if (controller.performList.some((perform) => perform.performName === exitKey)) {
        controller.unmountPerform(exitKey, true);
      }
      if (options?.density === 0) return;
      ({ fg, bg } = call(sentence.content, options));
      if (options) {
        for (const layer of [fg, bg]) {
          if (layer) placePixiEffect(layer.container, options);
        }
      }
    },
    fadePixi() {
      if (!options?.exit || WebGAL.gameplay.isFastPreview || this.performName !== performName) return;
      if (!fg && !bg) return;
      const stage = WebGAL.gameplay.pixiStage!;
      let elapsed = 0;
      options.leaving = true;
      this.performName = exitKey;
      stage.registerAnimation(
        {
          setStartState: () => {},
          setEndState: () => {},
          tickerFunc: (delta) => {
            elapsed += (delta * 1000) / 60;
            options.fade = Math.max(0, 1 - elapsed / options.exit);
            if (!options.fade) controller.unmountPerform(exitKey, true);
          },
        },
        exitKey,
      );
    },
    stopFunction: () => {
      if (options?.exit) WebGAL.gameplay.pixiStage?.removeAnimation(exitKey);
      logger.warn('现在正在卸载pixi演出');
      if (fg) {
        fg.container.destroy({ children: true, texture: false, baseTexture: false });
        WebGAL.gameplay.pixiStage?.foregroundEffectsContainer.removeChild(fg.container);
        WebGAL.gameplay.pixiStage?.removeAnimation(fg.tickerKey);
      }
      if (bg) {
        bg.container.destroy({ children: true, texture: false, baseTexture: false });
        WebGAL.gameplay.pixiStage?.backgroundEffectsContainer.removeChild(bg.container);
        WebGAL.gameplay.pixiStage?.removeAnimation(bg.tickerKey);
      }
    },
    blockingNext: () => false,
    blockingAuto: () => false,
  };
};
