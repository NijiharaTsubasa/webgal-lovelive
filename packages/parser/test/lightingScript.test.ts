import { expect, test } from 'vitest';
import SceneParser, { ADD_NEXT_ARG_LIST, SCRIPT_CONFIG } from '../src';
import { commandType } from '../src/interface/sceneInterface';

test('lighting accepts multiline groups, preserves trailing arguments and keeps the physical line number', () => {
  const parser = new SceneParser(() => {}, (name) => name, ADD_NEXT_ARG_LIST, SCRIPT_CONFIG);
  const config = { id: '舞台; -next', targets: { figures: ['角色;甲'], background: true }, lights: [] };
  const source = [
    `setLighting: ${JSON.stringify(config, null, 2)} -parallel; 组一`,
    `setLighting: ${JSON.stringify(JSON.stringify(config))} -next; 组二`,
    '人物: 后一句;',
  ].join('\n');
  const { sentenceList } = parser.parse(source, 'lighting', 'lighting.txt');
  const first = sentenceList[0];
  const second = sentenceList[first.endLine + 1];

  expect(first.command).toBe(commandType.setLighting);
  expect(JSON.parse(first.content)).toEqual(config);
  expect(first.args).toEqual([{ key: 'parallel', value: true }]);
  expect(first.inlineComment).toBe('组一');
  expect(sentenceList.slice(1, first.endLine + 1).every((line) => line.isLineBreakHolder)).toBe(true);
  expect(second.command).toBe(commandType.setLighting);
  expect(JSON.parse(JSON.parse(second.content))).toEqual(config);
  expect(second.args).toEqual([{ key: 'next', value: true }]);
  expect(second.inlineComment).toBe('组二');
  expect(sentenceList.at(-1)?.content).toBe('后一句');
  expect(sentenceList).toHaveLength(source.split('\n').length);
});

test('handheld JSON and fileless walk keep the original Beifeng syntax', () => {
  const parser = new SceneParser(() => {}, (name) => name, ADD_NEXT_ARG_LIST, SCRIPT_CONFIG);
  const config = { enabled: true, strength: 45, fade: 300 };
  const source = [
    `setHandheld:${JSON.stringify(config, null, 2)} -next; 镜头`,
    'changeFigure: -id=anon -walk=25,2,-3,7,4 -next;',
    'changeFigure: -id=anon -walk=off;',
  ].join('\n');
  const { sentenceList } = parser.parse(source, 'motion', 'motion.txt');
  const handheld = sentenceList[0];
  expect(handheld.command).toBe(commandType.setHandheld);
  expect(JSON.parse(handheld.content)).toEqual(config);
  expect(handheld.inlineComment).toBe('镜头');
  expect(handheld.args).toEqual([{ key: 'next', value: true }]);
  const walk = sentenceList[handheld.endLine + 1];
  expect(walk.command).toBe(commandType.changeFigure);
  expect(walk.content).toBe('');
  expect(walk.args).toContainEqual({ key: 'walk', value: '25,2,-3,7,4' });
  expect(sentenceList.at(-1)?.args).toContainEqual({ key: 'walk', value: 'off' });
});
