import { Bounds, Matrix, RenderTexture, type Application, type Container } from 'pixi.js';
import type { Cubism2InternalModel, Cubism4InternalModel, Live2DModel } from 'pixi-live2d-display-webgal';
import { bfxSignature, paletteMeshes, isCubism2, type LegacyMesh } from './stageLive2dPaletteMeshes';

type CubismModel = Cubism2InternalModel | Cubism4InternalModel;
type PickSprite = Live2DModel<CubismModel>;
type PartKind = 'hair' | 'brow' | 'skip';

interface PickHit {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  mask: Uint8Array;
  visible: Uint8Array;
}

interface PickRow {
  i: number;
  type: PartKind;
  slot: number;
  uv: Float32Array;
  auto: PartKind;
  value: PartKind;
  manual: false;
  hit?: PickHit;
}

interface PickModel {
  shape: string;
  rows: PickRow[];
}

interface DrawLayer {
  q: PickRow;
  v: Float32Array;
  idx: Uint16Array;
  atlas: ImageData;
}

type LegacyDrawer = Cubism2InternalModel['coreModel']['drawParamWebGL'] & {
  clipBufPre_clipContextMask?: unknown;
  _$Uo(slot: number, count: number, indices: Uint16Array, points: Float32Array, uv: Float32Array,
    alpha: number, blend: number, context: unknown): void;
};

function pickRows(sprite: PickSprite): PickRow[] {
  const model = sprite.internalModel;
  // The editor uses drawable indices to restore a selection from its cue.
  const rows: PickRow[] = [];
  const add = (i: number, slot: number, uv: Float32Array) => {
    rows[i] = { i, slot, uv, type: 'skip', auto: 'skip', value: 'skip', manual: false };
  };
  if (isCubism2(model)) {
    const context = model.coreModel.getModelContext();
    for (let i = 0; i < model.drawDataCount; i++) {
      const draw = context.getDrawData(i) as LegacyMesh | null;
      if (draw) add(i, draw.getTextureNo(), draw._$ZL());
    }
  } else {
    const core = model.coreModel;
    const { count } = core.getModel().drawables;
    for (let i = 0; i < count; i++) add(i, core.getDrawableTextureIndices(i), core.getDrawableVertexUvs(i));
  }
  for (const { i, kind } of paletteMeshes(model, sprite)) {
    if (kind !== 'iris') rows[i].type = rows[i].auto = rows[i].value = kind;
  }
  return rows;
}

