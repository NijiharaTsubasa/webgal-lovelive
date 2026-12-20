const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const ts = require('typescript');

function loadScript(filename, mocks, source = fs.readFileSync(filename, 'utf8')) {
  const loaded = new Module(filename, module);
  loaded.require = name => mocks[name] ?? require(name);
  loaded._compile(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText, filename);
  return loaded;
}

function speechStage(stageStateManager, exportState) {
  const filename = path.resolve(__dirname, '../src/Core/controller/stage/pixi/PixiController.ts');
  const source = fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
  const methods = source.slice(source.indexOf('  private splitSpeechTarget('), source.indexOf('  /**\n   * 根据 key 获取舞台上的对象', source.indexOf('  private splitSpeechTarget(')));
  const textures = source.slice(source.indexOf('  public performMouthSyncAnimation('), source.indexOf('  public performBlinkAnimation('));
  const code = `const { stageStateManager, offlineExportHost, globalThis } = require('stageState');
    export class SpeechStage {
      currentMouthValues = new Map();
      boundMouthModels = new WeakSet();
      exportSpeechTargets = new Map();
      figureObjects = [];
      getStageObjByKey(key) { return this.figureObjects.find(figure => figure.key === key); }
      requestRender() {}
      ${methods}
      ${textures}
    }`;
  const { SpeechStage } = loadScript(filename, { stageState: {
    stageStateManager, offlineExportHost: !!exportState, globalThis: exportState ?? {},
  } }, code).exports;
  return new SpeechStage();
}

function fixture(t, association = { figureId: 'actor', position: 'center' }) {
  let calculation = { showName: '', freeFigure: [], figureAssociatedAnimation: [] };
  let view = { ...calculation, currentDialogKey: 'old' };
  const writes = [], frames = new Map();
  let sequence = 0;
  let now = 1000;
  const oldNow = Date.now;
  Date.now = () => now;
  const oldRAF = global.requestAnimationFrame, oldCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; };
  global.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => { global.requestAnimationFrame = oldRAF; global.cancelAnimationFrame = oldCancel; Date.now = oldNow; });
  const stage = { getCalculationStageState: () => calculation, getViewStageState: () => view,
    setStage: (key, value) => { calculation[key] = value; } };
  const pixiStage = speechStage(stage);
  const write = pixiStage.setFigureMouthY.bind(pixiStage), reset = pixiStage.resetFigureMouthY.bind(pixiStage);
  pixiStage.setFigureMouthY = (...args) => { writes.push(args); write(...args); };
  pixiStage.resetFigureMouthY = key => { writes.push(['reset', key]); reset(key); };
  const mocks = {
    './vocal': { playVocal() { throw Error('unexpected vocal'); } },
    '@/store/store': { webgalStore: { getState: () => ({ userData: { optionData: { voiceInterruption: 0, textSpeed: 1 } } }) } },
    '@/hooks/useTextOptions': { useTextAnimationDuration: () => 0, useTextDelay: () => 10 },
    '@/Core/Modules/perform/performController': { getRandomPerformName: () => 'say-test' },
    '@/Core/util/getSentenceArg': { getBooleanArgByKey: () => false, getFigurePositionFromArgs: () => association.position,
      getStringArgByKey: (_, key) => key === 'figureId' ? association.figureId : null },
    '@/store/userDataInterface': { voiceOption: { no: 0 }, textSize: {} },
    '@/Core/WebGAL': { WebGAL: { flowchartManager: { requestUnlockCurrentScene() {} },
      events: { textSettle: { emit() {} } }, gameplay: { performController: { unmountPerform() {} },
        pixiStage } } },
    '@/Stage/TextBox/TextBox': { compileSentence: text => [text] },
    '@/Core/Modules/stage/stageStateManager': { stageStateManager: stage },
  };
  const filename = path.resolve(__dirname, '../src/Core/gameScripts/say.ts');
  const loaded = loadScript(filename, mocks);
  return { say: () => loaded.exports.say({ content: 'Next dialogue', args: [] }), writes, frames, pixiStage,
    state: () => calculation,
    frame: () => { now += 100; const [id, callback] = [...frames.entries()][0]; frames.delete(id); callback(); },
    commit: () => { view = structuredClone(calculation); }, changeDialog: () => { view.currentDialogKey = 'newer'; } };
}

