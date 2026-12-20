import type {
  Cubism2InternalModel,
  Cubism4InternalModel,
  InternalModel,
  Live2DModel,
} from 'pixi-live2d-display-webgal';

type MeshKind = 'hair' | 'iris' | 'brow';
export interface PaletteMesh {
  i: number;
  kind: MeshKind;
  slot: number;
  uv: Float32Array;
  right?: boolean;
  pupil?: boolean;
}

type LegacyCore = Cubism2InternalModel['coreModel'];
type LegacyContext = ReturnType<LegacyCore['getModelContext']> & {
  _$F2: Array<{ _$p2(): { id: string } }>;
  _$C2(index: number): { _$IP: number };
  update(): void;
};
export type LegacyMesh = NonNullable<ReturnType<LegacyContext['getDrawData']>> & {
  getTextureNo(): number;
  _$ZL(): Float32Array;
};

type CubismModel = Cubism2InternalModel | Cubism4InternalModel;
export function isCubism2(model: InternalModel): model is Cubism2InternalModel {
  return 'getModelContext' in model.coreModel;
}

// 北风 1.2 encodes each selected region as slot.signature.drawableIndex.
export function bfxSignature(inner: InternalModel): string {
  const model = inner as CubismModel;
  const moc = model.settings.moc || '';
  let signature = 2166136261;
  const mix = (value: string) => {
    for (const c of value) signature = Math.imul(signature ^ c.charCodeAt(0), 16777619);
  };
  mix(moc);
  if (isCubism2(model)) {
    const context = model.coreModel.getModelContext();
    for (let i = 0; i < model.drawDataCount; i++) {
      const draw = context.getDrawData(i) as LegacyMesh | null;
      if (!draw) continue;
      const uv = draw._$ZL();
      mix(`${draw.getDrawDataID().id}:${uv.length}:${uv[0]},${uv[1]}`);
    }
  } else {
    const core = model.coreModel;
    const { count, ids } = core.getModel().drawables;
    for (let i = 0; i < count; i++) {
      const uv = core.getDrawableVertexUvs(i);
      mix(`${ids[i]}:${uv.length}:${uv[0]},${uv[1]}`);
    }
  }
  return (signature >>> 0).toString(36);
}

interface Candidate extends Omit<PaletteMesh, 'kind'> {
  type: string;
  label?: string;
}

