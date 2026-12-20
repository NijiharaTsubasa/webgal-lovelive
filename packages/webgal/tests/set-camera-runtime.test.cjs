const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const ts = require('typescript');

function fixture({ offlinePlanning = false, offlineRender = false } = {}) {
  const src = path.resolve(__dirname, '../src');
  const parserCamera = path.resolve(__dirname, '../../parser/src/camera.ts');
  const state = { bgName: 'room.png', freeFigure: [], effects: [], GameVar: {}, live2dMotion: [], PerformList: [] };
  const mounted = new Map();
  const animations = new Map();
  const previewLocks = new Set();
  const log = [];
  const stage = {
    currentApp: {}, stageWidth: 1000, stageHeight: 500,
    getStageObjByKey: (key) => mounted.get(key),
    getAllLockedObject: () => [...previewLocks, ...[...animations.values()].map(({ target }) => target)],
    hasNonCameraAnimation: (target) => [...animations].some(([key, entry]) => entry.target === target && !key.startsWith('camera:')),
    lockStageObject: (target) => previewLocks.add(target),
    unlockStageObject: (target) => previewLocks.delete(target),
    registerAnimation(animation, key, target) {
      animations.set(key, { animation, target });
      animation.setStartState();
    },
    removeAnimation(key) {
      animations.get(key)?.animation.setEndState();
      animations.delete(key);
    },
    removeAnimationWithoutSetEndState(key) { animations.delete(key); },
    requestRender() {},
    requestCameraDepthRender() {},
    get figureObjects() { return Array.from(mounted.values()).filter(({ key }) => key !== 'bg-main' && key !== 'stage-main'); },
    get backgroundObjects() { return [mounted.get('bg-main')]; },
  };
  function object(target, sourceUrl, anchor, bounds, figureIdentity) {
    const container = {
      children: [{}], x: 0, y: 0, scale: { x: 1, y: 1 }, pivot: { x: 0, y: 20 }, rotation: 0,
      getBasePosition: () => anchor,
      __cameraSlotX: { left: 100, center: 500, right: 900 },
      getLocalBounds: () => bounds,
      once() {},
      removeListener() {},
      getBounds() {
        return { ...bounds, x: anchor.x + bounds.x + this.x, y: anchor.y + bounds.y + this.y };
      },
    };
    mounted.set(target, { key: target, sourceUrl, figureIdentity, pixiContainer: container });
    return container;
  }
  const stageMain = object('stage-main', '', { x: 500, y: 250 }, { x: -500, y: -250, width: 1000, height: 500 });
  const background = object('bg-main', 'room.png', { x: 500, y: 250 }, { x: -500, y: -250, width: 1000, height: 500 });
  const stageStateManager = {
    getCalculationStageState: () => state,
    getViewStageState: () => state,
    updateEffect({ target, transform }) {
      const effect = state.effects.find((candidate) => candidate.target === target);
      if (effect) Object.assign(effect.transform, transform);
      else state.effects.push({ target, transform: { ...transform } });
    },
    setStageVar: ({ key, value }) => { state.GameVar[key] = value; },
    addPerform(perform) { state.PerformList.push(perform); },
    removePerformByName(name) { state.PerformList = state.PerformList.filter(({ id }) => id !== name); },
    removeAllPerform() { state.PerformList = []; },
    applyCommittedPixiEffects() {},
    commit(options) { if (offlineRender || offlinePlanning) log.push(options); },
  };
  const entry = { cameraEntry: [] };
  const controller = {
    performList: [],
    getPerformByName: (name) => name === 'animation-bg-main' ? entry : undefined,
    unmountPerform() {},
  };
  const animationDefinitions = [];
  const WebGAL = {
    gameplay: { pixiStage: stage, performController: controller, isFastPreview: false },
    animationManager: {
      addAnimation: (animation) => animationDefinitions.push(animation),
      getAnimations: () => animationDefinitions,
    },
  };
  const mocks = {
    '@/Core/WebGAL': { WebGAL },
    '@/Core/Modules/stage/stageStateManager': { stageStateManager },
    '@/Core/util/logger': { logger: { debug() {}, warn: (...args) => log.push(args) } },
    '@/Core/util/sceneCharacterLoading': {
      isCharacterLoadingBusy: () => false,
      prepareStageCharacters: async () => { log.push('prepare'); },
    },
    '@/Core/util/offlineExportHost': { offlineExportHost: offlinePlanning || offlineRender ? { shouldRenderGltfFrames: () => !offlinePlanning } : undefined },
    '@/Core/controller/gamePlay/nextSentence': { continueSentence: (keep = false) => log.push({ continue: keep }) },
    '@/Core/controller/gamePlay/runScript': { runScript: (sentence) => log.push(sentence) },
    '@/Core/controller/gamePlay/ordinaryCameraCut': {},
    '@/Core/controller/gamePlay/stopAllPerform': {},
    './restoreStageScene': {},
    '@/store/store': {},
    '@/store/GUIReducer': {},
    './filterSentenceArg': {},
    'pixi.js': { filters: { BlurFilter: class {
      constructor(blur) { this.blur = blur; }
      destroy() { this.destroyed = true; }
    } } },
  };
  const modules = new Map();
  function load(filename) {
    if (modules.has(filename)) return modules.get(filename).exports;
    const loaded = new Module(filename, module);
    modules.set(filename, loaded);
    loaded.require = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === 'webgal-parser/src/camera') return load(parserCamera);
      if (name === '@/Core/controller/stage/pixi/PixiController') {
        const { assignPixiTransform } = load(path.join(src, 'Core/controller/stage/pixi/stageEffectTransform.ts'));
        return { __esModule: true, default: { assignTransform: assignPixiTransform } };
      }
      if (name.startsWith('@/')) return load(path.join(src, name.slice(2) + '.ts'));
      if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name + '.ts'));
      return require(name);
    };
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    });
    loaded._compile(compiled.outputText, filename);
    return loaded.exports;
  }
  const engine = (file) => load(path.join(src, file));
  const camera = engine('Core/gameScripts/setCamera.ts');
  const cameraStage = engine('Core/controller/stage/pixi/cameraStage.ts');
  const { cameraPreview } = engine('Core/util/syncWithEditor/runtime/cameraPreview.ts');
  const { commandType } = engine('Core/controller/scene/sceneInterface.ts');
  const sentence = (config, keys = []) => ({
    command: commandType.setCamera, content: JSON.stringify(config), args: keys.map((key) => ({ key, value: true })),
  });
  return { state, WebGAL, camera, cameraStage, cameraPreview, sentence, commandType, stage,
    stageMain, background, object, animations, animationDefinitions, entry, log, engine };
}

