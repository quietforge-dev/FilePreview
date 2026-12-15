import DOMPurify from 'dompurify';

export interface PasteImage {
  source: string;
  marker: string;
}

export interface PreparedPaste {
  markdown: string;
  images: PasteImage[];
}

// A data URL avoids issuing a second request from the WebView while Rust imports the image.
const placeholder =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const maxImportedImages = 24;
let nextMarker = 0;
const codeBlock = 'pre, .lake-codeblock, .lake-code-block, .code-block, [data-type="codeBlock"]';
const codeDecoration =
  'button, [role="button"], [aria-hidden="true"], .line-number, .line-numbers, .line-numbers-rows, .code-language, .code-lang, .code-toolbar, .lake-codeblock-toolbar';
const codeLine = 'div, p, li, .code-line, .line-content, .lake-codeblock-line';

const readCode = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replaceAll('\u00a0', ' ');
  if (!(node instanceof Element)) return '';
  if (node.tagName === 'BR') return '\n';
  const children = [...node.childNodes];
  // Some highlighters represent each line with a block element instead of a newline.
  const lineElements = children.filter(
    (child) => child instanceof Element && child.matches(codeLine),
  );
  if (
    lineElements.length &&
    children.every((child) => lineElements.includes(child) || !child.textContent?.trim())
  ) {
    return lineElements.map((line) => readCode(line).replace(/\n$/, '')).join('\n');
  }
  return children.map(readCode).join('');
};

