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
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          break;
        }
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

const isOpening = (token: string) => token === '{' || token === '[';
const matchingClose = (token: string) => (token === '{' ? '}' : ']');

const formatWithOriginalStrings = (source: string, pretty: boolean) => {
  const tokens = tokenizeJson(source);
  const result: string[] = [];
  let depth = 0;
  tokens.forEach((token, index) => {
    const previous = tokens[index - 1];
    const next = tokens[index + 1];
    if (isOpening(token)) {
      result.push(token);
      if (next !== matchingClose(token)) {
        depth += 1;
        result.push(pretty ? `\n${'  '.repeat(depth)}` : '');
      }
      return;
    }
    if (token === '}' || token === ']') {
      if (previous !== (token === '}' ? '{' : '[')) {
        depth -= 1;
        if (pretty) result.push(`\n${'  '.repeat(depth)}`);
      }
      result.push(token);
      return;
    }
    if (token === ',') {
      result.push(token, pretty ? `\n${'  '.repeat(depth)}` : '');
      return;
    }
    if (token === ':') {
      result.push(pretty ? ': ' : ':');
      return;
    }
    result.push(token);
  });
  return result.join('');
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
  return formatWithOriginalStrings(source, options.pretty);
};
