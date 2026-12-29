import { describe, expect, it } from 'vitest';
import { formatJson } from './jsonFormatting';

describe('JSON formatting', () => {
  const source = '{"message":"\\u4e2d\\u6587","items":[1,2]}';

  it('formats JSON and resolves escapes by default', () => {
    expect(formatJson(source, { pretty: true, preserveEscapes: false })).toBe(
      '{\n  "message": "中文",\n  "items": [\n    1,\n    2\n  ]\n}',
    );
  });

  it('preserves original string escapes when requested', () => {
    expect(formatJson(source, { pretty: true, preserveEscapes: true })).toBe(
      '{\n  "message": "\\u4e2d\\u6587",\n  "items": [\n    1,\n    2\n  ]\n}',
    );
  });

  it('compresses JSON without changing the original escape spelling', () => {
    expect(formatJson(source, { pretty: false, preserveEscapes: true })).toBe(source);
  });

  it('rejects invalid JSON', () => {
    expect(() => formatJson('{oops}', { pretty: true, preserveEscapes: false })).toThrow(
      'JSON 格式错误',
    );
  });
});
