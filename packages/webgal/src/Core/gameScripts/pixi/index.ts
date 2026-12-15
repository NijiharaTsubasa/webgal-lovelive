import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { createNonePerform, type IPerform } from '@/Core/Modules/perform/performInterface';
import { call, hasPerform, type IResult } from '@/Core/util/pixiPerformManager/pixiPerformManager';
import { WebGAL } from '@/Core/WebGAL';
import { placePixiEffect, readPixiEffectOptions } from './effectOptions';
import { destroyPixiEffectLayer } from './effectPreview';

export const pixi = (sentence: ISentence): IPerform => {
  if (!hasPerform(sentence.content)) return createNonePerform();

  const performName = 'PixiPerform' + sentence.content;
  const exitKey = 'bfExit:' + performName;
  const options = readPixiEffectOptions(sentence.args);
  const controller = WebGAL.gameplay.performController;
  let stage = WebGAL.gameplay.pixiStage;
  let layers: IResult = {};

  return {
    performName,
    pixiLayers: () => [layers.fg, layers.bg],
    duration: 0,
    isHoldOn: true,
    startFunction: () => {
      stage = WebGAL.gameplay.pixiStage;
      if (controller.performList.some((perform) => perform.performName === exitKey)) {
        controller.unmountPerform(exitKey, true);
      }
      if (options?.density === 0) return;
      layers = call(sentence.content, options);
      if (options) {
        for (const layer of [layers.fg, layers.bg]) {
          if (layer) placePixiEffect(layer.container, options);
        }
      }
    },
    fadePixi() {
      if (!stage || !options?.exit || WebGAL.gameplay.isFastPreview || this.performName !== performName) return;
      if (!layers.fg && !layers.bg) return;
      this.performName = exitKey;
      options.leaving = true;
      let elapsed = 0;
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
      if (options?.exit) stage?.removeAnimation(exitKey);
      destroyPixiEffectLayer(stage, layers.fg);
      destroyPixiEffectLayer(stage, layers.bg);
      layers = {};
    },
    blockingNext: () => false,
    blockingAuto: () => false,
  };
};
