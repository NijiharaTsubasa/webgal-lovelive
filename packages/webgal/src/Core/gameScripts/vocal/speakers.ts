import type { IStageState } from '@/Core/Modules/stage/stageInterface';
import { WebGAL } from '@/Core/WebGAL';

// A later line can take over one member while the previous audio is still playing.
const owners = new Map<string, symbol>();

export function resolveSpeechFigureIds(target: string, state: IStageState): string[] {
  if (!target.includes('+') || state.freeFigure.some(f => f.key === target && f.name)) return [target];
  return [...new Set(target.split('+').filter(id => id && state.figureAssociatedAnimation.some(item => item.targetId === id)))];
}

export function beginSpeech(target: string, state: IStageState, position: string) {
  const owner = Symbol();
  const speakers = resolveSpeechFigureIds(target, state).map(key => {
    const item = state.figureAssociatedAnimation.find(entry => entry.targetId === key);
    owners.set(key, owner);
    const pos = state.freeFigure.find(f => f.key === key)?.basePosition ?? position;
    return { key, item, pos };
  });
  return {
    hasAnimation: speakers.some(s => !!s.item),
    mouth(level: number, shape: string) {
      const stage = WebGAL.gameplay.pixiStage;
      for (const { key, item, pos } of speakers) {
        if (owners.get(key) !== owner) continue;
        stage?.setModelMouthY(key, level);
        if (item) stage?.performMouthSyncAnimation(key, item, shape, pos);
      }
    },
    blink(shape: string) {
      for (const { key, item, pos } of speakers) {
        if (item && owners.get(key) === owner) WebGAL.gameplay.pixiStage?.performBlinkAnimation(key, item, shape, pos);
      }
    },
    stop(reset = true) {
      const stage = WebGAL.gameplay.pixiStage;
      for (const { key, item, pos } of speakers) {
        if (owners.get(key) !== owner) continue;
        owners.delete(key);
        if (!reset) continue;
        stage?.resetMouthY(key);
        if (item) stage?.performMouthSyncAnimation(key, item, 'closed', pos);
      }
    },
  };
}

export type Speech = ReturnType<typeof beginSpeech>;
