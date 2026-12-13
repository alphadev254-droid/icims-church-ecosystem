import { useEffect, useRef, useState } from 'react';
import type { CertificateField } from '@/services/event-certificates';

type Field = 'nameField' | 'daysField';
type Props = {
  source: File | string;
  fields: Record<Field, CertificateField | null>;
  active: Field;
  days: number;
  readOnly: boolean;
  onPosition: (field: Field, x: number, y: number) => void;
  onResize: (field: Field, width: number, size: number) => void;
  onFileReady: (file: File) => void;
};

type PointerAction = { field: Field; mode: 'move' | 'width' | 'height' | 'both'; x: number; y: number; width: number; size: number };

const MAX_PREVIEW_EDGE = 2400;

function availableFieldWidth(field: CertificateField) {
  return field.align === 'center' ? Math.min(field.x, 1 - field.x) * 2
    : field.align === 'right' ? field.x : 1 - field.x;
}

export function CertificateTemplateCanvas({ source, fields, active, days, readOnly, onPosition, onResize, onFileReady }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const positionRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pdfWidth, setPdfWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const pointerAction = useRef<PointerAction | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (positionRef.current) observer.observe(positionRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    setError(null);
    setReady(false);
    void (async () => {
      if (source instanceof File && !/\.pdf$/i.test(source.name)) {
        const bitmap = await createImageBitmap(source, { imageOrientation: 'none' });
        try {
          if (cancelled || !ref.current) return;
          if (bitmap.width > 12000 || bitmap.height > 12000 || bitmap.width * bitmap.height > 40_000_000) {
            setError('Choose a smaller image. The limit is 12,000 pixels per side and 40 megapixels total.');
            return;
          }
          const canvas = ref.current;
          const longestEdge = Math.max(bitmap.width, bitmap.height);
          const scale = Math.min(1, MAX_PREVIEW_EDGE / longestEdge);
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          setPdfWidth(842 * bitmap.width / longestEdge);
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          setReady(true);
          onFileReady(source);
          return;
        } finally {
          bitmap.close();
        }
      }
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const data = typeof source === 'string'
        ? Uint8Array.from(atob(source), value => value.charCodeAt(0))
        : await source.arrayBuffer();
      if (cancelled) return;
      const documentTask = pdfjs.getDocument({ data, isEvalSupported: false });
      cleanup = () => { void documentTask.destroy(); };
      const pdf = await documentTask.promise;
      if (cancelled) return;
      if (pdf.numPages !== 1) {
        setError('Export the certificate as a single-page PDF and select it again.');
        return;
      }
      const page = await pdf.getPage(1);
      if (cancelled || !ref.current) return;
      const original = page.getViewport({ scale: 1 });
      if (original.width < 1 || original.height < 1 || original.width > 2500 || original.height > 2500) {
        setError('Export the certificate as a PDF with a standard page size.');
        return;
      }
      const canvas = ref.current;
      setPdfWidth(original.width);
      // CSS sizes the preview. Scrollbar changes should only resize the overlays.
      const viewport = page.getViewport({ scale: MAX_PREVIEW_EDGE / Math.max(original.width, original.height) });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const render = page.render({ canvasContext: canvas.getContext('2d')!, viewport });
      cleanup = () => { render.cancel(); void documentTask.destroy(); };
      await render.promise;
      if (!cancelled) {
        setReady(true);
        if (source instanceof File) onFileReady(source);
      }
    })().catch(() => {
      if (cancelled) return;
      setError(typeof source === 'string'
        ? 'Could not display the saved template. You can download it or choose a replacement.'
        : /\.pdf$/i.test(source.name)
          ? 'Could not display this PDF. Choose an unlocked PDF or upload the design as an image.'
          : 'Could not display this image. Choose a valid PNG or JPG file.');
    });
    return () => { cancelled = true; cleanup?.(); };
  }, [source, onFileReady]);

  function position(field: Field, clientX: number, clientY: number, bounds = positionRef.current!.getBoundingClientRect()) {
    const clamp = (value: number) => Math.min(0.99, Math.max(0.01, value));
    onPosition(field, clamp((clientX - bounds.left) / bounds.width), clamp((clientY - bounds.top) / bounds.height));
  }

  function startPointer(event: React.PointerEvent<HTMLDivElement>) {
    if (readOnly) return;
    const fieldElement = (event.target as HTMLElement).closest<HTMLElement>('[data-field]');
    const fieldKey = (fieldElement?.dataset.field as Field | undefined) ?? active;
    const field = fields[fieldKey];
    if (!field) {
      position(fieldKey, event.clientX, event.clientY);
      return;
    }
    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-resize]')?.dataset.resize;
    const mode = handle === 'width' || handle === 'height' || handle === 'both' ? handle : 'move';
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerAction.current = { field: fieldKey, mode, x: event.clientX, y: event.clientY,
      width: field.width ?? availableFieldWidth(field), size: field.size };
    if (mode === 'move') position(fieldKey, event.clientX, event.clientY);
  }

  function movePointer(event: React.PointerEvent<HTMLDivElement>) {
    const action = pointerAction.current;
    if (!action) return;
    if (action.mode === 'move') {
      position(action.field, event.clientX, event.clientY);
      return;
    }
    const bounds = positionRef.current!.getBoundingClientRect();
    const dx = (event.clientX - action.x) / bounds.width;
    const dy = (event.clientY - action.y) * (pdfWidth / width);
    const field = fields[action.field]!;
    const maxWidth = Math.max(0.04, availableFieldWidth(field));
    const nextWidth = action.mode === 'height' ? action.width : Math.min(maxWidth, Math.max(0.04, action.width + dx));
    const nextSize = action.mode === 'width' ? action.size : Math.min(96, Math.max(8, Math.round(action.size + dy)));
    onResize(action.field, nextWidth, nextSize);
  }

  function stopPointer() { pointerAction.current = null; }

  return <div className="space-y-2">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div ref={positionRef} className="relative overflow-hidden rounded border bg-white">
      <canvas ref={ref} className={ready ? 'block h-auto w-full' : 'hidden'} aria-label="Certificate template preview" />
      {ready && <div className="absolute inset-0 touch-none" onPointerDown={startPointer}
        onPointerMove={movePointer} onPointerUp={stopPointer} onPointerCancel={stopPointer}>
        {(['nameField', 'daysField'] as const).map(key => {
          const field = fields[key];
          if (!field) return null;
          const fieldWidth = Math.min(field.width ?? availableFieldWidth(field), availableFieldWidth(field));
          return <div key={key} data-field={key} className="absolute box-border select-none border border-dashed border-primary bg-primary/5 font-sans font-bold leading-tight text-black"
            style={{ left: `${field.x * 100}%`, top: `${field.y * 100}%`, width: `${fieldWidth * 100}%`, minHeight: `${field.size * width / pdfWidth * 1.35}px`,
              fontSize: field.size * width / pdfWidth, textAlign: field.align,
              transform: `translate(${field.align === 'center' ? '-50%' : field.align === 'right' ? '-100%' : '0'}, -50%)` }}>
            <span className="block break-words px-1">{key === 'nameField' ? 'Sample Participant Name' : `Days attended: 1 of ${days}`}</span>
            {!readOnly && <>
              <span data-resize="width" title="Drag to resize width" aria-label="Resize field width" className="absolute -right-1.5 top-1/2 h-5 w-3 -translate-y-1/2 cursor-ew-resize rounded-sm border border-primary bg-background" />
              <span data-resize="height" title="Drag to resize text height" aria-label="Resize field height" className="absolute -bottom-1.5 left-1/2 h-3 w-5 -translate-x-1/2 cursor-ns-resize rounded-sm border border-primary bg-background" />
              <span data-resize="both" title="Drag to resize width and height" aria-label="Resize field width and height" className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-primary bg-background" />
            </>}
          </div>;
        })}
      </div>}
    </div>
    {!ready && !error && <p role="status" className="text-sm text-muted-foreground">Loading certificate preview…</p>}
  </div>;
}
