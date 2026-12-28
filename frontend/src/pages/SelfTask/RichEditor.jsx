import { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, Node, mergeAttributes } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, Color, FontSize, BackgroundColor } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Image } from '@tiptap/extension-image';
import { TextAlign } from '@tiptap/extension-text-align';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { Dropdown, Popover, Input, Button, message, Tooltip } from 'antd';
import {
  BoldOutlined, ItalicOutlined, UnderlineOutlined, StrikethroughOutlined, OrderedListOutlined, UnorderedListOutlined, CheckSquareOutlined,
  LinkOutlined, PictureOutlined, PaperClipOutlined, AudioOutlined, CodeOutlined, TableOutlined, UndoOutlined, RedoOutlined, HighlightOutlined,
  FontColorsOutlined, AlignLeftOutlined, AlignCenterOutlined, AlignRightOutlined, MinusOutlined, HolderOutlined, FontSizeOutlined, StopOutlined,
} from '@ant-design/icons';
import api, { fileUrl } from './api';
import { TB } from './shared';

// <audio> block for voice notes
const Audio = Node.create({
  name: 'audio',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() { return { src: { default: null }, title: { default: 'Voice note' } }; },
  parseHTML() { return [{ tag: 'audio[src]' }]; },
  renderHTML({ HTMLAttributes }) { return ['audio', mergeAttributes(HTMLAttributes, { controls: 'true', class: 'stx-audio', preload: 'metadata' })]; },
});
// a file chip (PDF, Word, anything) — a link that keeps its look
const FileChip = Node.create({
  name: 'fileChip',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() { return { href: { default: null }, name: { default: 'file' }, mime: { default: '' } }; },
  parseHTML() { return [{ tag: 'a[data-file-chip]', getAttrs: (el) => ({ href: el.getAttribute('href'), name: el.textContent, mime: el.getAttribute('data-mime') }) }]; },
  renderHTML({ node }) { return ['a', { 'data-file-chip': '1', href: node.attrs.href, 'data-mime': node.attrs.mime, target: '_blank', rel: 'noreferrer', class: `stx-filechip${/pdf/i.test(node.attrs.mime || '') ? ' pdf' : ''}` }, node.attrs.name]; },
});

