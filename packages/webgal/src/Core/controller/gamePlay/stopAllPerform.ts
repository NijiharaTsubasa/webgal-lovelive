import { logger } from '@/Core/util/logger';

import { WebGAL } from '@/Core/WebGAL';
import { closePixiEffectPreview } from '@/Core/gameScripts/pixi/effectPreview';
import { cancelOrdinaryCameraCut } from './ordinaryCameraCut';

export const stopAllPerform = () => {
  logger.warn('清除所有演出');
  cancelOrdinaryCameraCut();
  closePixiEffectPreview();
  WebGAL.gameplay.performController.removeAllPerform();
};
