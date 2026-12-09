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
};

export function CertificateTemplateCanvas({ source, fields, active, days, readOnly, onPosition }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const positionRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pdfWidth, setPdfWidth] = useState(0);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const dragging = useRef<Field | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (positionRef.current) observer.observe(positionRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!width || !ref.current) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    setError(false);
    setReady(false);
    void (async () => {
      if (source instanceof File && ['image/png', 'image/jpeg'].includes(source.type)) {
        const bitmap = await createImageBitmap(source);
        cleanup = () => bitmap.close();
        if (bitmap.width > 12000 || bitmap.height > 12000 || bitmap.width * bitmap.height > 40_000_000) {
          throw new Error('Image dimensions exceed the certificate template limit.');
        }
        if (cancelled || !ref.current) return;
        const canvas = ref.current;
        const logicalScale = 842 / Math.max(bitmap.width, bitmap.height);
        const logicalWidth = bitmap.width * logicalScale;
        const logicalHeight = bitmap.height * logicalScale;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(width * logicalHeight / logicalWidth * pixelRatio);
        setPdfWidth(logicalWidth);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        setReady(true);
        return;
      }
      const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const data = typeof source === 'string'
        ? Uint8Array.from(atob(source), value => value.charCodeAt(0))
        : await source.arrayBuffer();
      if (cancelled) return;
      const documentTask = pdfjs.getDocument({ data, isEvalSupported: false });
      cleanup = () => { void documentTask.destroy(); };
      const pdf = await documentTask.promise;
      if (pdf.numPages !== 1) throw new Error('Only one page is supported.');
      const page = await pdf.getPage(1);
      if (page.rotate !== 0) throw new Error('Use an unrotated PDF.');
      if (cancelled || !ref.current) return;
      const canvas = ref.current;
      const originalWidth = page.getViewport({ scale: 1 }).width;
      setPdfWidth(originalWidth);
      const viewport = page.getViewport({ scale: width * Math.min(window.devicePixelRatio || 1, 2) / originalWidth });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const render = page.render({ canvasContext: canvas.getContext('2d')!, viewport });
      cleanup = () => { render.cancel(); void documentTask.destroy(); };
      await render.promise;
      if (!cancelled) setReady(true);
    })().catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; cleanup?.(); };
  }, [source, width]);

  function position(field: Field, clientX: number, clientY: number) {
    const bounds = positionRef.current!.getBoundingClientRect();
    const clamp = (value: number) => Math.min(0.99, Math.max(0.01, value));
    onPosition(field, clamp((clientX - bounds.left) / bounds.width), clamp((clientY - bounds.top) / bounds.height));
  }

  return <div className="space-y-2">
    {error && <p role="alert" className="text-sm text-destructive">Use a valid PNG or JPG image within the supported dimensions.</p>}
    <div ref={positionRef} className="relative overflow-hidden rounded border bg-white">
      <canvas ref={ref} className={ready ? 'block h-auto w-full' : 'hidden'} aria-label="Certificate template preview" />
      {ready && <div className="absolute inset-0 touch-none" onPointerDown={event => {
        if (readOnly) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const element = (event.target as HTMLElement).closest<HTMLElement>('[data-field]');
        dragging.current = (element?.dataset.field as Field | undefined) ?? active;
        position(dragging.current, event.clientX, event.clientY);
      }} onPointerMove={event => {
        if (dragging.current) position(dragging.current, event.clientX, event.clientY);
      }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
        {(['nameField', 'daysField'] as const).map(key => {
          const field = fields[key];
          if (!field) return null;
          return <span key={key} data-field={key} className="absolute select-none whitespace-nowrap font-sans font-bold text-black outline outline-1 outline-primary/60"
            style={{ left: `${field.x * 100}%`, top: `${field.y * 100}%`, fontSize: field.size * width / pdfWidth,
              transform: `translate(${field.align === 'center' ? '-50%' : field.align === 'right' ? '-100%' : '0'}, -50%)` }}>
            {key === 'nameField' ? 'Sample Participant Name' : `Days attended: 1 of ${days}`}
          </span>;
        })}
      </div>}
    </div>
    {!ready && !error && <p role="status" className="text-sm text-muted-foreground">Loading certificate preview…</p>}
  </div>;
}
