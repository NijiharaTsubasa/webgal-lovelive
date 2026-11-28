import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { createNonePerform } from '@/Core/Modules/perform/performInterface';
import { logger } from '@/Core/util/logger';
import { WebGAL } from '@/Core/WebGAL';

let fastPreviewTarget = false;

export function setHandheldFastPreviewTarget(value: boolean) { fastPreviewTarget = value; }

export function setHandheld(sentence: ISentence) {
  try {
    WebGAL.gameplay.pixiStage?.stageMotion.setHandheld(
      JSON.parse(sentence.content), WebGAL.gameplay.isFastPreview && !fastPreviewTarget,
    );
    return createNonePerform({ blockingAuto: false });
  } catch (error) {
    logger.warn('[晃动镜头] 配置无效，已跳过本句', error);
    return createNonePerform();
  }
}
