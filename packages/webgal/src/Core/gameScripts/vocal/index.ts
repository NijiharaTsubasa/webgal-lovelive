import { ISentence } from '@/Core/controller/scene/sceneInterface';
import { logger } from '@/Core/util/logger';
import { getFigurePositionFromArgs, getNumberArgByKey, getStringArgByKey } from '@/Core/util/getSentenceArg';
import type PixiStage from '@/Core/controller/stage/pixi/PixiController';
import {
  audioContextWrapper,
  ensureAudioContextReady,
  getAudioLevel,
  performBlinkAnimation,
  performMouthAnimation,
  resetMaxAudioLevel,
  updateMaxAudioLevel,
} from '@/Core/gameScripts/vocal/vocalAnimation';
import { WebGAL } from '@/Core/WebGAL';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';

/**
 * 播放一段语音
 * @param sentence 语句
 */
export const playVocal = (sentence: ISentence) => {
  logger.debug('play vocal');
  const performInitName = 'vocal-play';

  const url = getStringArgByKey(sentence, 'vocal') ?? ''; // 获取语音的url
  let volume = getNumberArgByKey(sentence, 'volume') ?? 100; // 获取语音的音量比
  volume = Math.max(0, Math.min(volume, 100)); // 限制音量在 0-100 之间

  const pos = getFigurePositionFromArgs(sentence) || 'center';

  const key = getStringArgByKey(sentence, 'figureId') || `fig-${pos}`;

  let speech: ReturnType<PixiStage['beginVocalSpeech']> | undefined;

  // 先停止之前的语音
  WebGAL.gameplay.performController.unmountPerform('vocal-play', true);

  // 获得舞台状态
  stageStateManager.setStage('playVocal', url);
  stageStateManager.setStage('vocal', url);
  stageStateManager.setStage('vocalVolume', volume);

  let isOver = false;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  let blinkEndTimer: ReturnType<typeof setTimeout> | undefined;

  const finishPerform = (error?: unknown) => {
    if (error) {
      logger.warn('Vocal play was blocked by browser autoplay policy or audio activation state.', error);
    }
    isOver = true;
    WebGAL.gameplay.performController.unmountPerform(performInitName);
  };

  /**
   * 嘴型同步
   */

  return {
    performName: performInitName,
    duration: 1000 * 60 * 60,
    isHoldOn: false,
    skipNextCollect: true,
    startFunction: () => {
      startTimer = setTimeout(async () => {
        if (isOver) return;
        const VocalControl = document.getElementById('currentVocal') as HTMLMediaElement | null;
        if (VocalControl === null) {
          isOver = true;
          return;
        }
        VocalControl.currentTime = 0;
        const stage = WebGAL.gameplay.pixiStage;
        const owner = stage?.beginVocalSpeech(key);
        speech = owner;
        const animationItem = owner?.lead;
        if (owner && animationItem) {
          resetMaxAudioLevel();
          const isAudioContextReady = await ensureAudioContextReady();
          if (isOver) return;
          if (isAudioContextReady && audioContextWrapper.audioContext) {
            if (!audioContextWrapper.analyser) {
              audioContextWrapper.analyser = audioContextWrapper.audioContext.createAnalyser();
              // Keep the analyser responsive; the envelope in performMouthAnimation shapes the mouth
              audioContextWrapper.analyser.smoothingTimeConstant = 0.4;
            }

            const live2dLead = key.includes('+') && stage?.getStageObjByKey(animationItem.targetId)?.sourceType === 'live2d';
            const analyser = audioContextWrapper.analyser;
            analyser.fftSize = live2dLead ? 2048 : 256;
            const pcm = live2dLead ? new Float32Array(analyser.fftSize) : undefined;
            const bins = new Uint8Array(analyser.frequencyBinCount);
            const vocalControl = document.getElementById('currentVocal') as HTMLMediaElement;

            if (!audioContextWrapper.source || audioContextWrapper.source.mediaElement !== vocalControl) {
              if (audioContextWrapper.source) {
                audioContextWrapper.source.disconnect();
              }
              audioContextWrapper.source = audioContextWrapper.audioContext.createMediaElementSource(vocalControl);
              audioContextWrapper.source.connect(audioContextWrapper.analyser);
            }

            audioContextWrapper.analyser.connect(audioContextWrapper.audioContext.destination);

            // Lip-sync Animation
            audioContextWrapper.audioLevelInterval = setInterval(() => {
              if (!owner.isCurrent()) return;
              const audioLevel = pcm ? getLive2dVoiceLevel(analyser, pcm) : getAudioLevel(analyser, bins, bins.length);
              updateMaxAudioLevel(audioLevel);

              performMouthAnimation(key, audioLevel, animationItem, pos, live2dLead);
            }, 50);
          } else {
            logger.warn('AudioContext is not ready, skip lip-sync analyzer for this vocal.');
          }

          const animationEndTime = Date.now() + 10000;
          performBlinkAnimation(key, animationItem, pos, animationEndTime, owner.isCurrent);

          blinkEndTimer = setTimeout(() => {
            clearTimeout(audioContextWrapper.blinkTimerID);
          }, 10000);
        }

        VocalControl.play().catch(finishPerform);

        VocalControl.onended = () => {
          finishPerform();
        };
      }, 1);
    },
    stopFunction: () => {
      isOver = true;
      if (startTimer) clearTimeout(startTimer);
      if (blinkEndTimer) clearTimeout(blinkEndTimer);
      clearInterval(audioContextWrapper.audioLevelInterval);
      const VocalControl = document.getElementById('currentVocal') as HTMLMediaElement | null;
      if (VocalControl) {
        VocalControl.pause();
        VocalControl.onended = null;
      }
      speech?.stop();
      clearTimeout(audioContextWrapper.blinkTimerID);
    },
    blockingNext: () => false,
    blockingAuto: () => {
      return !isOver;
    },
  };
};

function getLive2dVoiceLevel(analyser: AnalyserNode, pcm: Float32Array) {
  analyser.getFloatTimeDomainData(pcm);
  let sum = 0;
  for (const sample of pcm) sum += sample * sample;
  return 512 * Math.sqrt(sum / pcm.length);
}
