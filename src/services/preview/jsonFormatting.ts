import { format as formatJsonWithLibrary } from 'jsonc-parser';

interface JsonFormatOptions {
  pretty: boolean;
  preserveEscapes: boolean;
}

const isWhitespace = (char: string) => /\s/.test(char);
const isPunctuation = (char: string) => '{}[],:'.includes(char);

const tokenizeJson = (source: string) => {
  const tokens: string[] = [];
  let index = 0;
  while (index < source.length) {
    if (isWhitespace(source[index])) {
      index += 1;
      continue;
    }
    const start = index;
    if (source[index] === '"') {
      index += 1;
      let escaped = false;
      while (index < source.length) {
        const char = source[index];
        index += 1;
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') break;
      }
      tokens.push(source.slice(start, index));
      continue;
    }
    if (isPunctuation(source[index])) {
      tokens.push(source[index]);
      index += 1;
      continue;
    }
    while (index < source.length && !isWhitespace(source[index]) && !isPunctuation(source[index])) {
      index += 1;
    }
    tokens.push(source.slice(start, index));
  }
  return tokens;
};

const compactPreservingEscapes = (source: string) => tokenizeJson(source).join('');

const formatPreservingEscapes = (source: string) => {
  const edits = formatJsonWithLibrary(source, undefined, {
    insertSpaces: true,
    tabSize: 2,
    eol: '\n',
  });
  return edits.reduceRight(
    (result, edit) =>
      result.slice(0, edit.offset) + edit.content + result.slice(edit.offset + edit.length),
    source,
  );
};

export const formatJson = (source: string, options: JsonFormatOptions) => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`JSON 格式错误：${reason}`);
  }

  if (!options.preserveEscapes) return JSON.stringify(parsed, null, options.pretty ? 2 : 0);
  return options.pretty ? formatPreservingEscapes(source) : compactPreservingEscapes(source);
};
