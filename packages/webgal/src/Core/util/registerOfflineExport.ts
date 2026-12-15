import { resolveSpeechFigureIds } from '@/Core/gameScripts/vocal/speakers';
import { offlineExportHost } from '@/Core/util/offlineExportHost';
import { WebGAL } from '@/Core/WebGAL';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { sceneParser } from '@/Core/parser/sceneParser';
import { switchAuto, stopAuto } from '@/Core/controller/gamePlay/autoPlay';
import { nextSentence } from '@/Core/controller/gamePlay/nextSentence';
import { compileSentence } from '@/Stage/TextBox/TextBox';
import { useTextDelay, useTextAnimationDuration } from '@/hooks/useTextOptions';
import { getCharacterLoadingStatus, prepareStageCharacters } from '@/Core/util/sceneCharacterLoading';
import { webgalStore } from '@/store/store';
import { lightingRuntime } from '@/Core/Modules/lighting/lightingRuntime';
import { cameraPreview } from '@/Core/util/syncWithEditor/runtime/cameraPreview';

offlineExportHost?.register({
  core: WebGAL,
  store: webgalStore,
  stageManager: stageStateManager,
  resolveSpeechFigureIds: (target: string) => resolveSpeechFigureIds(target, stageStateManager.getViewStageState()),
  parseScene: sceneParser,
  nativeAuto: switchAuto,
  nativeStopAuto: stopAuto,
  nativeNext: nextSentence,
  compileText: compileSentence,
  textDelay: useTextDelay,
  textAnimation: useTextAnimationDuration,
  getCharacterLoadingStatus,
  async prepareFigures() {
    const stage = WebGAL.gameplay.pixiStage;
    stage?.flushGltfTextures();
    await prepareStageCharacters(stageStateManager.getCalculationStageState(), new AbortController().signal);
  },
  renderFigures() {
    const stage = WebGAL.gameplay.pixiStage;
    stage?.renderGltfPoses();
    stage?.stageMotion.refresh();
    if (stage) cameraPreview.drawDepth(stage);
    lightingRuntime?.refresh(true);
  },
});