const point = (value = {}) => ({ x: 0.5, y: 0.5, zoom: 2, duration: 1000, focus: 'point', target: '', height: 0.3, ...value });
const config = (value = {}) => ({ version: 1, scope: 'stage', action: 'move', ease: 'linear', points: [point()], ...value });
const actor = { key: 'actor', name: 'game/figure/singer/body.json', basePosition: 'left14' };
const actorBounds = { x: -50, y: 10, width: 100, height: 200 };
const actorFocus = point({ focus: 'figure', target: 'actor', height: 0.25 });

function mountActor(fixture, anchor = { x: 225, y: 250 }) {
  const identity = JSON.stringify([actor.name, actor.basePosition, [0, 0, 0, 0]]);
  const container = fixture.object('actor', 'http://localhost/shared/singer/body.json', anchor, actorBounds, identity);
  fixture.cameraStage.reconcileCameraAnchor(fixture.stage, container);
  return container;
}

test('actual free glTF bounds drive stage focus and selected background retains entrance appearance', (t) => {
  const f = fixture();
  f.state.freeFigure = [actor];
  mountActor(f);
  f.state.effects.push({ target: 'bg-main', transform: { alpha: 0.42, rotation: 0.2 } });
  const previousPerformance = global.performance;
  let now = 1000;
  global.performance = { now: () => now };
  t.after(() => { global.performance = previousPerformance; });
  const move = f.camera.setCamera(f.sentence(config({
    ease: 'easeIn',
    points: [{ ...actorFocus, objects: { 'bg-main': { offsetX: 37, scaleX: 1.5 } } }],
  })));
  assert.equal(move.duration, 1000);
  assert.equal(move.blockingNext(), false);
  assert.equal(move.blockingAuto(), true);
  assert.equal(f.entry.cameraEntry.cameraGeometry, true);
  const pack = JSON.parse(f.state.GameVar.__WEBGAL_CAMERA);
  assert.deepEqual(pack.entries.find(({ target }) => target === 'stage-main').last.position, { x: 550, y: -80 });
  assert.deepEqual(f.state.effects.find(({ target }) => target === 'bg-main').transform,
    { alpha: 0.42, rotation: 0.2, position: { x: 37, y: 0 }, scale: { x: 1.5, y: 1 } });
  move.startFunction();
  const token = f.cameraPreview.activeToken;
  assert.equal(typeof token, 'string');
  now += 500;
  f.animations.get(`camera:${token}:stage-main`).animation.tickerFunc();
  assert.deepEqual({ x: f.stageMain.x, y: f.stageMain.y, scale: f.stageMain.scale.x }, { x: 137.5, y: -20, scale: 1.25 });
  move.stopFunction();
  assert.deepEqual({ x: f.stageMain.x, y: f.stageMain.y }, { x: 550, y: -80 });
  assert.equal(f.animations.size, 0);
  assert.equal(f.cameraPreview.activeToken, null);
});

