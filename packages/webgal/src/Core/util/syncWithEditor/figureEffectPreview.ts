import type { IScene } from '@/Core/controller/scene/sceneInterface';
import type { SetEffectPayload } from '@/types/editorPreviewProtocol';

const figureEntries = new WeakMap<IScene, Map<string, number | undefined>>();

export function rememberFigureEffectPreview(
  scene: IScene | undefined,
  target: string,
  startLine: number | undefined,
  hasExited: boolean,
  isEntering: boolean,
) {
  if (!scene) return;
  if (hasExited) {
    figureEntries.get(scene)?.delete(target);
  } else if (isEntering) {
    const entries = figureEntries.get(scene) ?? new Map<string, number | undefined>();
    entries.set(target, startLine);
    figureEntries.set(scene, entries);
  }
}

export function allowsFigureEffectPreview(scene: IScene, { target, figureOrigin }: SetEffectPayload) {
  if (!figureOrigin) return true;
  const startLine = figureEntries.get(scene)?.get(target);
  return Number.isInteger(startLine) && startLine === figureOrigin.startLine && scene.sceneName === figureOrigin.sceneName;
}