test('unspecified dialogue figure clears the previous association; explicit positions and IDs are preserved', t => {
  const association = { figureId: '', position: 'center' };
  const f = fixture(t, association);
  f.say(); assert.equal(f.state().dialogueFigure, 'fig-center');
  association.position = '';
  f.say(); assert.equal(f.state().dialogueFigure, '');
  association.position = 'left';
  f.say(); assert.equal(f.state().dialogueFigure, 'fig-left');
  association.figureId = 'actor';
  f.say(); assert.equal(f.state().dialogueFigure, 'actor');
  association.figureId = ''; association.position = '';
  f.say(); assert.equal(f.state().dialogueFigure, '');
});

test('pending dialogue cannot animate the visible old actor; mouth starts only after commit', t => {
  const f = fixture(t), perform = f.say();
  assert.deepEqual(f.writes, []);
  assert.equal(f.frames.size, 0);
  f.commit(); perform.startFunction();
  f.frame();
  assert.ok(f.writes.length > 0);
  assert.equal(f.frames.size, 1);
  perform.stopFunction();
  assert.equal(f.frames.size, 0, 'stopped dialogue cannot keep applying mouth frames to a replacement');
  assert.deepEqual(f.writes.at(-1), ['reset', 'actor']);
});

test('a stale mouth frame cannot write after another dialogue takes over', t => {
  const f = fixture(t), perform = f.say();
  f.commit(); perform.startFunction();
  const callback = [...f.frames.values()][0], count = f.writes.length;
  f.changeDialog(); callback();
  assert.equal(f.writes.length, count);
  perform.stopFunction();
  assert.equal(f.writes.length, count, 'stale cleanup cannot reset the newer dialogue mouth');
});

test('cancelled audio initialization cannot later start voice, mouth or blink callbacks', async t => {
  const calls = [], timers = new Map();
  let sequence = 0, resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const original = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, document: global.document };
  global.setTimeout = callback => { timers.set(++sequence, callback); return sequence; };
  global.clearTimeout = id => timers.delete(id);
  global.document = { getElementById: () => ({ play: () => { calls.push('play'); return Promise.resolve(); }, pause() {} }) };
  t.after(() => Object.assign(global, original));
  const state = { freeFigure: [], figureAssociatedAnimation: [{ targetId: 'actor' }] };
  const mocks = {
    '@/Core/util/logger': { logger: { debug() {}, warn() {} } },
    '@/Core/util/getSentenceArg': { getFigurePositionFromArgs: () => 'center', getNumberArgByKey: () => null,
      getStringArgByKey: (_, key) => key === 'figureId' ? 'actor' : 'voice.ogg' },
    '@/Core/Modules/stage/stageStateManager': { stageStateManager: { getViewStageState: () => state, getCalculationStageState: () => state, setStage() {} } },
    '@/Core/WebGAL': { WebGAL: { gameplay: { performController: { unmountPerform() {} },
      pixiStage: speechStage({ getViewStageState: () => state, getCalculationStageState: () => state }) } } },
    '@/Core/gameScripts/vocal/vocalAnimation': { audioContextWrapper: {}, ensureAudioContextReady: () => ready,
      resetMaxAudioLevel() {}, performBlinkAnimation: () => calls.push('blink'), performMouthAnimation: () => calls.push('mouth') },
  };
  const filename = path.resolve(__dirname, '../src/Core/gameScripts/vocal/index.ts');
  const loaded = loadScript(filename, mocks);
  const perform = loaded.exports.playVocal({ args: [] });
  assert.equal(timers.size, 0, 'voice preparation must not schedule playback before commit');
  perform.startFunction();
  const pending = [...timers.values()][0]();
  perform.stopFunction();
  resolveReady(false); await pending;
  assert.deepEqual(calls, []);
  assert.equal(timers.size, 0);
});