test('late assets reconcile their own saved composition and preserve a later manual transform', () => {
  for (const manual of [false, true]) {
    const f = fixture();
    f.state.freeFigure = [actor];
    const move = f.camera.setCamera(f.sentence(config({
      scope: 'objects', targets: { background: false, figures: [actor.key] }, points: [point({ duration: 0, x: 0.3 })],
    })));
    move.startFunction();
    assert.equal(f.state.effects[0].transform.position.x, 150);
    if (manual) {
      f.state.effects[0].transform.position.x = 999;
    }
    const container = mountActor(f);
    assert.equal(container.x, manual ? 0 : 125);
    assert.equal(f.state.effects[0].transform.position.x, manual ? 999 : 125);
    move.stopFunction();
  }
});

test('original editor preview calls move the selected object and restore the saved stage', () => {
  const f = fixture();
  const before = structuredClone(f.state);
  const shot = config({ scope: 'objects', targets: { background: true, figures: [] }, ease: 'easeIn', points: [point({ x: 0.25 })] });
  const { cameraPreview } = f;
  assert.equal(cameraPreview.version, '1.2.1');
  assert.equal(cameraPreview.status().ready, true);
  const baseline = cameraPreview.objects();
  assert.equal(baseline.objects.length, 1);
  assert.equal(baseline.objects[0].id, 'bg-main');
  assert.equal(cameraPreview.plan(shot).tracks[0].last.position.x, 500);
  assert.deepEqual(cameraPreview.preview(shot, 500).targets, ['bg-main']);
  assert.equal(f.background.x, 125);
  assert.deepEqual(f.stage.getAllLockedObject(), ['bg-main']);
  assert.equal(cameraPreview.objects().objects[0].bounds.x, 125);
  assert.deepEqual(f.state, before);
  cameraPreview.clearPreview();
  assert.equal(f.background.x, 0);
  assert.deepEqual(cameraPreview.objects(), baseline);
  assert.deepEqual(f.stage.getAllLockedObject(), []);
});

test('historical replay settles without timers and save restoration replays the saved command', () => {
  const f = fixture();
  f.WebGAL.gameplay.isFastPreview = true;
  const script = f.sentence(config({ points: [point({ y: 0.2 })] }), ['keep', 'continue']);
  const replay = f.camera.setCamera(script);
  assert.equal(replay.performName, 'none');
  assert.equal(f.state.effects[0].transform.position.y, 300);
  assert.equal(f.animations.size, 0);
  const pack = f.state.GameVar.__WEBGAL_CAMERA;
  f.state.PerformList = [{ script }];
  Object.assign(f.WebGAL.gameplay.performController, {
    beginCollectingPerforms() {}, endCollectingPerforms() {}, commitPendingPerforms() {},
  });
  f.engine('Core/controller/storage/jumpFromBacklog.ts').restorePerform(true);
  assert.deepEqual(f.log, [script]);
  assert.equal(f.state.GameVar.__WEBGAL_CAMERA, pack);
  assert.equal(f.state.effects[0].transform.position.y, 300);
});

