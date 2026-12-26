// The editor behind RichText. Built into a file of its own, which the browser only
// gets when there is something to write.
import { Editor, Extension } from '@tiptap/core';
import { ListItem } from '@tiptap/extension-list';
import { Slice, type Node, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer } from 'prosemirror-markdown';
import { markdown } from '../../lib/markdown';

export type Format =
  'bold' | 'italic' | 'strike' | 'code' | 'link' | 'heading' | 'bulletList' | 'orderedList' | 'blockquote';
export type EditorOptions = {
  host: HTMLElement;
  text: string;
  max: number;
  change: (text: string) => void;
  active: (formats: Format[]) => void;
  full: () => void; // something was left out, as it would pass `max`
};
export type RichEditor = ReturnType<typeof createEditor>;

const { nodes, marks } = defaultMarkdownSerializer;
const serializer = new MarkdownSerializer(
  {
    doc: (state, node) => state.renderContent(node),
    paragraph: nodes.paragraph,
    heading: nodes.heading,
    blockquote: nodes.blockquote,
    horizontalRule: nodes.horizontal_rule,
    codeBlock: nodes.code_block,
    listItem: nodes.list_item,
    bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
    orderedList: (state, node) => {
      const start = Number(node.attrs.start) || 1;
      const width = String(start + node.childCount - 1).length + 2;
      state.renderList(node, ' '.repeat(width), (index) => `${start + index}. `.padStart(width));
    },
    hardBreak: (state, node, parent, index) => {
      // One at the end of a paragraph shows nothing.
      for (let i = index + 1; i < parent.childCount; i++)
        if (parent.child(i).type !== node.type) return state.write('\n');
    },
    text: (state, node, parent, index) => {
      const lineStart = !index || parent.child(index - 1).type.name === 'hardBreak';
      if (!lineStart || (state as unknown as { inAutolink?: boolean }).inAutolink)
        return nodes.text(state, node, parent, index);
      state.write(state.esc(node.text!, true).replace(/^(\s*\d+)\)(\s|$)/, '$1\\)$2'));
    },
  },
  {
    bold: marks.strong,
    italic: marks.em,
    code: marks.code,
    link: marks.link,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  }
);
export const toMarkdown = (doc: Node) => serializer.serialize(doc, { tightLists: true }).trim();

export function fromMarkdown(schema: Schema, text: string): Node {
  return new MarkdownParser(schema, markdown, {
    paragraph: { block: 'paragraph' },
    heading: { block: 'heading', getAttrs: (token) => ({ level: Math.min(3, Number(token.tag.slice(1))) }) },
    blockquote: { block: 'blockquote' },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (token) => ({ start: Number(token.attrGet('start')) || 1 }) },
    list_item: { block: 'listItem' },
    fence: { block: 'codeBlock', noCloseToken: true },
    hr: { node: 'horizontalRule' },
    hardbreak: { node: 'hardBreak' },
    softbreak: { node: 'hardBreak' },
    strong: { mark: 'bold' },
    em: { mark: 'italic' },
    s: { mark: 'strike' },
    link: { mark: 'link', getAttrs: (token) => ({ href: token.attrGet('href') }) },
    code_inline: { mark: 'code', noCloseToken: true },
  }).parse(text);
}

const isWeb = (url: string) => /^https?:\/\//i.test(url);
export const extensions = [
  StarterKit.configure({
    underline: false, // markdown has none
    listItem: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: isWeb, shouldAutoLink: isWeb },
  }),
  // Tab goes to the next field, as everywhere else, instead of indenting the item.
  ListItem.extend({
    addKeyboardShortcuts() {
      return { Enter: () => this.editor.commands.splitListItem(this.name) };
    },
  }),
];

export function createEditor({ host, text, max, change, active, full }: EditorOptions) {
  let setting = false;
  const limit = Extension.create({
    name: 'limit',
    addProseMirrorPlugins: () => [
      new Plugin({
        filterTransaction(transaction, state) {
          if (setting || !transaction.docChanged) return true;
          const size = toMarkdown(transaction.doc).length;
          if (size <= max || size <= toMarkdown(state.doc).length) return true;
          full();
          return false;
        },
      }),
    ],
  });
  const formats: Format[] = [
    'bold',
    'italic',
    'strike',
    'code',
    'link',
    'heading',
    'bulletList',
    'orderedList',
    'blockquote',
  ];
  const editor: Editor = new Editor({
    element: host,
    extensions: [...extensions, limit],
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true' },
      // Escape is for what the text is in, such as closing its dialog.
      handleDOMEvents: { keydown: (_view, event) => event.key === 'Escape' },
      // Pasted text may be markdown. Its line breaks are kept too.
      clipboardTextParser: (pasted) => Slice.maxOpen(fromMarkdown(editor.schema, pasted).content),
    },
    onUpdate: () => {
      if (!setting) change(toMarkdown(editor.state.doc));
    },
    onTransaction: () => active(formats.filter((format) => editor.isActive(format))),
  });
  function set(next: string) {
    setting = true;
    editor.commands.setContent(fromMarkdown(editor.schema, next).toJSON());
    setting = false;
  }
  set(text);
  const chain = () => editor.chain().focus();
  const toggles: Record<Exclude<Format, 'link'>, () => boolean> = {
    bold: () => chain().toggleBold().run(),
    italic: () => chain().toggleItalic().run(),
    strike: () => chain().toggleStrike().run(),
    code: () => chain().toggleCode().run(),
    heading: () => chain().toggleHeading({ level: 3 }).run(),
    bulletList: () => chain().toggleBulletList().run(),
    orderedList: () => chain().toggleOrderedList().run(),
    blockquote: () => chain().toggleBlockquote().run(),
  };
  return {
    set,
    toggle: (format: Exclude<Format, 'link'>) => toggles[format](),
    focus: () => void editor.commands.focus(),
    link: () => String(editor.getAttributes('link').href || ''),
    // Without an address, the link goes away and its text stays.
    setLink(typed: string) {
      const address = typed.trim();
      if (!address) return chain().extendMarkRange('link').unsetLink().run();
      const href = isWeb(address) ? address : `https://${address}`;
      if (!URL.canParse(href)) return false;
      if (editor.state.selection.empty && !editor.isActive('link'))
        return chain()
          .insertContent({ type: 'text', text: address, marks: [{ type: 'link', attrs: { href } }] })
          .run();
      return chain().extendMarkRange('link').setLink({ href }).run();
    },
    // What the field around it says about it.
    describe(attributes: Record<string, string | undefined>, enabled: boolean) {
      for (const [name, value] of Object.entries(attributes))
        if (value == null) editor.view.dom.removeAttribute(name);
        else editor.view.dom.setAttribute(name, value);
      if (editor.isEditable !== enabled) editor.setEditable(enabled, false);
    },
    destroy: () => editor.destroy(),
  };
}
