/// <reference lib="dom" />
/**
 * Web app only: a statement's HTML made into a real PDF file in the browser, with no print dialog.
 * The page is laid out in a hidden frame (to know its height and where rows start), drawn as an
 * SVG image whose <foreignObject> holds the same HTML, then painted onto canvases one A4 page at a
 * time, twice the CSS size for sharp text, on white. Each page becomes a JPEG, and the JPEGs a PDF
 * (@vamar/shared/pdf). The browser shapes the Arabic itself, with the font embedded in the HTML as
 * a data: address: an SVG image may not load any file of its own.
 *
 * Some browsers (Safari, at times) mark a canvas that drew an SVG holding HTML as "tainted" and
 * refuse to give its pixels (a SecurityError); the caller then falls back to printing.
 */
import { a4PageHeightPx, jpegPagesToPdf, type PdfPageImage } from '@vamar/shared/pdf';
import { pageSlices, type PageSlice } from './pdf-pages';

/** A4 at 96 CSS pixels to the inch: the page width the statement is laid out at. */
export const PDF_PAGE_WIDTH_PX = 794;
/** Canvas pixels per CSS pixel: sharp text on paper and on a phone's screen. */
export const PDF_SCALE = 2;
/** White space kept at the bottom of every page, and at the top of every page after the first. */
export const PDF_MARGIN_PX = 28;
const JPEG_QUALITY = 0.9;
/** The longest the frame may take to lay the statement out before it counts as a failure. */
const LAYOUT_TIMEOUT_MS = 10_000;

/**
 * Elements a page may start with, so no line is split between two pages. Not a table's first row,
 * nor the table itself: its heading and column titles stay on the page of its first row.
 */
const BREAK_BEFORE =
  'h1, h2, h3, p, li, .tiles, .hero, .note, .foot, tbody tr:not(:first-child), body > div';

/** Whether this browser has what a PDF needs; checked during the tap, before anything is awaited. */
export function canDrawPdf(): boolean {
  if (
    typeof document === 'undefined' ||
    typeof XMLSerializer === 'undefined' ||
    typeof Image === 'undefined'
  )
    return false;
  try {
    const canvas = document.createElement('canvas');
    return typeof canvas.toBlob === 'function' && canvas.getContext('2d') !== null;
  } catch {
    return false;
  }
}

let fontCache: Promise<string> | null = null;

/** The web app's Almarai as a CSS `src` value with the font inside it (a data: address). */
export function embeddedFontSrc(url = '/fonts/Almarai-Regular.woff2'): Promise<string> {
  fontCache ??= (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`font ${String(res.status)}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `url(data:font/woff2;base64,${btoa(binary)}) format('woff2')`;
  })().catch((e: unknown) => {
    fontCache = null;
    throw e;
  });
  return fontCache;
}

/** The HTML laid out at A4 width in a frame nobody sees; removed by the caller. */
async function layoutFrame(html: string): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${String(PDF_PAGE_WIDTH_PX)}px;height:600px;border:0;visibility:hidden;pointer-events:none`;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('statement layout timed out'));
    }, LAYOUT_TIMEOUT_MS);
    frame.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
  const doc = frame.contentDocument;
  if (!doc) throw new Error('statement frame has no document');
  // The embedded font, before anything is measured.
  await doc.fonts.ready;
  return frame;
}

/** Tops of rows and blocks, in CSS pixels from the top of the document. */
function breakPoints(doc: Document): number[] {
  const scrollY = doc.defaultView?.scrollY ?? 0;
  return Array.from(doc.body.querySelectorAll(BREAK_BEFORE)).map(
    (el) => el.getBoundingClientRect().top + scrollY,
  );
}

/** The laid-out document as an SVG image, twice its CSS size. */
function svgImage(doc: Document, heightPx: number): Promise<HTMLImageElement> {
  const markup = new XMLSerializer().serializeToString(doc.documentElement);
  const w = PDF_PAGE_WIDTH_PX;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(w * PDF_SCALE)}" height="${String(heightPx * PDF_SCALE)}" viewBox="0 0 ${String(w)} ${String(heightPx)}">` +
    `<foreignObject x="0" y="0" width="${String(w)}" height="${String(heightPx)}">${markup}</foreignObject></svg>`;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('statement image did not load'));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function jpegOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // A tainted canvas throws a SecurityError here, synchronously: it rejects this promise.
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('the page could not be encoded'));
          return;
        }
        void blob.arrayBuffer().then((b) => {
          resolve(new Uint8Array(b));
        }, reject);
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

async function drawPage(img: HTMLImageElement, slice: PageSlice): Promise<PdfPageImage> {
  const s = PDF_SCALE;
  const canvas = document.createElement('canvas');
  canvas.width = PDF_PAGE_WIDTH_PX * s;
  canvas.height = Math.ceil((slice.padTop + slice.height) * s);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    img,
    0,
    slice.top * s,
    canvas.width,
    slice.height * s,
    0,
    slice.padTop * s,
    canvas.width,
    slice.height * s,
  );
  return { jpeg: await jpegOf(canvas), widthPx: canvas.width, heightPx: canvas.height };
}

/** The statement's HTML (with its font embedded) as PDF bytes, one A4 page after another. */
export async function htmlToPdf(html: string): Promise<Uint8Array> {
  const frame = await layoutFrame(html);
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('statement frame has no document');
    const height = Math.ceil(doc.documentElement.scrollHeight);
    const slices = pageSlices(
      height,
      a4PageHeightPx(PDF_PAGE_WIDTH_PX),
      breakPoints(doc),
      PDF_MARGIN_PX,
    );
    const img = await svgImage(doc, height);
    const pages: PdfPageImage[] = [];
    for (const slice of slices) pages.push(await drawPage(img, slice));
    return jpegPagesToPdf(pages);
  } finally {
    frame.remove();
  }
}

function isIos(): boolean {
  // An older browser may lack maxTouchPoints: read as possibly missing.
  const nav = navigator as Omit<Navigator, 'maxTouchPoints'> & { maxTouchPoints?: number };
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent) ||
    // iPadOS asks for desktop pages and says it is a Mac, one with a touch screen.
    (nav.userAgent.includes('Macintosh') && (nav.maxTouchPoints ?? 0) > 1)
  );
}

/** How long the file's blob address stays valid: long enough for the download to start. */
const REVOKE_AFTER_MS = 60_000;

/**
 * The PDF handed to the owner: on an iPhone or iPad the share sheet ("Save to Files", Mail,
 * WhatsApp) when Safari offers it, else a download under its name.
 */
export async function savePdf(bytes: Uint8Array, fileName: string): Promise<void> {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
  if (isIos() && typeof File === 'function' && typeof navigator.share === 'function') {
    const file = new File([blob], fileName, { type: 'application/pdf' });
    // canShare came after share (Safari 14 has only share): without it, files are not offered.
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        // Closed by the owner: nothing more to do. Refused (the tap is too long ago): download.
        if ((e as { name?: unknown } | null)?.name === 'AbortError') return;
      }
    }
  }
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(href);
  }, REVOKE_AFTER_MS);
}