test('capture and restore keep a selected 2D portrait’s baseline and all appearance channels', () => {
  const f = fixture();
  const source = 'game/figure/portrait.png';
  f.state.figNameLeft = source;
  const portrait = f.object('fig-left', source, { x: 140, y: 300 }, { x: -80, y: 0, width: 160, height: 350 });
  const original = { position: { x: 12, y: -15 }, scale: { x: 0.75, y: 0.9 }, rotation: 0.1, alpha: 0.65 };
  f.state.effects.push({ target: 'fig-left', transform: structuredClone(original) });
  const targets = { background: false, figures: ['fig-left'] };
  const capture = f.camera.setCamera(f.sentence(config({ scope: 'objects', targets, action: 'capture' })));
  assert.equal(capture.duration, 0);
  assert.deepEqual(JSON.parse(f.state.GameVar.__WEBGAL_CAMERA).entries[0].pose, { zoom: 1, x: 0.5, y: 0.5 });
  const move = f.camera.setCamera(f.sentence(config({ scope: 'objects', targets, points: [point({ duration: 0, x: 0.25 })] })));
  move.startFunction();
  assert.notEqual(portrait.x, original.position.x);
  move.stopFunction();
  const restore = f.camera.setCamera(f.sentence(config({
    action: 'restore', restoreAll: true, points: [point({ duration: 375 })],
  })));
  assert.equal(restore.duration, 375);
  restore.startFunction();
  restore.stopFunction();
  assert.deepEqual(f.state.effects[0].transform, original);
  assert.deepEqual({ x: portrait.x, y: portrait.y, scale: portrait.scale }, { ...original.position, scale: original.scale });
  assert.deepEqual(JSON.parse(f.state.GameVar.__WEBGAL_CAMERA).entries, []);
  assert.equal(f.background.x, 0);
});

test('offline prefix commits stage-only shots and measures figure shots without preparing actors', async () => {
  const f = fixture({ offlineRender: true });
  f.state.freeFigure = [actor];
  f.object(actor.key, actor.name, { x: 250, y: 250 }, actorBounds);
  const prepare = options => f.cameraStage.prepareCameraStageForPreview(() => true, f.sentence(config(options)).content);
  await prepare({});
  await prepare({ action: 'restore' });
  assert.deepEqual(f.log, Array(2).fill({ skipAnimation: true, gltfLayoutOnly: true }));
  await prepare({ points: [actorFocus] });
  await prepare({ scope: 'objects', targets: { background: false, figures: [actor.key] } });
  assert.deepEqual(f.log, Array(4).fill({ skipAnimation: true, gltfLayoutOnly: true }));
});

test('editor camera geometry waits for the focused actor while final stage preparation stays separate', async () => {
  const f = fixture();
  f.state.freeFigure = [actor, { key: 'unloaded', name: 'game/figure/other.json', basePosition: 'center' }];
  mountActor(f);
  await f.cameraStage.prepareCameraStageForPreview(() => true,
    f.sentence(config({ points: [actorFocus] })).content, true);
  assert.deepEqual(f.log, []);
});

test('offline planning publishes the stage and measures camera geometry without rendering glTF pixels', async () => {
  const f = fixture({ offlinePlanning: true });
  f.state.freeFigure = [actor];
  mountActor(f);
  await f.cameraStage.prepareCameraStageForPreview(() => true);
  const perform = f.camera.setCamera(f.sentence(config({ points: [actorFocus, point({ duration: 450 })] })));
  assert.equal(perform.duration, 1450);
  assert.deepEqual(f.log, [{ skipAnimation: true, gltfLayoutOnly: true }]);
});

