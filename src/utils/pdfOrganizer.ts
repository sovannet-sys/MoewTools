import { PDFDocument, degrees } from 'pdf-lib';

export interface OrganizedPageItem {
  /** Stable unique ID for React keys and drag-and-drop */
  id: string;
  /** 0-based index in the original uploaded PDF */
  originalPageIndex: number;
  /** Original 1-based page number for display */
  originalPageNumber: number;
  /** Native rotation baked into the source PDF page (0, 90, 180, 270) */
  originalRotation: number;
  /** User-applied clockwise rotation delta in degrees (0, 90, 180, 270) */
  rotationDelta: number;
  /** JPEG thumbnail data URL rendered at original orientation */
  thumbnailUrl: string;
  /** Aspect ratio (width / height) of the unrotated page thumbnail */
  width: number;
  height: number;
}

export interface OrganizeOperation {
  originalPageIndex: number;
  rotationDelta: number;
}

export interface OrganizePdfResult {
  pdfBytes: Uint8Array;
  pageCount: number;
  originalSize: number;
  outputSize: number;
}

export interface OrganizeProgressCallback {
  onProgress?: (percent: number, status: string) => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getPdfJsLib(): Promise<any> {
  if (typeof window !== 'undefined' && (window as unknown as { pdfjsLib?: unknown }).pdfjsLib) {
    return (window as unknown as { pdfjsLib: unknown }).pdfjsLib;
  }

  try {
    const pdfjs = await import('pdfjs-dist');
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    return pdfjs;
  } catch (err) {
    throw new Error(
      `PDF preview engine failed to initialize: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export function normalizeRotation(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Loads a PDF and renders lightweight JPEG thumbnails for every page so users can
 * visually drag-and-drop reorder and rotate pages.
 */
export async function loadPdfPageThumbnails(
  fileBytes: ArrayBuffer | Uint8Array,
  options?: OrganizeProgressCallback
): Promise<OrganizedPageItem[]> {
  const pdfjs = await getPdfJsLib();
  options?.onProgress?.(5, 'Reading PDF document...');

  const dataCopy = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);

  // Inspect page rotations cleanly with pdf-lib in parallel/first
  let sourceRotations: number[] = [];
  try {
    const libDoc = await PDFDocument.load(dataCopy.slice(0), { ignoreEncryption: true });
    sourceRotations = libDoc.getPages().map((p) => normalizeRotation(p.getRotation().angle));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error(
        'This PDF is password-protected. Please unlock it using the "Unlock PDF" tool first.'
      );
    }
    throw new Error('Could not read this PDF file. Please make sure it is a valid, uncorrupted PDF.');
  }

  const loadingTask = pdfjs.getDocument({
    data: dataCopy.slice(0),
    cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
    cMapPacked: true,
  });

  let pdfDoc;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('password') || msg.toLowerCase().includes('encrypted')) {
      throw new Error(
        'This PDF is password-protected. Please unlock it using the "Unlock PDF" tool first.'
      );
    }
    throw new Error(`Failed to render PDF previews: ${msg}`);
  }

  const numPages: number = pdfDoc.numPages;
  if (numPages < 1) {
    throw new Error('This PDF document does not contain any pages.');
  }

  const items: OrganizedPageItem[] = [];
  const TARGET_WIDTH = 280;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const pct = Math.min(10 + Math.round((pageNum / numPages) * 85), 95);
    options?.onProgress?.(pct, `Rendering preview ${pageNum} of ${numPages}...`);

    const page = await pdfDoc.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.max(0.2, Math.min(TARGET_WIDTH / baseViewport.width, 1.5));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');

    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
    }

    const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.82);

    items.push({
      id: `page-${pageNum}-${Math.random().toString(36).slice(2, 7)}`,
      originalPageIndex: pageNum - 1,
      originalPageNumber: pageNum,
      originalRotation: sourceRotations[pageNum - 1] ?? 0,
      rotationDelta: 0,
      thumbnailUrl,
      width: canvas.width,
      height: canvas.height,
    });
  }

  options?.onProgress?.(100, 'Ready to organize!');
  return items;
}

/**
 * Exports a new PDF with pages placed in the requested order and rotated losslessly
 * by each page's clockwise rotationDelta (preserving vector text and image quality).
 */
export async function exportOrganizedPdf(
  fileBytes: ArrayBuffer | Uint8Array,
  operations: OrganizeOperation[],
  options?: OrganizeProgressCallback
): Promise<OrganizePdfResult> {
  if (!operations || operations.length === 0) {
    throw new Error('There are no pages to save.');
  }

  const originalSize = fileBytes.byteLength || (fileBytes as Uint8Array).length;
  options?.onProgress?.(10, 'Loading original PDF document...');

  let srcDoc: PDFDocument;
  try {
    srcDoc = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error(
        'This PDF is password-protected. Please unlock it using the "Unlock PDF" tool first.'
      );
    }
    throw new Error(`Failed to open PDF: ${msg}`);
  }

  const totalSrcPages = srcDoc.getPageCount();
  const outDoc = await PDFDocument.create();

  options?.onProgress?.(30, `Applying order & rotation to ${operations.length} page(s)...`);

  // Copy all requested pages in the exact target order
  const indices = operations.map((op) => {
    if (op.originalPageIndex < 0 || op.originalPageIndex >= totalSrcPages) {
      throw new Error(`Page index ${op.originalPageIndex + 1} is out of bounds.`);
    }
    return op.originalPageIndex;
  });

  const copiedPages = await outDoc.copyPages(srcDoc, indices);

  for (let i = 0; i < copiedPages.length; i++) {
    const page = copiedPages[i];
    const delta = normalizeRotation(operations[i].rotationDelta);
    if (delta !== 0) {
      const currentAngle = page.getRotation().angle;
      const finalAngle = normalizeRotation(currentAngle + delta);
      page.setRotation(degrees(finalAngle));
    }
    outDoc.addPage(page);

    if (i % 10 === 0 || i === copiedPages.length - 1) {
      const pct = 30 + Math.round(((i + 1) / copiedPages.length) * 58);
      options?.onProgress?.(pct, `Organizing page ${i + 1} of ${copiedPages.length}...`);
    }
  }

  options?.onProgress?.(92, 'Saving organized PDF...');
  const pdfBytes = await outDoc.save({ useObjectStreams: true });
  options?.onProgress?.(100, 'PDF organized successfully!');

  return {
    pdfBytes,
    pageCount: operations.length,
    originalSize,
    outputSize: pdfBytes.length,
  };
}

/**
 * Sanitizes a user-provided output name and guarantees a single `.pdf` extension.
 */
export function sanitizeOrganizedFileName(rawName: string): string {
  const withoutExt = rawName.trim().replace(/\.pdf$/i, '').trim();
  const cleaned = withoutExt
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim();

  if (!cleaned) {
    return '';
  }

  return `${cleaned}.pdf`;
}
