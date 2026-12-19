import type { IStageState } from '@/Core/Modules/stage/stageInterface';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import { WebGAL } from '@/Core/WebGAL';

// A later line can take over one member while the previous audio is still playing.
const owners = new Map<string, { grouped: boolean }>();

export function resolveSpeechFigureIds(target: string, state: IStageState): string[] {
  if (!target.includes('+') || state.freeFigure.some(figure => figure.key === target && figure.name)) return [target];
  return [...new Set(target.split('+').filter(Boolean))];
}

export function releaseGroupedSpeaker(key: string) {
  if (owners.get(key)?.grouped) owners.delete(key);
  else return;
  WebGAL.gameplay.pixiStage?.resetMouthY(key);
}

export function beginSpeech(target: string, state: IStageState, position: string, vocal = false) {
  const targets = resolveSpeechFigureIds(target, state);
  const grouped = targets.length !== 1 || targets[0] !== target;
  const owner = { grouped };
  const speakers = targets.map(key => {
    const item = state.figureAssociatedAnimation.find(entry => entry.targetId === key);
    owners.set(key, owner);
    const pos = state.freeFigure.find(f => f.key === key)?.basePosition ?? position;
    return { key, item, pos };
  });
  const lead = speakers.find(speaker => speaker.item);
  const findAnimation = (key: string) => grouped
    ? stageStateManager.getCalculationStageState().figureAssociatedAnimation.find(item => item.targetId === key)
    : speakers.find(speaker => speaker.key === key)?.item;
  if (vocal && grouped && lead) {
    for (const key of targets) WebGAL.gameplay.pixiStage?.setModelMouthY(key, 50);
  }
  return {
    hasAnimation: !!lead,
    mouth(level: number, shape: string) {
      const stage = WebGAL.gameplay.pixiStage;
      for (const { key, pos } of speakers) {
        if (owners.get(key) !== owner) continue;
        stage?.setModelMouthY(key, level);
        const item = findAnimation(key);
        if (item) stage?.performMouthSyncAnimation(key, item, shape, pos);
      }
    },
    blink(shape: string) {
      for (const { key, pos } of speakers) {
        const item = findAnimation(key);
        if (item && owners.get(key) === owner) WebGAL.gameplay.pixiStage?.performBlinkAnimation(key, item, shape, pos);
      }
    },
    stop(reset = true) {
      const stage = WebGAL.gameplay.pixiStage;
      for (const { key, pos } of speakers) {
        if (owners.get(key) !== owner) continue;
        owners.delete(key);
        if (!reset) continue;
        stage?.resetMouthY(key);
        const item = findAnimation(key);
        if (item) stage?.performMouthSyncAnimation(key, item, 'closed', pos);
      }
    },
  };
}

export type Speech = ReturnType<typeof beginSpeech>;
