/**
 * A report as a PDF file, drawn by the browser: the report's HTML goes into an SVG
 * <foreignObject>, the SVG is drawn as a picture into a canvas (twice the CSS size, on white), and
 * each A4 page becomes a JPEG in the PDF. The browser shapes the Arabic and lays out the tables
 * exactly as in the print view; no PDF or canvas library is needed. Loaded on demand by
 * ./export.ts, so it stays out of the reports page's own chunk.
 *
 * An SVG drawn as a picture cannot load anything, so the app's font goes inside it as data: URLs.
 * Pages end under a whole row or heading, measured on the same HTML laid out in the document. A
 * table too wide for the page is laid out wider and the whole report drawn smaller, never cut.
 */
import { a4PageHeightPx, jpegPagesToPdf, type PdfPageImage } from '@vamar/shared/pdf';

/** Width of the report in CSS pixels: A4 at 96 dpi. */
export const PAGE_WIDTH = 794;
/** Canvas pixels per CSS pixel. */
export const SCALE = 2;
/** White space around the report on every page, in CSS pixels (about 10 mm). */
export const MARGIN = 38;
const JPEG_QUALITY = 0.92;

/** The weights the report uses: regular text, bold headings and header cells. */
const FONTS = [
  { file: 'Almarai-Regular.woff2', weight: 400 },
  { file: 'Almarai-Bold.woff2', weight: 700 },
];

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // readAsDataURL always gives a string.
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Could not read the font'));
    };
    reader.readAsDataURL(blob);
  });
}

let fontFaces: Promise<string> | null = null;

/** @font-face rules with the app's own font files inlined; fetched once per visit. */
export function embeddedFonts(): Promise<string> {
  fontFaces ??= Promise.all(
    FONTS.map(async ({ file, weight }) => {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
      if (!res.ok) throw new Error(`Font ${file}: ${String(res.status)}`);
      const url = await dataUrl(new Blob([await res.blob()], { type: 'font/woff2' }));
      return `@font-face{font-family:Almarai;font-style:normal;font-weight:${String(weight)};src:url(${url}) format('woff2')}`;
    }),
  )
    .then((rules) => rules.join(''))
    .catch((e: unknown) => {
      // A failed download is tried again on the next export.
      fontFaces = null;
      throw e;
    });
  return fontFaces;
}

/**
 * The report's root element, `width` CSS pixels wide with its margins; the same markup for
 * measuring and for drawing.
 */
function reportRoot(
  css: string,
  body: string,
  dir: 'rtl' | 'ltr',
  width: number,
  fonts = '',
): string {
  const lang = dir === 'rtl' ? 'ar' : 'en';
  return (
    `<div xmlns="http://www.w3.org/1999/xhtml" class="report" dir="${dir}" lang="${lang}" ` +
    `style="box-sizing:border-box;width:${String(width)}px;padding:0 ${String(MARGIN)}px">` +
    `<style>${fonts}${css}</style>${body}</div>`
  );
}

export interface ReportLayout {
  /** The width it was laid out at, margins included. */
  width: number;
  height: number;
  /** Where a page may end. */
  breaks: number[];
  /** The width its content needs: more than `width` when a table does not fit. */
  contentWidth: number;
}

/**
 * The report's height and where a page may end (the bottom of each heading, subtitle and table
 * row), in CSS pixels from its top, laid out `width` pixels wide. Laid out off screen in a shadow
 * root, away from the app's styles, with the font the document already has.
 */
export function measureReport(
  css: string,
  body: string,
  dir: 'rtl' | 'ltr',
  width = PAGE_WIDTH,
): ReportLayout {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;top:0;left:-${String(width * 3)}px;width:${String(width)}px;visibility:hidden;pointer-events:none`;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>:host{all:initial}</style>${reportRoot(css, body, dir, width)}`;
  document.body.appendChild(host);
  try {
    const root = shadow.querySelector('.report');
    if (!root) throw new Error('Report not laid out');
    const box = root.getBoundingClientRect();
    const breaks = Array.from(root.querySelectorAll('h1, h2, p, tr'), (el) =>
      Math.ceil(el.getBoundingClientRect().bottom - box.top),
    );
    // A table keeps its columns' minimum width and spills past the margin (to the left in
    // Arabic) when the page is too narrow for them.
    const widest = Math.max(
      0,
      ...Array.from(root.querySelectorAll('table'), (el) => el.getBoundingClientRect().width),
    );
    return {
      width,
      height: Math.max(1, Math.ceil(box.height)),
      breaks,
      contentWidth: widest > width - 2 * MARGIN + 0.5 ? Math.ceil(widest) + 2 * MARGIN : width,
    };
  } finally {
    host.remove();
  }
}

