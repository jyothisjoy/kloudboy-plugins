// HTML to Portable Text, the rich-text format EmDash stores. Built for WordPress post content,
// including the HTML fallback Elementor saves in post_content: loose text between widgets becomes
// paragraphs, headings and lists keep their level, links and bold/italic keep their marks, and
// images become image blocks whose asset comes from mediaFor(url). Scripts, styles, SVG, forms
// and embeds are dropped. Keys are a counter with a prefix, so the same input gives the same output.
import { parseFragment } from 'parse5';

const DROP = new Set(['script', 'style', 'svg', 'noscript', 'template', 'form', 'input', 'select', 'textarea', 'button', 'iframe', 'video', 'audio', 'canvas', 'object', 'head', 'meta', 'link']);
const HEADINGS = { h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h5', h6: 'h6' };
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'table', 'tr', 'td', 'th', 'tbody', 'thead', 'dl', 'dt', 'dd', 'address', 'pre', 'hr']);
const MARKS = { strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'underline', s: 'strike-through', del: 'strike-through', code: 'code' };

const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value ?? null;

export function htmlToPortableText(html, { mediaFor = () => null, keyPrefix = 'k' } = {}) {
  let n = 0;
  const key = () => `${keyPrefix}${(n += 1).toString(36)}`;
  const blocks = [];
  let current = null;
  const listStack = [];

  const flush = () => {
    if (!current) return;
    const spans = current.children;
    if (spans.length) {
      spans[0].text = spans[0].text.replace(/^\s+/, '');
      spans[spans.length - 1].text = spans[spans.length - 1].text.replace(/\s+$/, '');
    }
    current.children = spans.filter((s) => s.text !== '');
    if (current.children.length) {
      const used = new Set(current.children.flatMap((s) => s.marks));
      current.markDefs = current.markDefs.filter((d) => used.has(d._key));
      blocks.push(current);
    }
    current = null;
  };
  const open = (style, list) => {
    flush();
    current = { _type: 'block', _key: key(), style, markDefs: [], children: [] };
    if (list) Object.assign(current, { listItem: list.type, level: list.level });
  };
  const addText = (text, marks) => {
    let t = text.replace(/[\s ]+/g, ' ');
    if (!current) {
      if (!t.trim()) return;
      open('normal');
    }
    const prev = current.children[current.children.length - 1];
    if (prev && /\s$/.test(prev.text) && t.startsWith(' ')) t = t.slice(1);
    if (!prev && t.startsWith(' ')) t = t.slice(1);
    if (!t) return;
    if (prev && prev.marks.join() === marks.join()) prev.text += t;
    else current.children.push({ _type: 'span', _key: key(), text: t, marks: [...marks] });
  };

  const walk = (node, marks) => {
    if (node.nodeName === '#text') return addText(node.value, marks);
    if (node.nodeName === '#comment' || DROP.has(node.nodeName)) return;
    const tag = node.nodeName;
    const kids = node.childNodes ?? [];
    if (tag === 'br') {
      if (current) addText(' ', marks);
      return;
    }
    if (tag === 'img') {
      const src = attr(node, 'src') ?? attr(node, 'data-src');
      const asset = src ? mediaFor(src, attr(node, 'alt') ?? '') : null;
      if (asset) {
        flush();
        blocks.push({ _type: 'image', _key: key(), asset, alt: attr(node, 'alt') ?? '' });
      }
      return;
    }
    if (HEADINGS[tag]) {
      open(HEADINGS[tag]);
      for (const k of kids) walk(k, marks);
      return flush();
    }
    if (tag === 'blockquote') {
      open('blockquote');
      for (const k of kids) walk(k, marks);
      return flush();
    }
    if (tag === 'ul' || tag === 'ol') {
      flush();
      listStack.push({ type: tag === 'ol' ? 'number' : 'bullet', level: listStack.length + 1 });
      for (const k of kids) walk(k, marks);
      listStack.pop();
      return flush();
    }
    if (tag === 'li') {
      open('normal', listStack[listStack.length - 1] ?? { type: 'bullet', level: 1 });
      for (const k of kids) walk(k, marks);
      return flush();
    }
    if (tag === 'a') {
      const href = attr(node, 'href');
      if (href && !/^(javascript:|#$)/i.test(href.trim())) {
        if (!current) open('normal');
        const def = { _type: 'link', _key: key(), href: href.trim() };
        if (attr(node, 'target') === '_blank') def.blank = true;
        current.markDefs.push(def);
        for (const k of kids) walk(k, [...marks, def._key]);
        return;
      }
    }
    if (MARKS[tag]) {
      for (const k of kids) walk(k, marks.includes(MARKS[tag]) ? marks : [...marks, MARKS[tag]]);
      return;
    }
    if (BLOCKS.has(tag)) {
      // A block element inside a list item or heading continues it; elsewhere it starts a paragraph.
      const inline = current && (current.listItem || current.style !== 'normal');
      if (!inline) flush();
      for (const k of kids) walk(k, marks);
      if (!inline) flush();
      return;
    }
    for (const k of kids) walk(k, marks);
  };

  for (const node of parseFragment(html ?? '').childNodes) walk(node, []);
  flush();
  return blocks;
}

// The plain text of Portable Text blocks, one line per block.
export function portableTextToPlain(blocks) {
  return (blocks ?? []).filter((b) => b._type === 'block').map((b) => b.children.map((s) => s.text).join('')).join('\n');
}