const COLORS = ['#0f172a', '#475569', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777'];
const MARKS = ['#fef08a', '#bbf7d0', '#bae6fd', '#e9d5ff', '#fecdd3', '#fed7aa'];
const SIZES = ['12px', '14px', '16px', '18px', '22px', '28px', '36px'];

export default function RichEditor({ html, onChange, editable = true, placeholder = 'Start writing…', attachTo, compact, onEditor }) {
  const [rec, setRec] = useState(null);
  const recRef = useRef(null);
  const lastHtml = useRef(html);
  const uploadAndInsert = async (files, ed) => {
    const list = [...files];
    if (!list.length) return;
    const hide = message.loading(`Uploading ${list.length} file${list.length > 1 ? 's' : ''}…`, 0);
    try {
      const saved = await api.upload(list, attachTo ? { attachedTo: attachTo } : {});
      saved.forEach((f) => {
        const url = fileUrl(f.url);
        if (/^image\//.test(f.mime || '')) ed.chain().focus().setImage({ src: url, alt: f.title }).run();
        else if (/^audio\//.test(f.mime || '')) ed.chain().focus().insertContent({ type: 'audio', attrs: { src: url, title: f.title } }).run();
        else ed.chain().focus().insertContent([{ type: 'fileChip', attrs: { href: url, name: f.title, mime: f.mime } }, { type: 'text', text: ' ' }]).run();
      });
    } catch (e) { message.error(e.message); }
    hide();
  };
  const editor = useEditor({
    editable,
    extensions: [
      StarterKit.configure({ link: { openOnClick: !editable, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noreferrer' } } }),
      TextStyle, Color, FontSize, BackgroundColor,
      Highlight.configure({ multicolor: true }),
      Table.configure({ resizable: true }), TableRow, TableHeader, TableCell,
      TaskList, TaskItem.configure({ nested: true }),
      Image.configure({ allowBase64: false, HTMLAttributes: { class: 'stx-img' } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder }),
      CharacterCount,
      Audio, FileChip,
    ],
    content: html || '',
    editorProps: {
      handlePaste: (view, event) => {
        const files = [...((event.clipboardData && event.clipboardData.files) || [])];
        if (files.length && editable) { uploadAndInsert(files, editorRef.current); return true; }
        return false;
      },
      handleDrop: (view, event, slice, moved) => {
        const files = [...((event.dataTransfer && event.dataTransfer.files) || [])];
        if (!moved && files.length && editable) { event.preventDefault(); uploadAndInsert(files, editorRef.current); return true; }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const h = ed.getHTML();
      // setEditable / focus can emit an update with nothing changed — not an edit
      if (h === lastHtml.current || (!lastHtml.current && h === '<p></p>')) return;
      lastHtml.current = h;
      onChange && onChange(h, ed.getText());
    },
  });
  const editorRef = useRef(null);
  editorRef.current = editor;
  useEffect(() => { if (editor && onEditor) onEditor(editor); }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (editor) editor.setEditable(editable, false); }, [editor, editable]);
  // new document / reload from someone else
  useEffect(() => {
    if (editor && html !== lastHtml.current) {
      lastHtml.current = html;
      editor.commands.setContent(html || '', { emitUpdate: false });
    }
  }, [editor, html]);

  const pick = (accept) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.multiple = true;
    if (accept) i.accept = accept;
    i.onchange = () => uploadAndInsert(i.files, editor);
    i.click();
  };
  const voice = async () => {
    if (rec) { recRef.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      const started = Date.now();
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const secs = Math.round((Date.now() - started) / 1000);
        const type = mr.mimeType || 'audio/webm';
        const file = new File([new Blob(chunks, { type })], `Voice note ${new Date().toLocaleString()} (${secs}s).${/ogg/.test(type) ? 'ogg' : 'webm'}`, { type: type.split(';')[0] });
        await uploadAndInsert([file], editor);
      };
      recRef.current = mr;
      mr.start();
      setRec(started);
    } catch (e) { message.error('Microphone not allowed in this browser.'); }
  };
  const setLink = () => {
    const prev = editor.getAttributes('link').href || '';
    let val = prev;
    const ok = () => { if (!val) editor.chain().focus().unsetLink().run(); else editor.chain().focus().extendMarkRange('link').setLink({ href: /^https?:|^mailto:/i.test(val) ? val : `https://${val}` }).run(); };
    import('antd').then(({ Modal }) => Modal.confirm({ title: 'Link', content: <Input defaultValue={prev} placeholder="https://…" onChange={(e) => { val = e.target.value; }} />, onOk: ok, okText: 'Apply' }));
  };
  if (!editor) return <div className="stx-shimmer tall" />;
  const e = editor;
  const heading = e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p';
  const tools = (
    <>
      <TB title="Undo (Ctrl+Z)" icon={<UndoOutlined />} onClick={() => e.chain().focus().undo().run()} disabled={!e.can().undo()} />
      <TB title="Redo (Ctrl+Y)" icon={<RedoOutlined />} onClick={() => e.chain().focus().redo().run()} disabled={!e.can().redo()} />
      <span className="stx-sep" />
      <Dropdown trigger={['click']} menu={{ selectedKeys: [heading], items: [{ key: 'p', label: 'Normal text' }, { key: 'h1', label: <b style={{ fontSize: 20 }}>Heading 1</b> }, { key: 'h2', label: <b style={{ fontSize: 17 }}>Heading 2</b> }, { key: 'h3', label: <b>Heading 3</b> }], onClick: ({ key }) => (key === 'p' ? e.chain().focus().setParagraph().run() : e.chain().focus().toggleHeading({ level: Number(key[1]) }).run()) }}>
        <button type="button" className="stx-tb wide" onMouseDown={(x) => x.preventDefault()}>{heading === 'p' ? 'Normal' : heading.toUpperCase()} ▾</button>
      </Dropdown>
      <Dropdown trigger={['click']} menu={{ items: SIZES.map((s) => ({ key: s, label: <span style={{ fontSize: s }}>{s}</span> })).concat([{ key: 'x', label: 'Default size' }]), onClick: ({ key }) => (key === 'x' ? e.chain().focus().unsetFontSize().run() : e.chain().focus().setFontSize(key).run()) }}>
        <span><TB title="Font size" icon={<FontSizeOutlined />} /></span>
      </Dropdown>
      <TB title="Bold (Ctrl+B)" icon={<BoldOutlined />} active={e.isActive('bold')} onClick={() => e.chain().focus().toggleBold().run()} />
      <TB title="Italic (Ctrl+I)" icon={<ItalicOutlined />} active={e.isActive('italic')} onClick={() => e.chain().focus().toggleItalic().run()} />
      <TB title="Underline (Ctrl+U)" icon={<UnderlineOutlined />} active={e.isActive('underline')} onClick={() => e.chain().focus().toggleUnderline().run()} />
      <TB title="Strike" icon={<StrikethroughOutlined />} active={e.isActive('strike')} onClick={() => e.chain().focus().toggleStrike().run()} />
      <Popover trigger="click" content={<div className="stx-swatches">{COLORS.map((c) => <button key={c} type="button" style={{ background: c }} onClick={() => e.chain().focus().setColor(c).run()} />)}<button type="button" className="none" onClick={() => e.chain().focus().unsetColor().run()}><StopOutlined /></button></div>}>
        <span><TB title="Text color" icon={<FontColorsOutlined style={{ color: e.getAttributes('textStyle').color }} />} /></span>
      </Popover>
      <Popover trigger="click" content={<div className="stx-swatches">{MARKS.map((c) => <button key={c} type="button" style={{ background: c }} onClick={() => e.chain().focus().toggleHighlight({ color: c }).run()} />)}<button type="button" className="none" onClick={() => e.chain().focus().unsetHighlight().run()}><StopOutlined /></button></div>}>
        <span><TB title="Highlight" icon={<HighlightOutlined />} active={e.isActive('highlight')} /></span>
      </Popover>
      <span className="stx-sep" />
      <TB title="Align left" icon={<AlignLeftOutlined />} active={e.isActive({ textAlign: 'left' })} onClick={() => e.chain().focus().setTextAlign('left').run()} />
      <TB title="Center" icon={<AlignCenterOutlined />} active={e.isActive({ textAlign: 'center' })} onClick={() => e.chain().focus().setTextAlign('center').run()} />
      <TB title="Align right" icon={<AlignRightOutlined />} active={e.isActive({ textAlign: 'right' })} onClick={() => e.chain().focus().setTextAlign('right').run()} />
      <span className="stx-sep" />
      <TB title="Bullet list" icon={<UnorderedListOutlined />} active={e.isActive('bulletList')} onClick={() => e.chain().focus().toggleBulletList().run()} />
      <TB title="Numbered list" icon={<OrderedListOutlined />} active={e.isActive('orderedList')} onClick={() => e.chain().focus().toggleOrderedList().run()} />
      <TB title="Checklist" icon={<CheckSquareOutlined />} active={e.isActive('taskList')} onClick={() => e.chain().focus().toggleTaskList().run()} />
      <TB title="Code block" icon={<CodeOutlined />} active={e.isActive('codeBlock')} onClick={() => e.chain().focus().toggleCodeBlock().run()} />
      <TB title="Divider" icon={<MinusOutlined />} onClick={() => e.chain().focus().setHorizontalRule().run()} />
      <Dropdown trigger={['click']} menu={{ items: [
        { key: 'ins', label: 'Insert table 3 × 3' }, { key: 'row', label: 'Add row below', disabled: !e.isActive('table') }, { key: 'col', label: 'Add column right', disabled: !e.isActive('table') },
        { key: 'drow', label: 'Delete row', disabled: !e.isActive('table') }, { key: 'dcol', label: 'Delete column', disabled: !e.isActive('table') }, { key: 'merge', label: 'Merge / split cells', disabled: !e.isActive('table') }, { key: 'del', label: 'Delete table', danger: true, disabled: !e.isActive('table') },
      ], onClick: ({ key }) => {
        const c = e.chain().focus();
        ({ ins: () => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }), row: () => c.addRowAfter(), col: () => c.addColumnAfter(), drow: () => c.deleteRow(), dcol: () => c.deleteColumn(), merge: () => c.mergeOrSplit(), del: () => c.deleteTable() })[key]().run();
      } }}>
        <span><TB title="Table" icon={<TableOutlined />} active={e.isActive('table')} /></span>
      </Dropdown>
      <span className="stx-sep" />
      <TB title="Link" icon={<LinkOutlined />} active={e.isActive('link')} onClick={setLink} />
      <TB title="Image (or paste a screenshot)" icon={<PictureOutlined />} onClick={() => pick('image/*')} />
      <TB title="Attach file / PDF" icon={<PaperClipOutlined />} onClick={() => pick('')} />
      <TB title={rec ? 'Stop recording' : 'Record a voice note'} icon={<AudioOutlined />} active={!!rec} danger={!!rec} onClick={voice}>{rec ? <RecTime since={rec} /> : null}</TB>
    </>
  );
  return (
    <div className={`stx-rich${compact ? ' compact' : ''}${editable ? '' : ' ro'}`}>
      {editable && <div className="stx-rich-bar">{tools}</div>}
      {editable && (
        <BubbleMenu editor={e} className="stx-bubble" shouldShow={({ editor: ed, state }) => ed.isEditable && !state.selection.empty && !ed.isActive('image')}>
          <TB title="Bold" icon={<BoldOutlined />} active={e.isActive('bold')} onClick={() => e.chain().focus().toggleBold().run()} />
          <TB title="Italic" icon={<ItalicOutlined />} active={e.isActive('italic')} onClick={() => e.chain().focus().toggleItalic().run()} />
          <TB title="Underline" icon={<UnderlineOutlined />} active={e.isActive('underline')} onClick={() => e.chain().focus().toggleUnderline().run()} />
          <TB title="Highlight" icon={<HighlightOutlined />} active={e.isActive('highlight')} onClick={() => e.chain().focus().toggleHighlight({ color: '#fef08a' }).run()} />
          <TB title="Link" icon={<LinkOutlined />} active={e.isActive('link')} onClick={setLink} />
          <TB title="Heading" icon={<b style={{ fontSize: 12 }}>H2</b>} active={e.isActive('heading', { level: 2 })} onClick={() => e.chain().focus().toggleHeading({ level: 2 }).run()} />
        </BubbleMenu>
      )}
      {editable && !compact && (
        <DragHandle editor={e}>
          <Tooltip title="Drag to move this block"><span className="stx-drag"><HolderOutlined /></span></Tooltip>
        </DragHandle>
      )}
      <EditorContent editor={e} className="stx-rich-body" />
      {!compact && <div className="stx-rich-foot">{e.storage.characterCount.words()} words · {e.storage.characterCount.characters()} characters</div>}
    </div>
  );
}

function RecTime({ since }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);
  const s = Math.round((Date.now() - since) / 1000);
  return <em className="rec">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</em>;
}
export { Button };
