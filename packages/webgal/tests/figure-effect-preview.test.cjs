const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/Core/util/syncWithEditor/figureEffectPreview.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const exportsObject = {};
vm.runInNewContext(compiled.outputText, { exports: exportsObject });
const { allowsFigureEffectPreview, rememberFigureEffectPreview } = exportsObject;

test('a figure preview targets the currently mounted initializer through later in-place edits', () => {
  const scene = { sceneName: 'nested/test.txt' };
  const target = 'fig-center';
  const draft = startLine => ({ target, figureOrigin: { startLine, sceneName: scene.sceneName } });
  rememberFigureEffectPreview(scene, target, 1, false, true);
  rememberFigureEffectPreview(scene, target, 5, false, false);
  assert.equal(allowsFigureEffectPreview(scene, draft(1)), true);
  assert.equal(allowsFigureEffectPreview(scene, draft(5)), false);
  assert.equal(allowsFigureEffectPreview({ ...scene }, draft(1)), false);

  rememberFigureEffectPreview(scene, target, 9, true, false);
  assert.equal(allowsFigureEffectPreview(scene, draft(1)), false);
  rememberFigureEffectPreview(scene, target, 10, false, true);
  assert.equal(allowsFigureEffectPreview(scene, draft(10)), true);
  assert.equal(allowsFigureEffectPreview(scene, { target }), true);
});