function atlasImage(sprite: PickSprite, slot: number): ImageData {
  const texture = sprite.textures[slot].baseTexture;
  const source = (texture.resource as { source?: CanvasImageSource & { width: number; height: number } }).source;
  if (!source) throw Error('立绘贴图尚未就绪。');
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(source, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function captureLayers(sprite: PickSprite, transform: Matrix, rows: PickRow[], layers: DrawLayer[]) {
  const inner = sprite.internalModel;
  const ids = new Map(rows.flatMap(q => [[q.uv, q] as const]));
  const atlases: ImageData[] = [];
  const capture = (uv: Float32Array, opacity: number, idx: Uint16Array) => {
    const q = ids.get(uv);
    if (!q || !(opacity > .025)) return;
    const v = inner.getDrawableVertices(q.i);
    const matrix = transform.clone().append(sprite.localTransform).append(inner.localTransform);
    for (let j = 0; j < v.length; j += 2) {
      const x = v[j], y = v[j + 1];
      v[j] = matrix.a * x + matrix.c * y + matrix.tx;
      v[j + 1] = matrix.b * x + matrix.d * y + matrix.ty;
    }
    atlases[q.slot] ??= atlasImage(sprite, q.slot);
    layers.push({ q, v, idx, atlas: atlases[q.slot] });
  };
  if (isCubism2(inner)) {
    const renderer = inner.coreModel.drawParamWebGL as LegacyDrawer;
    const draw = renderer._$Uo;
    renderer._$Uo = function (...args) {
      if (!this.clipBufPre_clipContextMask) capture(args[4], args[5], args[2]);
      return draw.apply(this, args);
    };
    return () => { renderer._$Uo = draw; };
  }
  const renderer = inner.renderer;
  const draw = renderer.drawMesh;
  renderer.drawMesh = function (...args) {
    if (!this.getClippingContextBufferForMask()) capture(args[5], args[6], args[3]);
    return draw.apply(this, args);
  };
  return () => { renderer.drawMesh = draw; };
}

function layerMask({ q, v, idx, atlas }: DrawLayer, image: HTMLCanvasElement) {
  const { uv } = q;
  let x0 = image.width, x1 = 0, y0 = image.height, y1 = 0;
  for (let j = 0; j < v.length; j += 2) {
    x0 = Math.min(x0, v[j]);
    x1 = Math.max(x1, v[j]);
    y0 = Math.min(y0, v[j + 1]);
    y1 = Math.max(y1, v[j + 1]);
  }
  x0 = Math.max(0, Math.floor(x0));
  x1 = Math.min(image.width, Math.ceil(x1));
  y0 = Math.max(0, Math.floor(y0));
  y1 = Math.min(image.height, Math.ceil(y1));
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  const mask = new Uint8Array(w * h);
  for (let j = 0; j < idx.length; j += 3) {
    const a = idx[j] * 2, b = idx[j + 1] * 2, c = idx[j + 2] * 2;
    const ax = v[a], ay = v[a + 1], bx = v[b] - ax, by = v[b + 1] - ay, cx = v[c] - ax, cy = v[c + 1] - ay;
    const det = bx * cy - by * cx;
    if (!det) continue;
    const startX = Math.max(x0, Math.floor(Math.min(ax, v[b], v[c])));
    const endX = Math.min(x1, Math.ceil(Math.max(ax, v[b], v[c])));
    const startY = Math.max(y0, Math.floor(Math.min(ay, v[b + 1], v[c + 1])));
    const endY = Math.min(y1, Math.ceil(Math.max(ay, v[b + 1], v[c + 1])));
    for (let y = startY; y < endY; y++) for (let x = startX; x < endX; x++) {
      const dx = x + .5 - ax, dy = y + .5 - ay;
      const u = (dx * cy - dy * cx) / det, t = (dy * bx - dx * by) / det, z = 1 - u - t;
      if (u < 0 || t < 0 || z < 0) continue;
      const tx = Math.floor(atlas.width * (uv[a] * z + uv[b] * u + uv[c] * t));
      const ty = Math.floor(atlas.height * (1 - uv[a + 1] * z - uv[b + 1] * u - uv[c + 1] * t));
      mask[(y - y0) * w + x - x0] = atlas.data[(ty * atlas.width + tx) * 4 + 3];
    }
  }
  if (mask.some(alpha => alpha > 25)) return { x0, y0, x1, y1, w, mask };
}

export function bfxPickFigure(
  stage: { currentApp: Pick<Application, 'renderer'> | null; requestRender(): void },
  obj: { pixiContainer: Container | null; sourceUrl: string },
) {
  const sprites = obj.pixiContainer?.children.filter((sprite): sprite is PickSprite =>
    'internalModel' in sprite && !!sprite.internalModel,
  );
  if (!sprites?.length) throw Error('选块染色适用于已加载的 Live2D 立绘。');
  const renderer = stage.currentApp?.renderer;
  if (!renderer || !('extract' in renderer)) throw Error('请等待预览就绪后再选块。');
  const layers: DrawLayer[] = [], models: PickModel[] = [], bounds = new Bounds();
  for (const sprite of sprites) {
    sprite.transform.updateLocalTransform();
    bounds.addFrameMatrix(sprite.localTransform, 0, 0, sprite.internalModel.width, sprite.internalModel.height);
  }
  const b = bounds.getRectangle();
  const scale = Math.min(1600 / b.width, 2100 / b.height);
  const transform = new Matrix(scale, 0, 0, scale, -scale * b.x, -scale * b.y);
  const rt = RenderTexture.create({ width: Math.ceil(b.width * scale), height: Math.ceil(b.height * scale) });
  let image: HTMLCanvasElement;
  try {
    for (const [index, sprite] of sprites.entries()) {
      const inner = sprite.internalModel as CubismModel & { bfxPartIndex?: number };
      const rows = pickRows(sprite);
      models[inner.bfxPartIndex ?? index] = { shape: bfxSignature(inner), rows };
      const restore = captureLayers(sprite, transform, rows, layers);
      try {
        renderer.render(sprite, { renderTexture: rt, transform, clear: index === 0 });
      } finally {
        restore();
      }
    }
    image = renderer.extract.canvas(rt);
  } finally {
    rt.destroy(true);
    stage.requestRender();
  }

  // Apply the atlas alpha in front-to-back order, including unselectable layers.
  const covered = new Uint8Array(image.width * image.height);
  const parts: PickRow[] = [];
  for (let n = layers.length - 1; n >= 0; n--) {
    const layer = layers[n];
    const hit = layerMask(layer, image);
    if (!hit) continue;
    const { mask, x0, y0, w } = hit;
    const visible = layer.q.value !== 'skip' ? new Uint8Array(mask.length) : undefined;
    for (let j = 0; j < mask.length; j += w) {
      let at = (y0 + j / w) * image.width + x0;
      for (let i = j; i < j + w; i++, at++) if (mask[i]) {
        const alpha = mask[i] * (255 - covered[at]) / 255;
        if (visible) visible[i] = alpha;
        covered[at] += alpha;
      }
    }
    if (visible) {
      layer.q.hit = { ...hit, visible };
      parts.push(layer.q);
    }
  }
  return { image, models, parts, source: obj.sourceUrl };
}
