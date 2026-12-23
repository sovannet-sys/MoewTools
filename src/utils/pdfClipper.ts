import { PDFDocument } from 'pdf-lib';

export interface ParsedPageRangeResult {
  pages: number[];
  error: string | null;
  summary: string;
}

export interface ClipPdfResult {
  clippedBytes: Uint8Array;
  pageCount: number;
  originalSize: number;
  clippedSize: number;
}

export interface ClipPdfOptions {
  onProgress?: (percent: number, status: string) => void;
}

/**
 * Inspects a PDF buffer to retrieve its page count and verify it can be clipped.
 */
export async function inspectClipPdf(bytes: ArrayBuffer | Uint8Array): Promise<number> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error(
        'This PDF is password-protected. Please unlock it using the "Unlock PDF" tool first.'
      );
    }
    throw new Error('Could not read this PDF file. Please make sure it is a valid, uncorrupted PDF.');
  }

  const count = doc.getPageCount();
  if (count < 1) {
    throw new Error('This PDF document does not contain any pages.');
  }
  return count;
}

/**
 * Formats an ordered list of 1-based page numbers into a compact summary string
 * (e.g. [1,2,3,5,8,9] -> "1-3, 5, 8-9").
 */
export function formatPageSummary(pages: number[]): string {
  if (pages.length === 0) return '';
  const ranges: string[] = [];
  let start = pages[0];
  let end = pages[0];

  for (let i = 1; i < pages.length; i++) {
    const curr = pages[i];
    if (curr === end + 1) {
      end = curr;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = curr;
      end = curr;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges.join(', ');
}

/**
 * Parses a human-friendly page range string (e.g. "1-5", "2, 4, 7-10") into
 * validated, deduplicated 1-based page numbers within [1, totalPages].
 */
export function parsePageRanges(rawInput: string, totalPages: number): ParsedPageRangeResult {
  const normalized = rawInput.replace(/[–—]/g, '-').trim();
  if (!normalized) {
    return {
      pages: [],
      error: null,
      summary: '',
    };
  }

  if (totalPages < 1) {
    return {
      pages: [],
      error: 'Upload a PDF file before specifying a page range.',
      summary: '',
    };
  }

  const segments = normalized.split(',');
  const result: number[] = [];
  const seen = new Set<number>();

  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) {
      return {
        pages: [],
        error: 'Remove extra commas in your page range (example: 1-3, 5).',
        summary: '',
      };
    }

    if (seg.includes('-')) {
      const parts = seg.split('-').map((p) => p.trim());
      if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
        return {
          pages: [],
          error: `Invalid range "${seg}". Use a format like 2-5 or 1-3, 7.`,
          summary: '',
        };
      }

      const start = parseInt(parts[0], 10);
      const end = parseInt(parts[1], 10);

      if (start < 1 || end < 1) {
        return {
          pages: [],
          error: `Page numbers must start at 1 (found "${seg}").`,
          summary: '',
        };
      }
      if (start > end) {
        return {
          pages: [],
          error: `Invalid range "${seg}": start page (${start}) cannot be greater than end page (${end}).`,
          summary: '',
        };
      }
      if (end > totalPages) {
        return {
          pages: [],
          error: `Page ${end} exceeds this document's ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}.`,
          summary: '',
        };
      }

      for (let p = start; p <= end; p++) {
        if (!seen.has(p)) {
          seen.add(p);
          result.push(p);
        }
      }
    } else {
      if (!/^\d+$/.test(seg)) {
        return {
          pages: [],
          error: `Invalid page "${seg}". Enter numbers or ranges separated by commas (example: 1-3, 5).`,
          summary: '',
        };
      }

      const pageNum = parseInt(seg, 10);
      if (pageNum < 1) {
        return {
          pages: [],
          error: 'Page numbers must be 1 or greater.',
          summary: '',
        };
      }
      if (pageNum > totalPages) {
        return {
          pages: [],
          error: `Page ${pageNum} exceeds this document's ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}.`,
          summary: '',
        };
      }

      if (!seen.has(pageNum)) {
        seen.add(pageNum);
        result.push(pageNum);
      }
    }
  }

  return {
    pages: result,
    error: null,
    summary: formatPageSummary(result),
  };
}

/**
 * Sanitizes a user-provided output name and guarantees a single `.pdf` extension.
 * Returns an empty string if the user has not provided a non-empty file name.
 */
export function sanitizeClipFileName(rawName: string): string {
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

/**
 * Extracts the requested 1-based pages from a PDF into a new standalone PDF buffer.
 * Preserves 100% original vector text, embedded images, and page dimensions.
 */
export async function clipPdfPages(
  bytes: ArrayBuffer | Uint8Array,
  oneBasedPages: number[],
  options?: ClipPdfOptions
): Promise<ClipPdfResult> {
  if (!oneBasedPages || oneBasedPages.length === 0) {
    throw new Error('Please enter at least one valid page to clip.');
  }

  const originalSize = bytes.byteLength || (bytes as Uint8Array).length;
  options?.onProgress?.(10, 'Loading original PDF document...');

  let srcDoc: PDFDocument;
  try {
    srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error(
        'This PDF is password-protected. Please unlock it using the "Unlock PDF" tool first.'
      );
    }
    throw new Error(`Failed to open PDF: ${msg}`);
  }

  const totalPages = srcDoc.getPageCount();
  const zeroBasedIndices = oneBasedPages.map((p) => {
    if (p < 1 || p > totalPages) {
      throw new Error(`Page ${p} is out of bounds (1-${totalPages}).`);
    }
    return p - 1;
  });

  options?.onProgress?.(35, `Creating new PDF with ${zeroBasedIndices.length} selected page(s)...`);
  const clippedDoc = await PDFDocument.create();

  // Copy in chunks so progress updates smoothly for large ranges
  const chunkSize = 25;
  for (let i = 0; i < zeroBasedIndices.length; i += chunkSize) {
    const chunk = zeroBasedIndices.slice(i, i + chunkSize);
    const copiedPages = await clippedDoc.copyPages(srcDoc, chunk);
    for (const page of copiedPages) {
      clippedDoc.addPage(page);
    }

    const copiedCount = Math.min(i + chunk.length, zeroBasedIndices.length);
    const pct = 35 + Math.round((copiedCount / zeroBasedIndices.length) * 50);
    options?.onProgress?.(pct, `Extracted ${copiedCount} of ${zeroBasedIndices.length} page(s)...`);
  }

  options?.onProgress?.(90, 'Saving new PDF document...');
  const clippedBytes = await clippedDoc.save({ useObjectStreams: true });
  options?.onProgress?.(100, 'ClipPDF completed!');

  return {
    clippedBytes,
    pageCount: zeroBasedIndices.length,
    originalSize,
    clippedSize: clippedBytes.length,
  };
}