test('keep permits dialogue overlap and continue advances once at timed completion', (t) => {
  const f = fixture();
  const timer = [];
  const { PerformController } = f.engine('Core/Modules/perform/performController.ts');
  const controller = new PerformController();
  f.WebGAL.gameplay.performController = controller;
  const original = global.setTimeout;
  const originalClear = global.clearTimeout;
  global.setTimeout = (callback, duration) => { timer.push({ callback, duration }); return timer.length; };
  global.clearTimeout = () => {};
  t.after(() => { global.setTimeout = original; global.clearTimeout = originalClear; });
  const script = f.sentence(config(), ['keep', 'continue']);
  const perform = f.camera.setCamera(script);
  controller.arrangeNewPerform(perform, script);
  assert.equal(perform.blockingAuto(), false);
  assert.equal(controller.hasUnsettledNonHoldPerform(), false);
  assert.equal(timer[0].duration, 1000);
  timer[0].callback();
  assert.deepEqual(f.log, [{ continue: false }]);
  assert.equal(controller.performList.length, 0);
  assert.equal(f.animations.size, 0);
});

test('zero-duration moves retain pause-clock animation registration and offline restores apply synchronously', (t) => {
  const oldClock = global.__pwClock;
  t.after(() => { global.__pwClock = oldClock; });
  global.__pwClock = {};
  const f = fixture({ offlinePlanning: true });
  const cut = f.camera.setCamera(f.sentence(config({ points: [point({ duration: 0, x: 0.25 })] })));
  cut.startFunction();
  assert.equal(f.stageMain.x, 500);
  assert.equal(f.animations.size, 1);
  cut.stopFunction();
  const restore = f.camera.setCamera(f.sentence(config({ action: 'restore', points: [point({ duration: 0 })] })));
  restore.startFunction();
  assert.equal(f.stageMain.x, 0);
  assert.equal(f.animations.size, 0);
  restore.stopFunction();
});

test('figureParameters returns each live slot offset while preview readiness is scoped to selected objects', () => {
  const f = fixture();
  f.state.freeFigure = [actor, { key: 'unloaded', name: 'game/figure/not-loaded.png', basePosition: 'right' }];
  mountActor(f);
  const shot = config({ scope: 'objects', targets: { background: false, figures: [actor.key] }, points: [point({ x: 0.3 })] });
  const { cameraPreview: api } = f;
  assert.deepEqual(api.status().actors, [
    { id: actor.key, name: 'singer', ready: true }, { id: 'unloaded', name: 'not-loaded.png', ready: false },
  ]);
  assert.deepEqual(api.figureParameters(shot, 0, actor.key), {
    id: actor.key, position: 'left14', x: { left: 250, center: -150, right: -550 },
    transform: { position: { x: 125, y: 0 }, scale: { x: 2, y: 2 } },
  });
  assert.deepEqual(api.preview(shot, 100).targets, [actor.key]);
  api.clearPreview();
  const unavailable = { ...shot, targets: { background: false, figures: [actor.key, 'unloaded'] } };
  assert.deepEqual(api.preview(unavailable, 100).targets, [actor.key]);
  api.clearPreview();
  assert.throws(() => api.preview({ ...shot, targets: { background: false, figures: ['unloaded'] } }, 100), /所选背景或立绘尚未就绪/);
  assert.throws(() => api.preview({ ...shot, points: [point({ focus: 'figure', target: 'unloaded' })] }, 100), /取景立绘尚未就绪：unloaded/);
  assert.deepEqual(f.stage.getAllLockedObject(), []);
});

test('camera preview interpolates multi-turn rotation and depth and releases only its own filter', () => {
  const f = fixture();
  f.state.freeFigure = [actor, { key: 'other', name: 'other.png', basePosition: 'center' }];
  const portrait = mountActor(f);
  const other = f.object('other', 'other.png', { x: 500, y: 250 }, actorBounds);
  const existingFilter = {};
  other.filters = [existingFilter];
  const shot = config({ points: [
    point({ rotation: 540, depth: { id: 'actor', bg: 16, others: 8 } }),
    point({ rotation: 180, depth: { id: 'actor', bg: 24, others: 14, blurIds: ['actor'] } }),
  ] });
  f.cameraPreview.preview(shot, 250);
  f.cameraPreview.drawDepth(f.stage);
  assert.ok(Math.abs(f.stageMain.rotation - 3 * Math.PI / 4) < 1e-12);
  assert.equal(f.background.filters[0].blur, 4);
  assert.equal(portrait.filters, undefined);
  assert.equal(other.filters[1].blur, 2);
  f.cameraPreview.preview(shot, 1500);
  f.cameraPreview.drawDepth(f.stage);
  assert.ok(Math.abs(f.stageMain.rotation - 2 * Math.PI) < 1e-12);
  assert.equal(f.background.filters[0].blur, 20);
  assert.equal(other.filters[1].blur, 11);
  f.cameraPreview.clearPreview();
  f.cameraPreview.drawDepth(f.stage);
  assert.equal(f.stageMain.rotation, 0);
  assert.deepEqual(other.filters, [existingFilter]);
});

