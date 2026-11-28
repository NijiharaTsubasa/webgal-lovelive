import type { Cubism2InternalModel, Cubism4InternalModel } from 'pixi-live2d-display-webgal';

type MeshKind = 'hair' | 'iris' | 'brow';
export interface PaletteMesh {
  kind: MeshKind;
  slot: number;
  uv: Float32Array;
}

// Part labels may be Japanese, English or Chinese. The original matching order
// excludes ornaments and highlights before testing the color channels.
function classify(name: string): MeshKind | 'skip' | '' {
  if (/髪飾|髪留|hair.?acc|hair.?pin|hair.?band|hair.?tie|highlight|ハイライト|瞳HL/i.test(name)) return 'skip';
  if (/iris|pupil|eyeball|瞳|虹膜/i.test(name)) return 'iris';
  if (/eyebrow|brow|mayu|まゆ|眉(?!間)/i.test(name)) return 'brow';
  return /hair|bangs|髪|髮|头发|頭髮|後頭部/i.test(name) ? 'hair' : '';
}

type LegacyCore = Cubism2InternalModel['coreModel'];
type LegacyContext = ReturnType<LegacyCore['getModelContext']> & {
  _$F2: Array<{ _$p2(): { id: string } }>;
  _$C2(index: number): { _$IP: number };
  update(): void;
};
type LegacyMesh = NonNullable<ReturnType<LegacyContext['getDrawData']>> & {
  getTextureNo(): number;
  _$ZL(): Float32Array;
};

export function cubism2PaletteMeshes(model: Cubism2InternalModel): PaletteMesh[] {
  const core = model.coreModel;
  const context = core.getModelContext() as LegacyContext;
  const meshes: PaletteMesh[] = [];
  const eyeCandidates: Array<{ index: number; slot: number; uv: Float32Array }> = [];
  for (let index = 0; index < model.drawDataCount; index++) {
    const draw = context.getDrawData(index) as LegacyMesh | null;
    if (!draw) continue;
    const part = context._$F2[context._$C2(index)._$IP]?._$p2().id ?? '';
    const kind = classify(draw.getDrawDataID().id) || classify(part);
    const mesh = { slot: draw.getTextureNo(), uv: draw._$ZL() };
    if (kind && kind !== 'skip') meshes.push({ ...mesh, kind });
    else if (!kind && /EYE_[LR]/i.test(part)) eyeCandidates.push({ ...mesh, index });
  }
  // A legacy eye part groups the whites, lashes and iris. Only the meshes that
  // move when probing the horizontal gaze endpoints take the iris color.
  if (eyeCandidates.length) {
    const id = model.eyeballXParamIndex;
    const before = core.getParamFloat(id);
    const threshold = core.getCanvasHeight() * .0005;
    try {
      core.setParamFloat(id, -1);
      context.update();
      const left = eyeCandidates.map(({ index }) => core.getTransformedPoints(index)?.slice());
      core.setParamFloat(id, 1);
      context.update();
      eyeCandidates.forEach(({ index, slot, uv }, candidate) => {
        const leftPoints = left[candidate];
        const rightPoints = core.getTransformedPoints(index);
        if (leftPoints && rightPoints?.some((value, j) => Math.abs(value - leftPoints[j]) > threshold)) {
          meshes.push({ slot, uv, kind: 'iris' });
        }
      });
    } finally {
      core.setParamFloat(id, before);
      context.update();
    }
  }
  return meshes;
}

export function cubism4PaletteMeshes(model: Cubism4InternalModel, labels: ReadonlyMap<string, string>): PaletteMesh[] {
  const core = model.coreModel;
  const { drawables, parts } = core.getModel();
  const { parentPartIndices } = drawables as typeof drawables & { parentPartIndices?: Int32Array };
  const meshes: PaletteMesh[] = [];
  for (let index = 0; index < drawables.count; index++) {
    let kind = classify(drawables.ids[index]);
    for (let part = parentPartIndices?.[index] ?? -1; !kind && part >= 0; part = parts.parentIndices[part]) {
      const id = parts.ids[part];
      kind = classify(labels.get(id) || id);
    }
    if (kind && kind !== 'skip') {
      meshes.push({ kind, slot: core.getDrawableTextureIndices(index), uv: core.getDrawableVertexUvs(index) });
    }
  }
  return meshes;
}
