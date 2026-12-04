import { useEffect, useRef } from 'react';
import Quill from 'quill';
import DOMPurify from 'dompurify';
import 'quill/dist/quill.snow.css';
export default function RichTextEditor({ initialValue, onChange }) {
  const host = useRef(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    const hostNode = host.current;
    if (!hostNode) return;
    const element = document.createElement('div');
    hostNode.append(element);
    const editor = new Quill(element, { theme: 'snow', placeholder: '用自己的话解释这个知识点…', modules: { toolbar: [[{ header: [1, 2, 3, false] }], ['bold', 'italic', 'underline', 'strike'], [{ list: 'ordered' }, { list: 'bullet' }], ['blockquote', 'code-block', 'link'], ['clean']] } });
    editor.clipboard.dangerouslyPasteHTML(DOMPurify.sanitize(initialValue || ''));
    editor.on('text-change', () => callback.current(editor.getText().trim() ? editor.getSemanticHTML() : ''));
    return () => { editor.off('text-change'); hostNode.replaceChildren(); };
  }, [initialValue]);
  return <div ref={host} className="rich-editor" />;
}
