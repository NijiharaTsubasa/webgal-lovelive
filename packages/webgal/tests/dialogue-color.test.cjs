const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { css } = require('@emotion/css');

test('script dialogue colors survive rich text and concat boundaries', (t) => {
  if (typeof navigator === 'undefined') {
    global.navigator = { userAgent: '' };
    t.after(() => { delete global.navigator; });
  }
  const src = path.join(__dirname, '../src');
  const parserSrc = path.join(__dirname, '../../parser/src');
  const stage = { showText: '', showName: '', figureAssociatedAnimation: [], textboxOpacity: 100, miniAvatar: '' };
  const userData = { globalGameVar: { Max_line: 3 }, optionData: { textSpeed: 1, textSize: 0 } };
  const state = { userData, GUI: {} };
  const controller = {
    unmountPerform() {},
    beginCollectingPerforms() {},
    endCollectingPerforms() {},
    commitPendingPerforms() {},
  };
  const mocks = {
    './vocal': { playVocal: () => assert.fail('unexpected voice command') },
    'react-redux': { useSelector: (selector) => selector(state) },
    '@/store/store': { webgalStore: { getState: () => state } },
    '@/store/userDataInterface': { textSize: { small: 0, medium: 1, large: 2 }, voiceOption: { no: 0 } },
    '@/store/GUIReducer': {},
    '@/hooks/useFontFamily': { useFontFamily: () => 'sans-serif' },
    '@/hooks/useTextOptions': { useTextAnimationDuration: () => 100, useTextDelay: () => 10 },
    '@/hooks/useStageState': { useStageState: () => stage },
    '@/hooks/useApplyStyle': { __esModule: true, default: () => (key) => key },
    '../../util/logger': {},
    '@/Core/util/logger': {},
    '@/Core/Modules/perform/performController': { getRandomPerformName: () => 'say-color-test' },
    '@/Core/Modules/stage/stageStateManager': {
      stageStateManager: {
        getCalculationStageState: () => stage,
        setStage: (key, value) => { stage[key] = value; },
        removeAllPerform() {},
        commit() {},
        applyCommittedPixiEffects() {},
      },
    },
    '@/Core/WebGAL': {
      WebGAL: {
        flowchartManager: { requestUnlockCurrentScene() {} },
        gameplay: { performController: controller },
      },
    },
    '@/Core/controller/gamePlay/runScript': { runScript: (sentence) => say(sentence) },
    '@/Core/controller/gamePlay/stopAllPerform': {},
    './restoreStageScene': {},
  };
  const sourceModules = new Map();
  function load(filename) {
    if (sourceModules.has(filename)) return sourceModules.get(filename).exports;
    const loaded = new Module(filename, module);
    sourceModules.set(filename, loaded);
    loaded.require = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.endsWith('.scss')) return {};
      if (name.startsWith('@/') || name.startsWith('.')) {
        const base = name.startsWith('@/') ? path.join(src, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const source = ['.ts', '.tsx', '/index.ts'].map((ext) => base + ext).find((file) => fs.existsSync(file));
        if (source) return load(source);
      }
      return require(name);
    };
    loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText, filename);
    return loaded.exports;
  }

  const { say } = load(path.join(src, 'Core/gameScripts/say.ts'));
  const { TextBox } = load(path.join(src, 'Stage/TextBox/TextBox.tsx'));
  const parser = load(path.join(parserSrc, 'index.ts'));
  const { ADD_NEXT_ARG_LIST, SCRIPT_CONFIG } = load(path.join(parserSrc, 'config/scriptConfig.ts'));
  const parse = new parser.default(() => {}, (file) => file, ADD_NEXT_ARG_LIST, SCRIPT_CONFIG);
  const input = [
    '角色:😀\\|甲[註](よみ)[乙](style=color~green)|丙 -textColor=#112233;',
    ':[丁](style-alltext=color~blue)戊 -concat -textColor=#aAbBcC;',
    ':己 -concat;',
    ':庚 -textColor=#ABCDEF;',
    ':辛;',
  ].join('\n');
  const [first, append, inherit, narrate, plain] = parse.parse(input, 'test', 'test').sentenceList;

  say(first);
  say(append);
  const painted = () => renderToStaticMarkup(React.createElement(TextBox));
  let html = painted();
  const colorClass = (color) => css('color:' + color + ';');
  const paintedColor = (color, htmlPrefix) => new RegExp(`class="outer[^"]*${colorClass(color)}[^"]*">${htmlPrefix}`);
  assert.match(html, paintedColor('#112233', '😀'));
  assert.match(html, paintedColor('#112233', '\\|'));
  assert.match(html, paintedColor('#112233', '<span class="__enhanced_text"><ruby>註'));
  assert.match(html, new RegExp(`class="outer[^"]*${css('color:#112233;color:green')}[^"]*"><span class="__enhanced_text">乙`));
  assert.match(html, paintedColor('#112233', '丙'));
  assert.match(html, new RegExp(`class="outer[^"]*${css('color:blue')}[^"]*"><span class="__enhanced_text">丁`));
  assert.match(html, paintedColor('#aAbBcC', '戊'));
  assert.deepEqual(stage.dialogColors, [
    { at: 8, raw: Array.from(first.content).length, color: '#aAbBcC' },
    { at: 0, raw: 0, color: '#112233' },
  ]);

  say(inherit);
  assert.match(painted(), /class="outer[^"]*">己/);
  say(narrate);
  assert.match(painted(), paintedColor('#ABCDEF', '庚'));
  say(plain);
  html = painted();
  assert.doesNotMatch(html, paintedColor('#ABCDEF', '.'));
});
