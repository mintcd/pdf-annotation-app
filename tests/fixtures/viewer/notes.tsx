import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import AnnotationSidebar from '../../../components/AnnotationSidebar.tsx';
import type { PdfAnnotationRecord } from '../../../core/domain/records.ts';

const initial: PdfAnnotationRecord = {
  id: 'note-1',
  documentId: 'notes-fixture',
  pageIndex: 0,
  text: 'Selected text',
  comment: 'Original note',
  color: '#87ceeb',
  createdAt: '2026-10-18T12:00:00.000Z',
  updatedAt: '2026-10-18T12:00:00.000Z',
  position: JSON.stringify({
    version: 1,
    kind: 'pdf-highlight',
    pageIndex: 0,
    rect: { origin: { x: 0, y: 0 }, size: { width: 10, height: 10 } },
    segmentRects: [],
  }),
};
const saves: string[] = [];

function NotesHarness() {
  const [annotation, setAnnotation] = useState(initial);
  useEffect(() => {
    window.notesHarness = {
      replace: (comment) => setAnnotation((current) => ({ ...current, comment })),
      saves: () => [...saves],
    };
  }, []);
  return (
    <>
      <button type="button" style={{ position: 'fixed', top: 8, left: 8, zIndex: 10001 }}>
        Outside editor
      </button>
      <AnnotationSidebar
        annotations={[annotation]}
        highlightColors={[]}
        selectedId={annotation.id}
        onClose={() => undefined}
        onSelect={() => undefined}
        onColorChange={async () => undefined}
        onDelete={async () => undefined}
        onCommentChange={async (_row, comment) => {
          saves.push(comment);
          setAnnotation((current) => ({ ...current, comment }));
        }}
      />
    </>
  );
}

declare global {
  interface Window {
    notesHarness: { replace: (comment: string) => void; saves: () => string[] };
  }
}
createRoot(document.getElementById('root')!).render(<NotesHarness />);