/**
 * The layout to draw: at the page's width, or, when a table needs more room, as wide as the
 * table needs (it is then drawn smaller to fit the page).
 */
export function layoutReport(css: string, body: string, dir: 'rtl' | 'ltr'): ReportLayout {
  const first = measureReport(css, body, dir);
  if (first.contentWidth <= first.width) return first;
  const wider = measureReport(css, body, dir, first.contentWidth);
  return { ...wider, contentWidth: wider.width };
}

/**
 * Where each page starts and ends: as much as fits in `pageHeight`, ending under the last whole
 * row that fits. A single row taller than a page is cut at the page's end.
 */
export function pageSlices(
  height: number,
  breaks: readonly number[],
  pageHeight: number,
): [number, number][] {
  const sorted = [...new Set(breaks)].sort((a, b) => a - b);
  const slices: [number, number][] = [];
  let start = 0;
  while (start < height) {
    const limit = start + pageHeight;
    let end = height;
    if (height > limit) {
      const fit = sorted.filter((b) => b > start && b <= limit).at(-1);
      end = fit ?? limit;
    }
    slices.push([start, end]);
    start = end;
  }
  return slices;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('The report could not be drawn'));
    };
    img.src = src;
  });
}

function jpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // A canvas the browser marks unreadable throws a SecurityError here.
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No page picture'));
          return;
        }
        blob.arrayBuffer().then((b) => {
          resolve(new Uint8Array(b));
        }, reject);
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

/** A page picture's size in pixels: A4 at twice the CSS size of the page width. */
const PAGE_PX = PAGE_WIDTH * SCALE;
const PAGE_HEIGHT_PX = a4PageHeightPx(PAGE_PX);

/** One page of the report, as JPEG bytes at A4 proportions. */
async function drawPage(
  root: string,
  layout: ReportLayout,
  [start, end]: [number, number],
): Promise<PdfPageImage> {
  const widthPx = PAGE_PX;
  const heightPx = PAGE_HEIGHT_PX;
  const slice = end - start;
  const sliceHeightPx = Math.round((slice * PAGE_PX) / layout.width);
  // The whole report in a window onto this page's part, drawn at twice the size (or, for a
  // report laid out wider than the page, as much smaller as it needs) for sharp text.
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(widthPx)}" height="${String(sliceHeightPx)}" ` +
    `viewBox="0 ${String(start)} ${String(layout.width)} ${String(slice)}">` +
    `<foreignObject x="0" y="0" width="${String(layout.width)}" height="${String(layout.height)}">${root}</foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.drawImage(img, 0, MARGIN * SCALE, widthPx, sliceHeightPx);
  return { jpeg: await jpeg(canvas), widthPx, heightPx };
}

/** The PDF bytes of a report (`body` from reportBody, styled by `css`). */
export async function renderReportPdf(
  css: string,
  body: string,
  dir: 'rtl' | 'ltr',
): Promise<Uint8Array> {
  const fonts = await embeddedFonts();
  // The layout is measured with the font the drawing will use, both weights loaded.
  if (typeof document.fonts !== 'undefined') {
    await Promise.all(FONTS.map((f) => document.fonts.load(`${String(f.weight)} 13px Almarai`)));
  }
  const layout = layoutReport(css, body, dir);
  // The room on a page between the top and bottom margins, in the layout's pixels.
  const pageHeight = Math.floor(((PAGE_HEIGHT_PX - 2 * MARGIN * SCALE) * layout.width) / PAGE_PX);
  const root = reportRoot(css, body, dir, layout.width, fonts);
  const pages: PdfPageImage[] = [];
  // One page at a time: a long report never holds more than one page's canvas.
  for (const slice of pageSlices(layout.height, layout.breaks, pageHeight)) {
    pages.push(await drawPage(root, layout, slice));
  }
  return jpegPagesToPdf(pages);
}
