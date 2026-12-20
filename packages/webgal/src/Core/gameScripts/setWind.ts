import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { createNonePerform } from '@/Core/Modules/perform/performInterface';
import { logger } from '@/Core/util/logger';
import { WebGAL } from '@/Core/WebGAL';

export function setWind(sentence: ISentence) {
  try {
    WebGAL.gameplay.pixiStage?.stageMotion.setWind(
      JSON.parse(sentence.content), WebGAL.gameplay.isFastPreview && !WebGAL.gameplay.lightingFastTarget,
    );
    return createNonePerform({ blockingAuto: false });
  } catch (error) {
    logger.warn('[风场] 配置无效，已跳过本句', error);
    return createNonePerform();
  }
}