const languageOf = (...nodes: (Element | null)[]) => {
  for (const node of nodes) {
    if (!node) continue;
    const lang =
      node.getAttribute('data-language') ??
      node.getAttribute('data-lang') ??
      node.getAttribute('class')?.match(/(?:^|\s)(?:language|lang)-([\w+#-]+)(?=\s|$)/i)?.[1];
    if (lang && /^[\w+#-]+$/.test(lang) && !/^(?:plain-?text|text|none)$/i.test(lang))
      return lang.toLowerCase();
  }
  return '';
};

const normalizeCodeBlocks = (root: ParentNode) => {
  root.querySelectorAll(codeBlock).forEach((block) => {
    if (block.parentElement?.closest(codeBlock)) return;
    const code = block.querySelector('code');
    const pre = block.matches('pre') ? block : block.querySelector('pre');
    // 同一个 pre 可能按行包含多个 code，或只把行内片段标成 code。
    const source = pre ?? block;
    const language = languageOf(code, pre, block);
    source.querySelectorAll(codeDecoration).forEach((decoration) => decoration.remove());
    const text = readCode(source);
    if (!text) return;
    const normalized = document.createElement('pre');
    const content = document.createElement('code');
    if (language) content.className = `language-${language}`;
    content.textContent = text;
    normalized.append(content);
    block.replaceWith(normalized);
  });
};

const removeUnsafeHtml = (html: string) => {
  const safe = document.createElement('template');
  safe.innerHTML = html;
  safe.content
    .querySelectorAll(
      'script, style, iframe, object, embed, form, input, button, textarea, meta, link',
    )
    .forEach((node) => node.remove());
  safe.content.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href')?.trim() ?? '';
    if (/^(?:javascript|vbscript|data):/i.test(href)) anchor.removeAttribute('href');
  });
  return safe.innerHTML;
};

const remoteSource = (value: string | null) => {
  const source = value?.trim();
  if (!source || !/^(https?:)?\/\//i.test(source)) return null;
  try {
    const url = new URL(source.startsWith('//') ? `https:${source}` : source);
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
};

// Parentheses can close an inline Markdown destination; encode them without touching query separators.
export const pasteImageDestination = (source: string) =>
  source.replaceAll('(', '%28').replaceAll(')', '%29');

export const prepareRichPaste = (
  html: string,
  plainText: string,
  htmlToMarkdown: (html: string) => string,
): PreparedPaste => {
  const fallback = { markdown: plainText.replace(/\r\n?/g, '\n'), images: [] };
  if (!html.trim() || html.length > 2_000_000) return fallback;
  const template = document.createElement('template');
  // Clipboard markup stays inert, and is never inserted into the live editor DOM.
  template.innerHTML = html;
  normalizeCodeBlocks(template.content);
  const images: PasteImage[] = [];
  template.content.querySelectorAll('img').forEach((image) => {
    const source =
      remoteSource(image.getAttribute('src')) ??
      remoteSource(image.getAttribute('data-src')) ??
      remoteSource(image.getAttribute('data-original'));
    if (!source) return;
    if (images.length >= maxImportedImages) {
      image.setAttribute('src', source);
      return;
    }
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++nextMarker}`;
    const marker = `${placeholder}#filepreview-paste-${id}`;
    images.push({ source, marker });
    image.setAttribute('src', marker);
  });
  const sanitized = removeUnsafeHtml(
    DOMPurify.sanitize(`<div>${template.innerHTML}</div>`, {
      ALLOWED_TAGS: [
        'p',
        'div',
        'span',
        'br',
        'hr',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'strong',
        'b',
        'em',
        'i',
        's',
        'del',
        'strike',
        'a',
        'img',
        'pre',
        'code',
        'blockquote',
        'ul',
        'ol',
        'li',
        'table',
        'thead',
        'tbody',
        'tfoot',
        'tr',
        'th',
        'td',
      ],
      ALLOWED_ATTR: [
        'class',
        'href',
        'src',
        'alt',
        'title',
        'start',
        'align',
        'colspan',
        'rowspan',
      ],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    }),
  );
  let markdown: string;
  try {
    markdown = htmlToMarkdown(sanitized).trim();
  } catch {
    return fallback;
  }
  if (!markdown) return fallback;
  // 代码围栏本身占两行，判断是否丢行时只统计正文。
  const body = markdown.replace(/^```[^\n]*\n([\s\S]*)\n```$/, '$1').trim();
  if (fallback.markdown.trim().includes('\n') && !body.includes('\n') && !images.length)
    return fallback;
  return { markdown, images: images.filter(({ marker }) => markdown.includes(marker)) };
};

const imageLink = '.vditor-ir__node[data-type="img"] > .vditor-ir__marker--link';

export const findPasteImageLink = (root: HTMLElement, marker: string) =>
  [...root.querySelectorAll<HTMLElement>(imageLink)].find((link) => link.textContent === marker);

export const applyPasteImages = (root: HTMLElement, destinations: ReadonlyMap<string, string>) => {
  const selection = root.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  let changed = false;
  for (const link of root.querySelectorAll<HTMLElement>(imageLink)) {
    const destination = destinations.get(link.textContent ?? '');
    const node = link.parentElement;
    if (!destination || !node || range?.intersectsNode(node)) continue;
    const image = node.querySelector('img');
    if (!image) continue;
    link.textContent = destination;
    image.setAttribute('src', destination);
    changed = true;
  }
  return changed;
};

export const selectionInCode = (root: HTMLElement, range: Range) => {
  const start = range.startContainer;
  const code = (start instanceof Element ? start : start.parentElement)?.closest(
    'pre, code, [data-type="code-block"]',
  );
  // Vditor's editable root is itself a <pre>.
  return !!code && code !== root && root.contains(code);
};

// WebKit 的 insertText 可能把多行内容拆成块元素，代码块需要保留字面换行。
export const insertCodePaste = (root: HTMLElement, range: Range, text: string) => {
  const start = range.startContainer;
  const code = (start instanceof Element ? start : start.parentElement)?.closest('pre > code');
  if (!text || !code || !root.contains(code) || !code.contains(range.endContainer)) return false;
  const value = text.replace(/\r\n?/g, '\n');
  const node = document.createTextNode(value);
  range.deleteContents();
  range.insertNode(node);
  window.getSelection()?.collapse(node, value.length);
  root.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: value }),
  );
  return true;
};