test('a cleared camera target drops its in-flight track without settling the outgoing sprite', () => {
  const f = fixture();
  const move = f.camera.setCamera(f.sentence(config({
    scope: 'objects', targets: { background: true, figures: [] }, points: [point({ x: 0.25 })],
  })));
  f.WebGAL.gameplay.performController.performList.push(move);
  move.startFunction();
  f.cameraStage.updateCameraTarget('bg-main');
  assert.equal(f.animations.size, 0);
  assert.equal(f.background.x, 0);
  assert.deepEqual(JSON.parse(f.state.GameVar.__WEBGAL_CAMERA).entries, []);
  move.stopFunction();
});

test('setTransform starts a written axis at its live value and leaves an unwritten camera axis running', (t) => {
  const f = fixture();
  const previousPerformance = global.performance;
  let now = 0;
  global.performance = { now: () => now };
  t.after(() => { global.performance = previousPerformance; });
  const move = f.camera.setCamera(f.sentence(config({
    scope: 'objects', targets: { background: true, figures: [] }, points: [point({ x: 0.25, y: 0.1 })],
  })));
  f.WebGAL.gameplay.performController.performList.push(move);
  move.startFunction();
  const track = Array.from(f.animations.values())[0].animation;
  now = 250;
  track.tickerFunc();
  assert.equal(f.background.x, 125);
  assert.equal(f.background.y, 100);
  const { setTransform } = f.engine('Core/gameScripts/setTransform.ts');
  setTransform({
    command: f.commandType.setTransform, content: '{"position":{"x":300}}',
    args: [{ key: 'target', value: 'bg-main' }],
  });
  assert.deepEqual(f.animationDefinitions[0].effects[0].position, { x: 125 });
  now = 500;
  track.tickerFunc();
  assert.equal(f.background.x, 125);
  assert.equal(f.background.y, 200);
  const entry = JSON.parse(f.state.GameVar.__WEBGAL_CAMERA).entries[0];
  assert.equal(entry.last.position.x, 300);
  assert.equal(entry.last.position.y, 400);
  move.stopFunction();
});

test('natural camera continue preserves entry performances while forced replacement consumes continue normally', (t) => {
  const f = fixture();
  const { PerformController } = f.engine('Core/Modules/perform/performController.ts');
  const controller = new PerformController();
  f.WebGAL.gameplay.performController = controller;
  const timers = [];
  const original = global.setTimeout;
  const originalClear = global.clearTimeout;
  global.setTimeout = (fn) => { timers.push(fn); return timers.length; };
  global.clearTimeout = () => {};
  t.after(() => { global.setTimeout = original; global.clearTimeout = originalClear; });
  const script = f.sentence(config(), ['continue']);
  controller.arrangeNewPerform(f.camera.setCamera(script), script);
  timers[0]();
  assert.deepEqual(f.log, [{ continue: true }]);
  const entryPerform = {
    performName: 'animation-bg-main', duration: 1500, isHoldOn: false, cameraEntry: [],
    blockingNext: () => false, blockingAuto: () => true, stopFunction: () => f.log.push('entry ended'),
  };
  controller.arrangeNewPerform(entryPerform, f.sentence(config()));
  controller.settleNonHoldPerforms(false, true);
  assert.ok(controller.performList.includes(entryPerform));
  controller.settleNonHoldPerforms(false);
  assert.deepEqual(f.log.pop(), 'entry ended');
  controller.arrangeNewPerform(f.camera.setCamera(script), script);
  const replacement = f.camera.setCamera(f.sentence(config()));
  assert.deepEqual(f.log, [{ continue: true }, { continue: false }]);
  assert.equal(replacement.performName, 'webgal-camera');
});

