import { cancelPendingForward } from '@/Core/controller/gamePlay/nextSentence';
import { releaseSceneCharacters } from '@/Core/util/sceneCharacterLoading';
import cloneDeep from 'lodash/cloneDeep';
import { WebGAL } from '@/Core/WebGAL';
import { initState, stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { stopFast } from '@/Core/controller/gamePlay/fastSkip';
import { closePixiEffectPreview } from '@/Core/gameScripts/pixi/effectPreview';

export interface ResetStageOptions {
  commitStageState?: boolean;
}

export const resetStage = (resetBacklog: boolean, resetSceneAndVar = true, options: ResetStageOptions = {}) => {
  const { commitStageState = true } = options;
  cancelPendingForward();
  // Calculation-only preview keeps the displayed stage until the target state is ready.
  if (commitStageState) releaseSceneCharacters();
  /**
   * 清空运行时
   */
  if (resetBacklog) {
    WebGAL.backlogManager.makeBacklogEmpty();
  }
  // 清空sceneData，并重新获取
  if (resetSceneAndVar) {
    WebGAL.sceneManager.resetScene();
  }

  // 清空所有演出和timeOut
  closePixiEffectPreview();
  WebGAL.gameplay.pixiStage?.removeAllAnimations();
  stopFast();
  WebGAL.gameplay.performController.removeAllPerform();
  WebGAL.gameplay.resetGamePlay();

  // 清空舞台状态表
  const initSceneDataCopy = cloneDeep(initState);
  const currentVars = stageStateManager.getCalculationStageState().GameVar;
  if (commitStageState) {
    stageStateManager.resetAllStageState(initSceneDataCopy, { skipAnimation: true });
  } else {
    stageStateManager.resetCalculationStageState(initSceneDataCopy);
  }
  if (!resetSceneAndVar) {
    if (commitStageState) {
      stageStateManager.setStageAndCommit('GameVar', currentVars);
    } else {
      stageStateManager.setStage('GameVar', currentVars);
    }
  }
};
