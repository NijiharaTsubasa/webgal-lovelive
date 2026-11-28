import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { getRandomPerformName } from '@/Core/Modules/perform/performController';
import { createNonePerform, type IPerform } from '@/Core/Modules/perform/performInterface';
import { lightingRuntime } from '@/Core/Modules/lighting/lightingRuntime';
import {
  LIGHTING_STAGE_KEY, lightingDuration, mergeLightingEffect, parseLightingEffect, type LightingEffect, type LightingState,
} from '@/Core/Modules/lighting/lightingState';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { getBooleanArgByKey } from '@/Core/util/getSentenceArg';
import { logger } from '@/Core/util/logger';
import { WebGAL } from '@/Core/WebGAL';

let fastPreviewTarget = false;

export function setLightingFastPreviewTarget(value: boolean) {
  fastPreviewTarget = value;
}

export function setLighting(sentence: ISentence): IPerform {
  let config: LightingEffect;
  let saved: LightingState;
  try {
    config = parseLightingEffect(sentence.content);
    saved = mergeLightingEffect(stageStateManager.getCalculationStageState().GameVar[LIGHTING_STAGE_KEY], config);
    lightingRuntime?.normalizeState(saved);
  } catch (error) {
    logger.warn('[灯光] 配置无效，已跳过本句', error);
    return createNonePerform();
  }

  const keep = getBooleanArgByKey(sentence, 'keep') === true;
  const parallel = getBooleanArgByKey(sentence, 'parallel') === true;
  const animation = config.animation?.mode;
  const looping = config.enabled !== false && (animation === 'loop' || animation === 'pingpong');
  const historical = WebGAL.gameplay.isFastPreview && !fastPreviewTarget;
  const name = 'hermes-lighting:' + JSON.stringify(config.id);
  const runtime = lightingRuntime;
  if (!parallel && !historical) WebGAL.gameplay.performController.unmountPerform(name, true);
  stageStateManager.setStageVar({ key: LIGHTING_STAGE_KEY, value: JSON.stringify(saved) });

  let token: number | null = null;
  try {
    runtime?.observeNative(config, { state: saved, historical, restart: !historical && Boolean(animation && animation !== 'off') });
    token = runtime?.getTransitionToken(config.id) ?? null;
  } catch (error) {
    logger.warn('[灯光] 更新渲染失败，已写入舞台状态', error);
  }
  if (historical) return createNonePerform();

  return {
    performName: parallel ? name + '#' + getRandomPerformName() : name,
    duration: lightingDuration(config),
    isHoldOn: keep || looping,
    stopFunction: () => {
      if (token === null) return;
      if (keep && !looping) runtime?.freeze(config.id, token);
      else runtime?.settle(config.id, token);
    },
    blockingNext: () => false,
    blockingAuto: () => !keep && !looping,
  };
}
