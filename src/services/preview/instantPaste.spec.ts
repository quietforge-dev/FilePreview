// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyPasteImages,
  insertCodePaste,
  prepareRichPaste,
  selectionInCode,
} from './instantPaste';

const runtime = new Window();
runInNewContext(readFileSync('public/vditor/dist/js/lute/lute.min.js', 'utf8'), runtime);
const lute = (runtime as unknown as { Lute: typeof Lute }).Lute.New();
const prepare = (html: string, text = '') =>
  prepareRichPaste(html, text, (markup) => lute.HTML2Md(markup));

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe('rich Markdown paste', () => {
  it('preserves standard Java blocks and gives identical image URLs distinct markers', () => {
    const result = prepare(
      '<p>Intro</p><p><img src="https://cdn.example.test/a.png" alt="diagram"><img src="https://cdn.example.test/a.png" alt="second"></p><pre><code class="language-java">class Demo {<br>    void run() {}<br>}</code></pre>',
    );

    expect(result.images.map(({ source }) => source)).toEqual(
      Array(2).fill('https://cdn.example.test/a.png'),
    );
    expect(new Set(result.images.map(({ marker }) => marker)).size).toBe(2);
    expect(result.markdown).toContain(`![diagram](${result.images[0].marker})`);
    expect(result.markdown).toContain('```java\nclass Demo {\n    void run() {}\n}\n```');
  });

  it('normalizes a site code widget and filters out its toolbar and line numbers', () => {
    const { markdown } = prepare(
      '<div class="lake-codeblock" data-language="java"><div class="line-number">1</div><div class="line-content">class Demo {</div><div class="line-content">&nbsp;&nbsp;&nbsp;&nbsp;void run() {}</div><div class="line-content">}</div><span class="code-language">Plain Text</span></div>',
    );
    expect(markdown).toBe('```java\nclass Demo {\n    void run() {}\n}\n```');
  });

  it('keeps literal code, removes active HTML, and leaves local images alone', () => {
    const result = prepare(
      '<p><img src="./existing.png"><script>alert(42)</script><a href="javascript:alert(42)">text</a></p><pre><code>&lt;script&gt;</code></pre>',
    );
    expect(result.images).toEqual([]);
    expect(result.markdown).toContain('./existing.png');
    expect(result.markdown).toContain('```\n<script>\n```');
    expect(result.markdown).not.toContain('alert(42)');
    expect(result.markdown).not.toContain('[text](javascript:');
  });

  it('keeps every line when a pre contains separate code elements', () => {
    const result = prepare(
      '<pre><code>first</code><br><code>  second</code><br><code>last</code></pre>',
    );
    expect(result.markdown).toContain('first\n  second\nlast');
  });

  it.each(['<span>first second last</span>', '<pre><code>first</code></pre>'])(
    'recovers multiline text from incomplete HTML %s',
    (html) => {
      expect(prepare(html, 'first\r\n  second\r\n\r\nlast').markdown).toBe(
        'first\n  second\n\nlast',
      );
    },
  );

  it('replaces only the selection inside a code block with literal multiline text', () => {
    const root = document.createElement('pre');
    root.innerHTML = lute.Md2VditorIRDOM('```js\nleft OLD right\n```');
    document.body.append(root);
    const code = root.querySelector('code')!;
    const range = document.createRange();
    range.setStart(code.firstChild!, 5);
    range.setEnd(code.firstChild!, 8);
    let inputs = 0;
    root.addEventListener('input', () => inputs++);
    expect(insertCodePaste(root, range, 'first\r\n  <tag>\r\n\r\nlast')).toBe(true);
    expect(lute.VditorIRDOM2Md(root.innerHTML)).toContain('left first\n  <tag>\n\nlast right');
    expect(inputs).toBe(1);
    expect(window.getSelection()?.anchorOffset).toBe('first\n  <tag>\n\nlast'.length);
  });

  it('retains rich content with images when clipboard text has extra line breaks', () => {
    const result = prepare('<p>text<img src="https://cdn.example.test/a.png"></p>', 'text\nimage');
    expect(result.images).toHaveLength(1);
    expect(result.markdown).toContain(result.images[0].marker);
  });

  it('preserves a plain-text clipboard as a fallback', () => {
    expect(prepare('', 'plain text')).toEqual({ markdown: 'plain text', images: [] });
  });

  it('distinguishes the editable pre from an actual code block', () => {
    const root = document.createElement('pre');
    root.innerHTML = lute.Md2VditorIRDOM('body\n\n```java\nint x;\n```');
    const range = document.createRange();
    range.setStart(root.querySelector('p')!.firstChild!, 1);
    expect(selectionInCode(root, range)).toBe(false);
    range.selectNodeContents(root.querySelector('code')!);
    expect(selectionInCode(root, range)).toBe(true);
  });

  it('patches only the pasted image, leaving later typing and the cursor in place', () => {
    const prepared = prepare('<img src="https://cdn.example.test/a.png" alt="new">');
    const { marker } = prepared.images[0];
    const root = document.createElement('pre');
    // Vditor may rebuild the paragraph while a request is in flight.
    root.innerHTML = lute.Md2VditorIRDOM(
      `![old](https://cdn.example.test/a.png)\n\n${prepared.markdown}\n\nMore text`,
    );
    document.body.append(root);
    const selection = window.getSelection()!;
    const paragraph = root.lastElementChild!.firstChild!;
    selection.collapse(paragraph, 4);

    expect(applyPasteImages(root, new Map([[marker, './assets/new.png']]))).toBe(true);
    expect(selection.anchorNode).toBe(paragraph);
    expect(selection.anchorOffset).toBe(4);
    expect(lute.VditorIRDOM2Md(root.innerHTML)).toBe(
      '![old](https://cdn.example.test/a.png)\n\n![new](./assets/new.png)\n\nMore text\n',
    );
  });

  it('does not recreate undone images or overwrite a link being selected', () => {
    const prepared = prepare('<img src="https://cdn.example.test/a.png">');
    const root = document.createElement('pre');
    root.innerHTML = lute.Md2VditorIRDOM(prepared.markdown);
    document.body.append(root);
    const link = root.querySelector('.vditor-ir__marker--link')!;
    window.getSelection()!.collapse(link.firstChild!, 1);
    const destinations = new Map([[prepared.images[0].marker, './assets/new.png']]);

    expect(applyPasteImages(root, destinations)).toBe(false);
    root.replaceChildren();
    expect(applyPasteImages(root, destinations)).toBe(false);
    expect(root.childNodes).toHaveLength(0);
  });
});
