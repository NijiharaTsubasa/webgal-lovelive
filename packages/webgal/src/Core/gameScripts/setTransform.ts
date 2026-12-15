import { ISentence } from '@/Core/controller/scene/sceneInterface';
import { IPerform } from '@/Core/Modules/perform/performInterface';
import { getBooleanArgByKey, getNumberArgByKey, getStringArgByKey } from '@/Core/util/getSentenceArg';
import { IAnimationObject } from '@/Core/controller/stage/pixi/PixiController';
import { getActiveStageCamera, updateCameraTarget } from '@/Core/controller/stage/pixi/cameraStage';
import { logger } from '@/Core/util/logger';
import { AnimationFrame, IUserAnimation } from '../Modules/animations';
import { generateTransformAnimationObj } from '@/Core/controller/stage/pixi/animations/generateTransformAnimationObj';
import { WebGAL } from '@/Core/WebGAL';
import { applyAnimationEndState, getAnimateDuration } from '../Modules/animationFunctions';
import { v4 as uuid } from 'uuid';
import { generateTimelineObj } from '@/Core/controller/stage/pixi/animations/timeline';
import { parseSetTransformFrame } from './parseTransformFrame';
/**
 * 设置变换
 * @param sentence
 */
export const setTransform = (sentence: ISentence): IPerform => {
  const animationName = uuid();
  const animationString = sentence.content;
  let animationObj: AnimationFrame[];

  const duration = getNumberArgByKey(sentence, 'duration') ?? 500;
  const ease = getStringArgByKey(sentence, 'ease') ?? '';
  const writeDefault = getBooleanArgByKey(sentence, 'writeDefault') ?? false;
  const target = getStringArgByKey(sentence, 'target') ?? '0';
  const keep = getBooleanArgByKey(sentence, 'keep') ?? false;
  const parallel = getBooleanArgByKey(sentence, 'parallel') ?? false;
  const track = getActiveStageCamera()?.cameraTrack?.(target);
  const writeFullEffect = !track && !parallel && !(getBooleanArgByKey(sentence, 'ignoreDefault') ?? false);

  const performInitName = `animation-${target}`;
  const performName = parallel ? `${performInitName}#${animationName}` : performInitName;

  if (!parallel) WebGAL.gameplay.performController.unmountPerform(performInitName, true);

  const frame = parseSetTransformFrame(animationString);
  const turn = frame?.rotation != null && Number.isFinite(frame.rotation);
  if (frame) {
    animationObj = generateTransformAnimationObj(target, frame, duration, ease, writeFullEffect);
    if (track) {
      const first = animationObj[0];
      const live = WebGAL.gameplay.pixiStage?.getStageObjByKey(target)?.pixiContainer;
      // The transform takes over only its explicit axes from the currently visible frame.
      for (const key of ['position', 'scale'] as const) {
        const axes = frame[key];
        if (axes?.x == null && axes?.y == null) {
          delete frame[key];
          delete first[key];
          continue;
        }
        if (!live) continue;
        first[key] = { ...first[key] };
        const current = key === 'scale' ? live.scale : live;
        for (const axis of ['x', 'y'] as const) {
          if (axes[axis] != null) first[key]![axis] = current[axis];
        }
      }
      if (turn) first.rotation = live?.rotation ?? track.start.rotation ?? 0;
      if (turn || frame.position || frame.scale) {
        track.manual = {
          position: { ...track.manual?.position, ...frame.position },
          scale: { ...track.manual?.scale, ...frame.scale },
          rotation: frame.rotation ?? track.manual?.rotation,
        };
      }
    }
  } else {
    animationObj = [];
  }

  const newAnimation: IUserAnimation = { name: animationName, effects: animationObj };
  WebGAL.animationManager.addAnimation(newAnimation);
  const animationDuration = getAnimateDuration(animationName);
  const animationTimeline = applyAnimationEndState(animationName, target, writeDefault, writeFullEffect);
  if (frame && (turn || (track && (frame.position || frame.scale)))) {
    updateCameraTarget(target, undefined, track ? frame : { rotation: frame.rotation }, true);
  }
  const key = `${target}-${animationName}-${animationDuration}`;
  let keepAnimationStopped = false;
  const startFunction = () => {
    if (keep && keepAnimationStopped) {
      return;
    }
    const animationObj: IAnimationObject | null = animationTimeline
      ? generateTimelineObj(animationTimeline, target, animationDuration)
      : null;
    if (animationObj) {
      logger.debug(`动画${animationName}作用在${target}`, animationDuration);
      WebGAL.gameplay.pixiStage?.registerAnimation(animationObj, key, target);
    }
  };
  const stopFunction = () => {
    if (keep) {
      WebGAL.gameplay.pixiStage?.removeAnimationWithoutSetEndState(key);
      keepAnimationStopped = true;
      return;
    }
    // 终态已在命令函数阶段写入 effects，这里只把容器推到终态，不回写演算状态
    WebGAL.gameplay.pixiStage?.removeAnimation(key);
  };

  return {
    performName: performName,
    duration: animationDuration,
    isHoldOn: keep,
    startFunction,
    stopFunction,
    blockingNext: () => false,
    blockingAuto: () => !keep,
  };
};
