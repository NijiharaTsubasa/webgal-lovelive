import { logger } from '@/Core/util/logger';

import { WebGAL } from '@/Core/WebGAL';
import { cancelOrdinaryCameraCut } from './ordinaryCameraCut';

export const stopAllPerform = () => {
  logger.warn('清除所有演出');
  cancelOrdinaryCameraCut();
  WebGAL.gameplay.performController.removeAllPerform();
};