// 北风 1.2 automatic drawable recognition, restricted to hair, brows and irises.
export function paletteMeshes(inner: CubismModel, sprite: Live2DModel,
  inspect?: Array<{ i: number; slot: number; uv: Float32Array; type: 'hair' | 'brow' | 'skip' }>): PaletteMesh[] {
  const model = inner as CubismModel & { bfxColorMeshes?: PaletteMesh[] };
  if (!inspect && model.bfxColorMeshes) return model.bfxColorMeshes;
  const all = inspect && new Array<Candidate>();
  const bundled =
    /\/figure\/(?:(?:新|%E6%96%B0)\/\d\d_[^/]+\/[^/]+\/(?:adv_)?live2d_[^/]+\.model3\.json|(?:旧|%E6%97%A7)\/(?:anon|mana|mutsumi|nyamu|rana|sakiko|soyo|taki|tomori|uika|umiri)\/[^/]+\/model\.json)(?:[?#]|$)/i.test(
      inner.settings.url,
    );
  const stageRig = bundled && /\/live2d_[^/]+\.model3\.json/.test(inner.settings.url);
  const winter = bundled && /_(?:rana_003_school_winter_jhs|(?:taki_005|uika_006|umiri_008|miku_022)_school_winter_hs|shizuku_025_casual_spring_01)\.model3\.json/.test(inner.settings.url);
  const stockParts: Record<string, Record<string, number[]>> = {
    /* anon/live_event_297_sr */ "n6i9gn":{"cloth":[203,222]},
    /* rana/live_event_250_sr */ "1299prz":{"cloth":[154,178,213,214,224,225,226,227,228,229,230,231,239,240,242,243,244]},
    /* soyo/live_event_250_ur */ "1wx2mp6":{"cloth":[158,186,251,252,262,263,264,265,266,267,268,269,277,278,280,281,282]},
    /* taki/live_event_250_ssr */ "qsi146":{"cloth":[155,171,200,232,233,234,237,238,239,240,252,254,255,256,258,259,267,268,270,271]},
    /* 06_sakiko/casual_spring_01 */ "15bhz0j":{"cloth":[26,27,28,70,72,74,75,76,77,82,100,102,103,104,105,106,113],"skin":[33,34,35,47,48,49,50]},
    /* 06_sakiko/child_casual_spring_01_still */ "1ekhen0":{"skin":[50],"hair":[48,49,58,59]},
    /* 11_umiri/jhs_casual_spring_01_still */ "4bz4ac":{"skin":[51]},
    /* 13_chieri/roomwear_01 */ "ffkr5":{"skin":[107,108,109],"cloth":[58]},
    /* 14_hotaru/child_casual_spring_01_still */ "zf7y70":{"skin":[61,74,75],"cloth":[62]},
    /* 17_miku/child_casual_spring_01_still */ "1k9v98q":{"skin":[55,56],"cloth":[57,58,63,84]},
    /* 18_miyako/live_01 */ "1rkq9cf":{"cloth":[131,137,138,144,200,201]},
    /* 18_miyako/live_01_stage */ "bb9w3p":{"cloth":[76,87,343,344,346,347,349,350,373,432,433,434]},
    /* 21_nonoka/child_casual_spring_01_still */ "1sukiy7":{"skin":[42],"cloth":[43,44,45,46]},
    /* 21_nonoka/live_01_stage */ "qmzt1k":{"cloth":[160,161,162,163,302,304,313,324,327,328]},
    /* 24_shizuku/casual_spring_01 */ "18085ct":{"cloth":[109,112,166,168]},
    /* 29_sub_katsuura/suits_01_still */ "y89gpo":{"cloth":[54,58,59,60],"skin":[53,56]},
    /* 30_sub_kiyotsugu/sweat_01_still */ "1ht6rsq":{"skin":[31]},
    /* 34_sub_mikus_father/casual_spring_01_still */ "3x2wvz":{"skin":[36]},
    /* 41_sub_raikas_grandmother/casual_spring_01_still */ "oa4e57":{"skin":[45]},
    /* 45_sub_shifune/casual_spring_01_still */ "30idoa":{"skin":[43]},
    /* 46_sub_shizukus_maid/01_still */ "1dfqu2r":{"skin":[41]},
    /* 50_sub_yumemita_manager/virtual_01 */ "1ns7rfm":{"skin":[36],"hair":[32,33,47],"cloth":[46]},
    /* 51_yomogi/roomwear_01 */ "70fqtf":{"cloth":[168,169,170,171,180,181,207,429,430],"skin":[182]}
  };
  const parts = bundled ? stockParts[bfxSignature(inner)] : undefined;
  const fixed: string[] = [];
  if (parts) for (const key in parts) for (const i of parts[key]) fixed[i] = key;
  const old = isCubism2(inner) ? (inner.coreModel.getModelContext() as LegacyContext) : null;
  const core = !isCubism2(inner) ? inner.coreModel : null;
  const raw = core?.getModel();
  const { bfxParts } = inner.settings as { bfxParts?: Array<{ Id: string; Name: string }> };
  const labels = new Map((bfxParts ?? []).map((p) => [p.Id, p.Name]));
  const meshes: Candidate[] = [],
    eyeCandidates: Candidate[] = [],
    images: Uint8ClampedArray[] = [],
    unknown: Candidate[] = [];
  // Sample the atlas to distinguish unnamed hair and eye layers from skin and highlights.
  function swatch(q: Candidate) {
    if (!images[q.slot]) {
      const source = (sprite.textures[q.slot]?.baseTexture.resource as { source?: CanvasImageSource })?.source;
      if (!source) return [0, 0];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 384;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(source, 0, 0, 384, 384);
      images[q.slot] = ctx.getImageData(0, 0, 384, 384).data;
    }
    let x0 = 1,
      y0 = 1,
      x1 = 0,
      y1 = 0,
      count = 0,
      skin = 0,
      white = 0;
    for (let j = 0; j < q.uv.length; j += 2) {
      const x = q.uv[j],
        y = 1 - q.uv[j + 1];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const data = images[q.slot];
    for (let y = 1; y <= 7; y++)
      for (let x = 1; x <= 7; x++) {
        const i =
          (Math.floor(384 * (y0 + ((y1 - y0) * y) / 8)) * 384 + Math.floor(384 * (x0 + ((x1 - x0) * x) / 8))) * 4;
        if (data[i + 3] < 65) continue;
        count++;
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        if (
          r > 140 &&
          r - g > 8 &&
          r - b > 9 &&
          (!old || ((r - g > 16 || g - b > 3) && g - b < 16)) &&
          g - b > -13 &&
          g - b < 0.6 * (r - g) + 5 &&
          r - g < 79 &&
          g > 98
        )
          skin++;
        if (Math.min(r, g, b) > 209) white++;
      }
    return [skin / (count || 1), white / (count || 1), count];
  }
  const classify = (name: string) =>
    /\.psd$/i.test(name)
      ? ''
      : /瞳.*(?:HL|ハイライト|光)|(?:eye|pupil|iris).*(?:hl|highlight|shine)|眼.*高光|^\**ハイライト$/i.test(name)
      ? 'glint'
      : /髪飾|髪留|hair.?acc|hair.?pin|hair.?band|hair.?tie|highlight|ハイライト|瞳HL/i.test(name)
      ? 'skip'
      : /iris|pupil|eyeball|瞳|虹膜/i.test(name)
      ? 'iris'
      : /eyebrow|brow|mayu|まゆ|眉(?!間)/i.test(name)
      ? 'brow'
      : /hair|bangs|髪|髮|头发|頭髮|後頭部/i.test(name)
      ? 'hair'
      : /まつげ|まぶた|二重|白目|口|表情|汗|涙|メガネ|眉間|lip|mouth|tear|lash|glasses|eyewhite/i.test(name)
      ? 'skip'
      : /^(?:\**[左右]目[LR]?|\**[目眼][LR]?|[左右]眼)$|EYE_[LR]|^Eye[LR]$/i.test(name)
      ? 'eye'
      : /服|衣|シャツ|セーター|リボン|上着|ベスト|スカート|ズボン|袖|ベルト|襟|タイ|ボタン|ジャケット|ワンピ|コート|パンツ|フリル|ドレス|shirt|cloth|coat|skirt|ribbon|dress|sleeve|jacket|uniform|pants|vest|领|裙/i.test(
          name,
        )
      ? 'cloth'
      : /輪郭|顔|頬|鼻|耳|首|肌|手|指|face|cheek|headskin|neck|skin(?!ning)|nose|ear\b|_EAR_|hand|脸|脖/i.test(name)
      ? 'skin'
      : /腕|胴|身|肩|素体|肘|脚|腰|胸|足|arm|body|leg|bust|torso|体|上半|下半/i.test(name)
      ? 'body'
      : '';
  const parentIndices = (raw?.drawables as { parentPartIndices?: Int32Array } | undefined)?.parentPartIndices;
  for (let i = 0; i < (isCubism2(inner) ? inner.drawDataCount : raw!.drawables.count); i++) {
    const draw = old?.getDrawData(i) as LegacyMesh | undefined;
    const part = old ? old._$F2[old._$C2(i)._$IP]._$p2().id : '';
    let type = classify(draw ? draw.getDrawDataID().id : raw!.drawables.ids[i]);
    if (old) type = type || classify(part);
    const parent = parentIndices?.[i] ?? -1;
    if (raw)
      for (let p = parent; !type && p >= 0; p = raw.parts.parentIndices[p])
        type = classify(labels.get(raw.parts.ids[p]) || raw.parts.ids[p]);
    const mesh: Candidate = {
      i,
      type,
      slot: draw ? draw.getTextureNo() : core!.getDrawableTextureIndices(i),
      uv: draw ? draw._$ZL() : core!.getDrawableVertexUvs(i),
    };
    all?.push(mesh);
    const parentId = old ? part : raw!.parts.ids[parent],
      label = old ? part : labels.get(parentId) || (bundled ? parentId : '');
    if (!old) {
      if (label === '*開け目') mesh.type = type = 'iris';
      if (label === '通常' || label === '*まつげ') mesh.label = label;
    }
    if (bundled) {
      if (old && part === 'PARTS_LOWER') type = 'cloth';
      if (!old && label) {
        if (
          /トップス|インナー|アウター|パーカー|短パン|ボトム|フード|ジッパー|チャック|コルセット|ケープ|チュール|部屋着|レオタード|ファスナー|たすき|スカーフ|袖落ち影|靴(?!下)/.test(
            label,
          )
        )
          type = 'cloth';
        if (!type && /ヒザ|太モモ|デコルテ|ヒジ下/.test(label)) type = 'body';
        if (!type && /もみあげ|三つ編み|サイドテール|お団子/.test(label)) type = 'hair';
        if (/^(?:\**[左右]?(?:HL\d*|hi|目_?ハイライト)|瞳hi)$/i.test(label)) type = 'glint';
        if (label === '*開け目' && /miyako_014/.test(inner.settings.url)) type = 'skip';
      }
      if (fixed[i]) {
        if (fixed[i] === 'hair') meshes.push({ ...mesh, type: 'hair' });
        continue;
      }
      mesh.type = type;
    }
    if (type === 'eye') {
      eyeCandidates.push(mesh);
      continue;
    }
    if (!type || (type === 'skip' && mesh.label)) {
      unknown.push(mesh);
      continue;
    }
    if (winter && /^(?:[左右]?(?:胴体?|胸.*|腕|肘|袖落ち影)|上腕|前腕_ジャケット)$/.test(label)) continue;
    if (['iris', 'glint', 'brow', 'hair'].includes(type)) meshes.push(mesh);
  }
  if (!old && !meshes.some((q) => q.type === 'iris')) {
    for (const q of meshes)
      if (q.type === 'glint') {
        const b = inner.getDrawableBounds(q.i);
        if (b.width > inner.originalHeight * 0.012 && b.height > inner.originalHeight * 0.012)
          q.type = swatch(q)[1] > 0.7 ? 'skip' : 'iris';
      }
    if (!meshes.some((q) => q.type === 'iris')) {
      const normal = unknown.filter(
        (q) => q.label === '通常' && inner.getDrawableBounds(q.i).height > inner.getDrawableBounds(q.i).width,
      );
      if (normal.length === 2)
        for (const q of normal) {
          q.type = 'iris';
          meshes.push(q);
        }
    }
  }
  const single = meshes.filter((q) => q.type === 'iris');
  if (single.length) {
    const points = single.map((q) => inner.getDrawableBounds(q.i));
    if (Math.max(...points.map((b) => b.x)) - Math.min(...points.map((b) => b.x)) < inner.originalWidth * 0.03) {
      for (const q of eyeCandidates.concat(unknown.filter((q) => q.label === '*まつげ'))) {
        const b = inner.getDrawableBounds(q.i);
        if (
          points.some(
            (t) =>
              Math.abs(b.x - t.x) > inner.originalWidth * 0.036 &&
              Math.abs(b.width - t.width) < 4 &&
              Math.abs(b.height - t.height) < 4 &&
              Math.abs(b.y - t.y) < 8,
          )
        ) {
          q.type = 'iris';
          meshes.push(q);
        }
      }
    }
  }
  if (!old && !labels.size && !single.length) eyeCandidates.push(...unknown);
  if (eyeCandidates.length && !single.length) {
    const id = isCubism2(inner)
      ? inner.eyeballXParamIndex
      : raw!.parameters.ids.findIndex((k) => /eye_?ball_?x/i.test(k));
    if (id >= 0) {
      const base = isCubism2(inner) ? inner.coreModel.getParamFloat(id) : inner.coreModel.getParameterValueByIndex(id);
      const move = (v: number) => {
        if (isCubism2(inner)) {
          inner.coreModel.setParamFloat(id, v);
          old!.update();
        } else {
          inner.coreModel.setParameterValueByIndex(id, v);
          inner.coreModel.update();
        }
      };
      try {
        move(-1);
        const left = eyeCandidates.map((q) => inner.getDrawableBounds(q.i));
        move(1);
        eyeCandidates.forEach((q, j) => {
          if (Math.abs(inner.getDrawableBounds(q.i).x - left[j].x) > inner.originalHeight * 0.0006) {
            q.type = 'iris';
            meshes.push(q);
          }
        });
      } finally {
        move(base);
      }
    }
    if (!meshes.some((q) => q.type === 'iris') && labels.size) {
      for (const q of eyeCandidates) {
        const b = inner.getDrawableBounds(q.i);
        if (b.height > b.width * 0.72 && b.width > inner.originalWidth * 0.012 && swatch(q)[1] < 0.58) {
          q.type = 'iris';
          meshes.push(q);
        }
      }
    }
  }
  const eyes = meshes.filter((q) => q.type === 'iris');
  if (eyes.length) {
    const boxes = eyes.map((q) => inner.getDrawableBounds(q.i));
    const mid = (Math.min(...boxes.map((b) => b.x)) + Math.max(...boxes.map((b) => b.x + b.width))) / 2;
    eyes.forEach((q, i) => (q.right = boxes[i].x + boxes[i].width / 2 > mid));
    for (const right of [false, true]) {
      const side = eyes.filter((q) => q.right === right);
      if (!side.length) continue;
      const area = (q: Candidate) => {
        const b = inner.getDrawableBounds(q.i);
        return b.width * b.height;
      };
      const active = bundled && !old ? side.filter((q) => raw!.drawables.opacities[q.i] > 0.5) : side;
      const pupil = (active.length ? active : side).reduce((a, b) => (area(a) > area(b) ? a : b));
      pupil.pupil = !sprite.parent?.children.some(s => s !== sprite && 'internalModel' in s && s.internalModel)
        || side.some(q => !!swatch(q)[2]);
      if (stageRig || (bundled && /_still\.model3\.json/.test(inner.settings.url))) {
        const b = inner.getDrawableBounds(pupil.i),
          order = raw!.drawables.renderOrders[pupil.i];
        for (const q of eyeCandidates.concat(side)) {
          if (q === pupil || raw!.drawables.renderOrders[q.i] <= order) continue;
          const t = inner.getDrawableBounds(q.i);
          if (
            Math.abs(t.x + t.width * 0.5 - b.x - b.width * 0.5) > b.width * 0.66 ||
            Math.abs(t.y + t.height * 0.5 - b.y - b.height * 0.5) > b.height * 0.65 ||
            swatch(q)[1] < 0.48
          )
            continue;
          q.type = 'glint';
          q.right = right;
          if (!meshes.includes(q)) meshes.push(q);
        }
      }
      for (const q of side)
        if (q !== pupil && area(q) < area(pupil) * 0.45 && (old || swatch(q)[1] > 0.48)) q.type = 'glint';
    }
    if (!old && (!labels.size || !meshes.some((q) => q.type === 'hair'))) {
      const b = boxes[0],
        eyeY = b.y + b.height * 0.5;
      for (const q of unknown)
        if (!meshes.includes(q)) {
          const t = inner.getDrawableBounds(q.i);
          if (t.y + t.height * 0.5 > eyeY + b.height * 1.3 && t.y > eyeY - b.height) continue;
          if (t.height > b.height * 1.35 && (t.width > b.width * 0.54 || t.height > b.height * 2) && swatch(q)[0] <= 0.6) {
            q.type = 'hair';
            meshes.push(q);
          }
        }
    }
  }
  if (inspect && all) {
    const byId = new Map(meshes.map(q => [q.i, q.type]));
    for (const { i, slot, uv } of all) {
      const type = byId.get(i);
      inspect.push({ i, slot, uv, type: type === 'hair' || type === 'brow' ? type : 'skip' });
    }
  }
  const selected = meshes.flatMap<PaletteMesh>(({ type, i, slot, uv, right, pupil }) =>
    type === 'hair' || type === 'brow' || type === 'iris' ? [{ i, slot, uv, right, pupil, kind: type }] : [],
  );
  if (!inspect) model.bfxColorMeshes = selected;
  return selected;
}