test('group speech drives each ID, including a model with no recorded texture animation', t => {
  const f = fixture(t, { figureId: 'a+unregistered+b', position: '' });
  f.state().figureAssociatedAnimation = [{ targetId: 'a' }, { targetId: 'b' }];
  const perform = f.say();
  f.commit(); perform.startFunction(); f.frame();
  assert.deepEqual(f.writes.slice(-3).map(([id]) => id), ['a', 'unregistered', 'b']);
  assert.equal(f.writes.at(-1)[1], f.writes.at(-2)[1]);
  perform.stopFunction();
  assert.deepEqual(f.writes.slice(-3), [['a', 50], ['unregistered', 50], ['b', 50]]);
});

test('group dispatch keeps repeated IDs and writes the existing glTF mouth for each member', t => {
  const f = fixture(t, { figureId: 'a+a+b', position: '' });
  f.state().freeFigure = [{ key: 'a+a+b', name: 'pair.png' }];
  const mouth = [];
  f.pixiStage.figureObjects = [{ key: 'a', sourceType: 'gltf', gltfRuntime: { setMouth: value => mouth.push(value) } }];
  const perform = f.say();
  f.commit(); perform.startFunction(); f.frame();
  assert.deepEqual(f.writes.slice(-3).map(([id]) => id), ['a', 'a', 'b']);
  assert.equal(mouth.length, 2);
  assert.ok(mouth[0] > 0);
  perform.stopFunction();
  assert.equal(mouth.at(-1), 0);
  f.pixiStage.releaseSpeechFigure('a');
  assert.equal(mouth.at(-1), null);
});

test('an older export envelope retains its released members across later dialogue and closes the remaining target', () => {
  const state = { figureAssociatedAnimation: [] };
  const stage = speechStage({ getViewStageState: () => state, getCalculationStageState: () => state }, { __exportControlledSpeech: true });
  stage.setDialogueSpeechTarget('a+b');
  stage.setModelMouthY('a+b', 80);
  stage.releaseSpeechFigure('a');
  stage.setDialogueSpeechTarget('c').start();
  stage.setModelMouthY('a+b', 85);
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), 85);
  stage.resetMouthY('a+b');
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), 50);
  stage.setDialogueSpeechTarget('a+b');
  stage.setModelMouthY('a+b', 90);
  assert.equal(stage.getCurrentMouthValue('a'), 90);
});

test('prefix release and overlapping simulated dialogue both act on an envelope before its next sample', () => {
  const state = { figureAssociatedAnimation: [] };
  const exportState = { __exportPrefixRestore: true };
  const stage = speechStage({ getViewStageState: () => state, getCalculationStageState: () => state }, exportState);
  const prefix = stage.setDialogueSpeechTarget('a+b');
  prefix.start();
  stage.releaseSpeechFigure('a');
  prefix.stop();
  stage.setDialogueSpeechTarget('c').start();
  stage.takeSimulatedSpeechMouth('c');
  exportState.__exportPrefixRestore = false;
  stage.setModelMouthY('a+b', 77.5);
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), 77.5);

  stage.setDialogueSpeechTarget('b').start();
  stage.takeSimulatedSpeechMouth('b');
  stage.setModelMouthY('b', 55);
  stage.setModelMouthY('a+b', 90);
  stage.resetMouthY('a+b');
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), 55);
});

test('planning and ordinary simulated groups leave no retained export targets', () => {
  const state = { figureAssociatedAnimation: [] };
  const exportState = {};
  const stage = speechStage({ getViewStageState: () => state, getCalculationStageState: () => state }, exportState);
  for (let i = 0; i < 32; i++) {
    const key = `actor-${i}+partner-${i}`;
    const speech = stage.setDialogueSpeechTarget(key);
    speech.start();
    stage.takeSimulatedSpeechMouth(key);
    stage.setModelMouthY(key, 90);
    speech.stop();
  }
  assert.equal(stage.exportSpeechTargets.size, 0);
});

