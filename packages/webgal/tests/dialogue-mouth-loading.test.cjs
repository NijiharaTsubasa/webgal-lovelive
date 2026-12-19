const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const ts = require('typescript');

function loadScript(filename, mocks) {
  const loaded = new Module(filename, module);
  loaded.require = name => mocks[name] ?? require(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText, filename);
  return loaded;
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
        pixiStage: { performMouthSyncAnimation() {}, setModelMouthY: (...args) => writes.push(args), resetMouthY: key => writes.push(['reset', key]) } } } },
    '@/Stage/TextBox/TextBox': { compileSentence: text => [text] },
    '@/Core/Modules/stage/stageStateManager': { stageStateManager: stage },
  };
  const filename = path.resolve(__dirname, '../src/Core/gameScripts/say.ts');
  mocks['./vocal/speakers'] = loadScript(path.resolve(__dirname, '../src/Core/gameScripts/vocal/speakers.ts'), mocks).exports;
  const loaded = loadScript(filename, mocks);
  return { say: () => loaded.exports.say({ content: 'Next dialogue', args: [] }), writes, frames,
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
    '@/Core/Modules/stage/stageStateManager': { stageStateManager: { getViewStageState: () => state, setStage() {} } },
    '@/Core/WebGAL': { WebGAL: { gameplay: { performController: { unmountPerform() {} },
      pixiStage: { resetMouthY() {}, performMouthSyncAnimation() {} } } } },
    '@/Core/gameScripts/vocal/vocalAnimation': { audioContextWrapper: {}, ensureAudioContextReady: () => ready,
      resetMaxAudioLevel() {}, performBlinkAnimation: () => calls.push('blink'), performMouthAnimation: () => calls.push('mouth') },
  };
  const filename = path.resolve(__dirname, '../src/Core/gameScripts/vocal/index.ts');
  mocks['./speakers'] = loadScript(path.resolve(__dirname, '../src/Core/gameScripts/vocal/speakers.ts'), mocks).exports;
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
  assert.deepEqual(f.writes.slice(-3), [['reset', 'a'], ['reset', 'unregistered'], ['reset', 'b']]);
});

test('a mounted literal ID containing + takes precedence over a speaker group', t => {
  const f = fixture(t, { figureId: 'a+b', position: '' });
  f.state().freeFigure = [{ key: 'a+b', name: 'pair.png' }];
  const perform = f.say();
  f.commit(); perform.startFunction(); f.frame();
  assert.equal(f.writes.at(-1)[0], 'a+b');
  perform.stopFunction();
});

test('a voice finishing after another line only releases speakers it still owns', () => {
  const writes = [];
  const blinks = [];
  const pixiStage = {
    setModelMouthY: (key, value) => writes.push([key, value]),
    resetMouthY: key => writes.push([key, null]),
    performMouthSyncAnimation() {},
    performBlinkAnimation: key => blinks.push(key),
  };
  const state = { freeFigure: [], figureAssociatedAnimation: [{ targetId: 'a' }, { targetId: 'b' }] };
  const { beginSpeech } = loadScript(path.resolve(__dirname, '../src/Core/gameScripts/vocal/speakers.ts'), {
    '@/Core/WebGAL': { WebGAL: { gameplay: { pixiStage } } },
    '@/Core/Modules/stage/stageStateManager': { stageStateManager: { getCalculationStageState: () => state } },
  }).exports;
  const voice = beginSpeech('a+b', state, 'center', true);
  voice.blink('closed');
  voice.mouth(80, 'open');
  const next = beginSpeech('b', state, 'center');
  voice.mouth(95, 'open');
  next.mouth(60, 'closed');
  voice.stop();
  next.stop();
  assert.deepEqual(writes, [['a', 50], ['b', 50], ['a', 80], ['b', 80], ['a', 95], ['b', 60], ['a', null], ['b', null]]);
  assert.deepEqual(blinks, ['a', 'b']);
});
