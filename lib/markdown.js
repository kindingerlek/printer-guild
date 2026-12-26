// The markdown of comments and notes, read the same way by the browser, the
// editor and the server. HTML stays as typed, only web links work, and images
// don't load: photos are attached instead.
const MarkdownIt = require('markdown-it');

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
// What the editor can't write, and what would surprise in text typed before it:
// an indented line isn't code, nor does "===" make a title.
markdown.disable(['table', 'image', 'code', 'lheading', 'reference', 'entity']);
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
markdown.validateLink = (url) => /^https?:\/\//i.test(url.trim());

// Without the formatting and on one line, for notifications and lists. What was
// on lines of its own gets punctuation, unless it had some.
function plainText(text) {
  const words = (tokens) => tokens.map(({ type, content }) =>
    type === 'softbreak' || type === 'hardbreak' ? ' ' : ['text', 'code_inline'].includes(type) ? content : '').join('');
  let line = '';
  const end = (mark) => {
    line = line.trimEnd();
    if (line) line += (/[\p{L}\p{N}%)”"’'°]$/u.test(line) ? mark : '') + ' ';
  };
  for (const { type, content, children } of markdown.parse(String(text ?? ''), {})) {
    if (type === 'inline') line += words(children);
    else if (type === 'fence') line += content;
    else if (type === 'heading_close') end(':');
    else if (type === 'list_item_close') end(',');
    else if (/^(bullet|ordered)_list_close$/.test(type)) {
      line = line.replace(/, $/, '');
      end('.');
    } else if (type === 'paragraph_close') line += ' ';
  }
  return line.replace(/\s+/g, ' ').trim();
}

module.exports = { markdown, plainText };
