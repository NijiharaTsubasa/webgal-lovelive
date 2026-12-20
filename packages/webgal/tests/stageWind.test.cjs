const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const PIXI = require('pixi.js');
const ts = require('typescript');

const sourceDir = path.resolve(__dirname, '../src/Core/controller/stage/pixi');
const compiled = Object.fromEntries(['stageWind', 'stageWindLive2D', 'stageFigurePose'].map((moduleName) => [
  './' + moduleName,
  ts.transpileModule(fs.readFileSync(path.join(sourceDir, moduleName + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
]));

function fixture() {
  const GameVar = {};
  const stageStateManager = {
    getCalculationStageState: () => ({ GameVar }),
    setStageVar: ({ key, value }) => { GameVar[key] = value; },
  };
  const clock = { __exportCurrentSimulationMs: 0, performance: { now: () => 2000, timeOrigin: 1000 } };
  const modules = new Map();
  const gameplay = {};
  function load(name) {
    if (name === '@/Core/Modules/perform/performInterface') return { createNonePerform: x => x };
    if (name === '@/Core/WebGAL') return { WebGAL: { gameplay } };
    if (name === '@/Core/util/logger') return { logger: { warn() {} } };
    if (name === '@/Core/Modules/stage/stageStateManager') return { stageStateManager };
    if (!modules.has(name)) {
      const exported = {};
      modules.set(name, exported);
      vm.runInNewContext(compiled[name], {
        exports: exported, require: load, ...clock,
        get __exportCurrentSimulationMs() { return clock.__exportCurrentSimulationMs; },
      });
    }
    return modules.get(name);
  }
  const { StageWind, executeMotion, previewMotion, clearMotion, sampleMotion: sampleWind, windTargetStrength } = load('./stageWind');
  const { installWindPhysicsLabels, bindLive2DWind, poseData } = load('./stageWindLive2D');
  const state = () => JSON.parse(GameVar.__BFX_setWind);
  const figureObjects = [];
  const layer = new PIXI.Container();
  const makeStage = () => {
    const wind = new StageWind({ figureObjects }, layer);
    gameplay.pixiStage = { figureObjects, stageMotion: { wind }, updateTickerStatus() {}, requestRender() {} };
    return Object.assign(wind, {
      setWind: input => executeMotion({ commandRaw: 'setWind', content: JSON.stringify(input) }),
      set: (owner, input, replay) => previewMotion(owner, 'setWind', input, replay),
      clear: clearMotion,
    });
  };
  return { figureObjects, layer, makeStage, clock, state, sampleWind, windTargetStrength, installWindPhysicsLabels, bindLive2DWind, poseData };
}

test('3D wind uses fixed-step time, the live sprite transform and the current target or preview', () => {
  const { layer, makeStage, clock } = fixture();
  const stage = makeStage();
  const parent = new PIXI.Container(), sprite = new PIXI.Container();
  layer.addChild(parent); parent.addChild(sprite);
  const frame = stage.bindCharacter('A', sprite);
  const other = stage.bindCharacter('B', parent);
  assert.equal(frame(.05, 1), undefined);
  stage.setWind({ target: 'A', strength: 100, gust: 0, lift: 45, cloth: 80, fade: 100 }, false);
  clock.__exportCurrentSimulationMs = 100;
  parent.scale.set(-2, 3);
  const at = frame(.1, 1);
  assert.equal(at(.05).hair, .5);
  const full = at(0);
  assert.equal(full.hair, 1); assert.ok(full.cloth > 0); assert.equal(full.lift, .45);
  assert.equal(full.rightX, -1); assert.equal(full.upY, 1);
  assert.equal(other(.05, 1)(0), null);
  parent.scale.set(1, 1);
  sprite.rotation = Math.PI / 2;
  const rotated = frame(.05, 1)(0);
  assert.ok(Math.abs(rotated.rightY - 1) < 1e-8 && Math.abs(rotated.upX + 1) < 1e-8);
  stage.set('editor', { target: 'B', direction: -1, fade: 0, lift: 80 });
  assert.equal(frame(.05, 1)(0), null);
  const draft = other(.05, 1)(0);
  assert.ok(draft.hair < 0 && draft.lift > 0);
  stage.clear('editor');
  assert.equal(frame(.05, 1)(0).hair, 1);
  stage.setWind({ enabled: false, fade: 0 }, false);
  clock.__exportCurrentSimulationMs = 400;
  assert.equal(frame(.05, 1), undefined);
});

test('garments and accessories follow separate waves across authored strengths while steady wind on hair stays steady', () => {
  const { layer, makeStage, clock } = fixture();
  const stage = makeStage();
  const frame = stage.bindCharacter('actor', layer);
  function samples(strength, direction, cloth, accessory) {
    clock.__exportCurrentSimulationMs = 0;
    stage.clear('preview');
    stage.set('preview', { strength, direction, gust: 0, period: 4, hair: 100, cloth, accessory, fade: 0 });
    return Array.from({ length: 9 }, (_, i) => {
      clock.__exportCurrentSimulationMs = i * 500;
      return { ...frame(0, 1)(0) };
    });
  }
  const low = samples(23, 1, 75, 65);
  assert.ok(new Set(low.map(w => w.cloth)).size > 1);
  assert.ok(new Set(low.map(w => w.accessory / w.cloth)).size > 1);
  for (const strength of [38, 74, 150]) {
    const higher = samples(strength, 1, 75, 65);
    const reversed = samples(strength, -1, 75, 65);
    for (const [i, w] of higher.entries()) {
      assert.equal(w.hair, strength / 100);
      for (const channel of ['cloth', 'accessory']) {
        assert.ok(w[channel] > low[i][channel]);
        assert.equal(w[channel], -reversed[i][channel]);
      }
    }
  }
  assert.ok(samples(23, 1, 0, 65).every((w, i) => w.cloth === 0 && w.accessory === low[i].accessory));
  assert.ok(samples(23, 1, 75, 0).every((w, i) => w.accessory === 0 && w.cloth === low[i].cloth));
});

test('wind interpolates outgoing target groups and continues the interruption from its authored export time', () => {
  const { makeStage, clock, state, sampleWind, windTargetStrength } = fixture();
  const stage = makeStage();
  stage.setWind({ direction: '-1', period: .01, fade: 999999, lift: 2000, strength: 'bad', target: '  A，B  ' });
  assert.deepEqual(state().to, {
    enabled: true, strength: 38, direction: -1, gust: 40, period: .5,
    hair: 100, lift: 1000, cloth: 75, accessory: 65, flat: 22, target: 'A，B', fade: 50000,
  });
  const before = state();
  stage.setWind([]);
  assert.deepEqual(state(), before);
  stage.setWind({ strength: 80, direction: -1, target: 'A，B', fade: 0 }, false);
  clock.__exportCurrentSimulationMs = 2500;
  stage.setWind({ strength: 60, direction: 1, target: 'B,C', fade: 1000, __at: 1100 }, true);
  assert.equal(state().start, 1100);
  const quarter = sampleWind(state(), 1350);
  assert.equal(quarter.direction, -.6875);
  assert.equal(windTargetStrength(quarter, 'A'), 67.5);
  assert.equal(windTargetStrength(quarter, 'B'), 76.875);
  assert.equal(windTargetStrength(quarter, 'C'), 9.375);
  assert.equal(windTargetStrength(quarter, 'Z'), 0);

  stage.setWind({ strength: 100, target: 'D', fade: 400, __at: 1350 }, false);
  assert.equal(state().phase, quarter.phase);
  const midpoint = sampleWind(state(), 1550);
  assert.equal(windTargetStrength(midpoint, 'A'), 33.75);
  assert.equal(windTargetStrength(midpoint, 'B'), 38.4375);
  assert.equal(windTargetStrength(midpoint, 'D'), 50);
  stage.setWind({ enabled: false, target: 'Z', direction: -1, fade: 300, __at: 1550 }, false);
  assert.equal(state().to.target, 'D');
  assert.equal(state().to.direction, 1);
  assert.equal(state().to.strength, 0);
  assert.equal(stage.hasAnimation(1849), true);
  assert.equal(stage.hasAnimation(1850), false);
});

test('flat wind pivots eligible images and GIFs at their foot while a draft takes effect', () => {
  const { figureObjects, layer, makeStage, clock } = fixture();
  function figure(key, sourceType, sourceExt) {
    const texture = new PIXI.Texture(new PIXI.BaseTexture(null, { width: 200, height: 300 }));
    const sprite = new PIXI.Sprite(texture);
    sprite.pivot.set(5, 13);
    sprite.scale.set(.8, 1.2);
    sprite.skew.set(.21, -.14);
    sprite.rotation = .4;
    sprite.position.set(93, 49);
    const pixiContainer = new PIXI.Container();
    pixiContainer.addChild(sprite);
    layer.addChild(pixiContainer);
    figureObjects.push({ key, sourceType, sourceExt, pixiContainer });
    return sprite;
  }
  const image = figure('A', 'img', 'png');
  const gif = figure('B', 'gif', 'gif');
  const gltf = figure('A', 'gltf', 'json');
  const video = figure('A', 'video', 'webm');
  const spine = figure('A', 'spine', 'atlas');
  const other = figure('C', 'img', 'png');
  const sprites = [image, gif, gltf, video, spine, other];
  const foot = new PIXI.Point(0, 300);
  const old = sprites.map((sprite) => sprite.toGlobal(foot));
  const stage = makeStage();
  stage.set('dialog', { target: 'A，B', direction: -1, strength: 60, flat: 54 });
  clock.__exportCurrentSimulationMs = 345;
  stage.refresh();
  for (const [index, sprite] of sprites.entries()) {
    const point = sprite.toGlobal(foot);
    assert.ok(Math.abs(point.x - old[index].x) < 1e-10);
    assert.ok(Math.abs(point.y - old[index].y) < 1e-10);
    if (index < 2) assert.ok(sprite.skew.x < .21);
    else assert.equal(sprite.skew.x, .21);
  }
  stage.clear('unrelated');
  stage.refresh();
  assert.ok(image.skew.x < .21);
  stage.clear('dialog');
  stage.refresh();
  for (const sprite of sprites) {
    assert.ok(Math.abs(sprite.skew.x - .21) < 1e-10);
    assert.ok(Math.abs(sprite.x - 93) < 1e-10);
    assert.ok(Math.abs(sprite.y - 49) < 1e-10);
  }
});

function makeLive2D(old, render) {
  const model = new EventEmitter();
  const canvasDirection = old ? 1 : -1;
  // Physics labels identify these rig channels. Their IDs carry no type information.
  const ids = ['OpaqueFringe', 'Opaque1', 'Opaque2', 'Opaque3'];
  const geometry = [
    [0, 0, 4, 20, 10, 25],
    [-28, 0, 18, 40, -20, 80, 30, 65, 35, 120, 20, 105],
    [-25, 40, 20, 60, -30, 80, 25, 85, 35, 125, 23, 100],
    [5, 30, 15, 40, 11, 55],
  ].map((points) => points.map((value, i) => i % 2 ? value * canvasDirection : value));
  const vertices = geometry.map((points) => new Float32Array(points));
  const values = [.2, .9, .3, .4];
  const indices = (index) => index === 1 || index === 2
    ? new Uint16Array([0, 1, 2, 3, 4, 5]) : new Uint16Array([0, 1, 2]);
  function update() {
    for (const [mesh, points] of geometry.entries()) {
      for (let i = 0; i < points.length; i += 2) {
        vertices[mesh][i] = points[i] + values[mesh] * i * 2;
        vertices[mesh][i + 1] = points[i + 1] + values[mesh] * i * .25 * canvasDirection;
      }
    }
  }
  const common = { getCanvasHeight: () => 130 };
  if (old) {
    model.drawDataCount = vertices.length;
    model.coreModel = {
      ...common, getTransformedPoints: (i) => vertices[i], getIndexArray: indices,
      getParamFloat: (i) => values[i], setParamFloat: (i, value) => { values[i] = value; },
      getModelContext: () => ({
        _$C2: () => ({ _$IP: 0 }), _$F2: [{ _$p2: () => ({ id: 'arm' }) }],
        _$pb: ids, _$qo: ids.length, update, getParamMin: () => -1, getParamMax: () => 1,
        getDrawData: () => ({ getTargetBaseDataID: () => 'not-torso' }),
      }),
      draw: () => render(vertices),
    };
  } else {
    model.pixelsPerUnit = 2;
    model.coreModel = {
      ...common, getDrawableVertices: (i) => vertices[i], getDrawableVertexIndices: indices,
      update, getParameterCount: () => values.length, getDrawableCount: () => vertices.length,
      getParameterValueByIndex: (i) => values[i], setParameterValueByIndex: (i, value) => { values[i] = value; },
      getParameterDefaultValue: () => 0, getParameterMinimumValue: () => -1, getParameterMaximumValue: () => 1,
      getModel: () => ({ parameters: { ids }, drawables: { parentPartIndices: new Int16Array(4) },
        parts: { ids: ['arm', 'body'], parentIndices: [1, -1] } }),
    };
    model.renderer = { drawModel: () => render(vertices) };
  }
  model.settings = { physics: 'model.physics.json' };
  const names = ['前髪', '後髪', 'スカート', 'リボン'];
  const physics = old ? {
    physics_hair: ids.map((id, i) => ({ label: names[i], targets: [{ id }] })),
  } : {
    Meta: { PhysicsDictionary: names.map((Name, i) => ({ Id: String(i), Name })) },
    PhysicsSettings: ids.map((Id, i) => ({ Id: String(i), Output: [{ Destination: { Id } }] })),
  };
  const draw = () => old ? model.coreModel.draw() : model.renderer.drawModel();
  function sdkUpdate() {
    const saved = values.slice();
    model.emit('beforeModelUpdate');
    update();
    values.splice(0, values.length, ...saved);
  }
  return { model, physics, vertices, values, draw, sdkUpdate };
}

for (const old of [true, false]) {
  test(`Cubism ${old ? 2 : 4} applies wind after physics and restores draw-time vertices and bounds`, async () => {
    const { layer, figureObjects, makeStage, installWindPhysicsLabels, bindLive2DWind } = fixture();
    let drawn;
    let failDraw = false;
    const rig = makeLive2D(old, (vertices) => {
      drawn = vertices.map((mesh) => mesh.slice());
      if (failDraw) throw new Error('draw interrupted');
    });
    const runtime = { createPhysics: () => ({}) };
    installWindPhysicsLabels({ runtimes: [runtime] });
    rig.model.physics = runtime.createPhysics(rig.model.coreModel, rig.physics);
    bindLive2DWind(rig.model);
    const sprite = new PIXI.Container();
    const base = { x0: 1, x1: 2, y0: 3, y1: 4 };
    Object.assign(sprite, { internalModel: rig.model, overrideBounds: base });
    const container = layer.addChild(new PIXI.Container());
    container.addChild(sprite);
    figureObjects.push({ key: 'Actor', sourceType: 'live2d', sourceExt: 'json', pixiContainer: container });
    let duringDrawBounds;
    layer.render = () => {
      duringDrawBounds = sprite.overrideBounds;
      rig.draw();
    };
    const stage = makeStage();
    rig.sdkUpdate();
    const neutral = rig.vertices.map((mesh) => mesh.slice());
    const parameters = rig.values.slice();
    stage.setWind({ target: 'Actor', strength: 330, hair: 220, cloth: 125, accessory: 155, lift: 150, fade: 0 }, false);
    stage.refresh();
    rig.sdkUpdate();
    const afterUpdate = rig.vertices.map((mesh) => mesh.slice());
    assert.notDeepEqual(afterUpdate[1], neutral[1]);
    assert.deepEqual(afterUpdate[2], neutral[2]);
    assert.deepEqual(rig.values, parameters);
    layer.render();
    assert.equal(drawn[1][0], neutral[1][0]);
    assert.notDeepEqual(drawn[1], afterUpdate[1]);
    assert.notDeepEqual(drawn[2], afterUpdate[2]);
    assert.notDeepEqual(drawn[3], afterUpdate[3]);
    assert.ok(duringDrawBounds.x1 > base.x1);
    assert.ok(duringDrawBounds.y0 < base.y0);
    assert.equal(sprite.overrideBounds, base);
    assert.deepEqual(rig.vertices, afterUpdate);
    failDraw = true;
    assert.throws(() => layer.render(), /draw interrupted/);
    assert.equal(sprite.overrideBounds, base);
    assert.deepEqual(rig.vertices, afterUpdate);
  });
}

for (const old of [true, false]) test('Cubism ' + (old ? 2 : 4) + ' pose transitions and scoped part offsets', () => {
  const { makeStage, clock, bindLive2DWind, poseData } = fixture();
  makeStage();
  let rendered;
  const { model, vertices, values, sdkUpdate, draw } = makeLive2D(old, points => { rendered = points[0].slice(); });
  bindLive2DWind(model);
  const pose = poseData(model);
  assert.deepEqual(Array.from(pose.data.parts, p => p.id), old ? ['arm'] : ['arm', 'body']);
  pose.state = {
    from: { p: { OpaqueFringe: -.6 }, d: {} },
    start: 0, session: 1000,
    to: { ms: 1000, p: {}, d: { arm: [10, 5, true], body: [2, 0, false] } },
  };
  clock.__exportCurrentSimulationMs = 500;
  sdkUpdate();
  assert.equal(values[0], .2);
  const base = vertices[0].slice();
  assert.ok(Math.abs(base[2] - 3.2) < 1e-5);
  draw();
  const parentOffset = old ? 0 : 1.3;
  assert.ok(Math.abs(rendered[0] - base[0] - parentOffset) < 1e-5);
  // The pin spans every mesh of the part, including the longer third mesh.
  const u = base[5] / vertices[2][9] * 1.3;
  const weight = u * u * (3 - 2 * u);
  assert.ok(Math.abs(rendered[4] - base[4] - parentOffset - 6.5 * weight) < 1e-5);
  assert.ok(Math.abs(rendered[5] - base[5] - (old ? 3.25 : -3.25) * weight) < 1e-5);
  assert.deepEqual(vertices[0], base);
  pose.state = null;
  sdkUpdate();
  draw();
  assert.deepEqual(rendered, vertices[0]);
  assert.ok(Math.abs(rendered[2] - 4.8) < 1e-5);
});