test('an actual unvoiced takeover also preempts an older same-target envelope before its first sample', () => {
  const state = { figureAssociatedAnimation: [] };
  const exportState = { __exportControlledSpeech: true };
  const stage = speechStage({ getViewStageState: () => state, getCalculationStageState: () => state }, exportState);
  stage.setDialogueSpeechTarget('a+b');
  exportState.__exportControlledSpeech = false;
  stage.setDialogueSpeechTarget('a+b').start();
  stage.takeSimulatedSpeechMouth('a+b');
  stage.setModelMouthY('a+b', 55);
  stage.resetMouthY('a+b'); // The exporter closes the departing simulated group.
  stage.setDialogueSpeechTarget('c').start();
  stage.takeSimulatedSpeechMouth('c');
  stage.setModelMouthY('a+b', 90);
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), null);
  stage.resetMouthY('a+b');
  assert.equal(stage.exportSpeechTargets.size, 0);
});

test('each child in a composite Live2D figure reapplies the grouped mouth after motion', () => {
  const stage = speechStage({ getCalculationStageState: () => ({ figureAssociatedAnimation: [] }) });
  const callbacks = [], levels = [0, 0];
  const children = levels.map((_, index) => ({ internalModel: {
    on: (_event, fn) => callbacks.push(fn),
    coreModel: { setParamFloat: (_name, amount) => { levels[index] = amount; } },
  } }));
  stage.figureObjects = [{ key: 'a', sourceType: 'live2d', pixiContainer: { children } }];
  for (const child of children) stage.bindLive2dMouth(child.internalModel, 'a');
  stage.bindLive2dMouth(children[0].internalModel, 'a');
  assert.equal(callbacks.length, 2);
  stage.setModelMouthY('a+b', 86);
  assert.deepEqual(levels, [.72, .72]);
  levels.fill(0);
  for (const callback of callbacks) callback();
  assert.deepEqual(levels, [.72, .72]);
});

test('a grouped Live2D lead uses the author’s distinct normal and silent release coefficients', () => {
  const levels = [];
  const pixiStage = {
    setModelMouthY: (_key, level) => levels.push(level),
    performMouthSyncAnimation() {},
  };
  const filename = path.resolve(__dirname, '../src/Core/gameScripts/vocal/vocalAnimation.ts');
  const voice = loadScript(filename, { '@/Core/WebGAL': { WebGAL: { gameplay: { pixiStage } } } }).exports;
  for (const [live2dLead, expected] of [[true, [77.5, 73.9, 52.39, 50.239]], [false, [77.5, 75.25, 67.675, 62.3725]]]) {
    voice.resetMaxAudioLevel(); voice.audioContextWrapper.maxAudioLevel = 100;
    for (const level of [100, 40, 0, 0]) voice.performMouthAnimation('a+b', level, { targetId: 'b' }, 'center', live2dLead);
    assert.deepEqual(levels.splice(0).map(level => Number(level.toFixed(4))), expected);
  }
});

test('retiring one group member and starting overlapping simulated speech invalidate the correct voice', () => {
  const state = { freeFigure: [], figureAssociatedAnimation: [{ targetId: 'a' }, { targetId: 'b' }] };
  const stage = speechStage({ getViewStageState: () => state, getCalculationStageState: () => state });
  stage.setDialogueSpeechTarget('a+b').start();
  const voice = stage.beginVocalSpeech('a+b');
  stage.setModelMouthY('a+b', 80);
  stage.releaseSpeechFigure('a');
  stage.setModelMouthY('a+b', 85);
  assert.equal(stage.getCurrentMouthValue('a'), null);
  assert.equal(stage.getCurrentMouthValue('b'), 85);
  assert.equal(voice.isCurrent(), true);
  stage.setDialogueSpeechTarget('b').start();
  stage.takeSimulatedSpeechMouth('b');
  assert.equal(voice.isCurrent(), false);
  assert.equal(stage.getCurrentMouthValue('b'), 50);
  stage.setModelMouthY('b', 60);
  voice.stop();
  assert.equal(stage.getCurrentMouthValue('b'), 60);
});
