import { commandType, type ISentence } from './interface/sceneInterface';
import type { fileType } from './interface/assets';
import { argsParser } from './scriptParser/argsParser';

function scanJsonEnd(text: string): number {
  const first = text[0];
  if (first !== '{' && first !== '[' && first !== '"') return -1;
  const stack: string[] = [];
  let quoted = first === '"';
  let escaped = false;
  for (let index = quoted ? 1 : 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        quoted = false;
        if (first === '"' && stack.length === 0) return index + 1;
      }
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === '{' || character === '[') stack.push(character);
    else if (character === '}' || character === ']') {
      const opening = stack.pop();
      if ((character === '}' && opening !== '{') || (character === ']' && opening !== '[')) return -1;
      if (stack.length === 0) return index + 1;
    }
  }
  return -1;
}

function splitComment(text: string): [string, string] {
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (escaped) { escaped = false; continue; }
    if (character === '\\') { escaped = true; continue; }
    if (character === ';') return [text.slice(0, index), text.slice(index + 1)];
  }
  return [text, ''];
}

interface SentenceOptions {
  assetSetter: (fileName: string, assetType: fileType) => string;
  lineNumber: number;
  commandId?: commandType;
}

export function bfxParse(raw: string, options: SentenceOptions): ISentence {
  const match = /^\s*(setHandheld|setWind)\s*:/.exec(raw)!;
  const result = parseSetLightingSentence(raw.replace(match[0], 'setLighting:'), {
    ...options, commandId: match[1] === 'setHandheld' ? commandType.setHandheld : commandType.setWind,
  })!;
  result.commandRaw = match[1];
  return result;
}

export function parseSetCameraSentence(raw: string, options: SentenceOptions): ISentence | null {
  if (!/^\s*setCamera\s*:/.test(raw)) return null;
  const sentence = parseSetLightingSentence(raw.replace(/^(\s*)setCamera(\s*:)/, '$1setLighting$2'), {
    ...options, commandId: commandType.setCamera,
  })!;
  sentence.commandRaw = 'setCamera';
  return sentence;
}

export function parseSetLightingSentence(raw: string, options: SentenceOptions): ISentence | null {
  const match = /^\s*setLighting\s*:/.exec(raw);
  if (!match) return null;
  const { commandId = commandType.setLighting, assetSetter, lineNumber } = options;
  const body = raw.slice(match[0].length).trimStart();
  const jsonEnd = scanJsonEnd(body);
  let content: string;
  let remainder: string;
  let inlineComment: string;
  if (jsonEnd >= 0) {
    content = body.slice(0, jsonEnd).trim();
    [remainder, inlineComment] = splitComment(body.slice(jsonEnd));
    if (remainder.trim() && !remainder.trimStart().startsWith('-')) {
      content += remainder;
      remainder = '';
    }
  } else {
    content = body.trim();
    remainder = '';
    inlineComment = '';
  }
  return {
    command: commandId,
    commandRaw: 'setLighting',
    content,
    args: remainder.trim() ? argsParser(remainder, assetSetter) : [],
    sentenceAssets: [],
    subScene: [],
    inlineComment: inlineComment.trim(),
    startLine: lineNumber,
    endLine: lineNumber,
    isLineBreakHolder: false,
  };
}

export function prepareCameraSceneText(raw: string): string {
  const lines = raw.replaceAll('\r', '').split('\n');
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*(?:setCamera|setHandheld|setWind)\s*:/.exec(lines[index]);
    if (!match) continue;
    const first = lines[index].slice(match[0].length).trimStart();
    if (!first.startsWith('{') || scanJsonEnd(first) >= 0) continue;
    let text = first;
    let end = index;
    for (let next = index + 1; next < lines.length && next <= index + 256; next++) {
      if (/^[A-Za-z_][\w]*\s*:/.test(lines[next].trim())) break;
      text += '\n' + lines[next];
      if (scanJsonEnd(text) >= 0) { end = next; break; }
    }
    for (let line = index; line < end; line++) {
      if (!lines[line].endsWith('\\')) lines[line] += '\\';
    }
    index = end;
  }
  return lines.join('\n');
}

export function prepareLightingSceneText(raw: string): string {
  const lines = raw.replaceAll('\r', '').split('\n');
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*setLighting\s*:/.exec(lines[index]);
    if (!match) continue;
    const first = lines[index].slice(match[0].length).trimStart();
    if (!first.startsWith('{') || scanJsonEnd(first) >= 0) continue;
    let text = first;
    let end = index;
    for (let next = index + 1; next < lines.length && next <= index + 4096; next++) {
      if (/^[A-Za-z_][\w]*\s*:/.test(lines[next].trim())) break;
      if (text.length + 1 + lines[next].length > 1024 * 1024) break;
      text += '\n' + lines[next];
      if (scanJsonEnd(text) >= 0) { end = next; break; }
    }
    for (let line = index; line < end; line++) {
      if (!lines[line].endsWith('\\')) lines[line] += '\\';
    }
    index = end;
  }
  return lines.join('\n');
}
