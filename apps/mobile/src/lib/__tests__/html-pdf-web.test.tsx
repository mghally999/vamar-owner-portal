/**
 * The web app's PDF maker (html-pdf.web.ts) against a stand-in page: the statement laid out in a
 * frame, drawn page by page onto canvases, the pages' JPEGs made into a PDF, and the file handed
 * over (shared on an iPhone, downloaded elsewhere). The real drawing is checked in Chromium.
 */
import {
  canDrawPdf,
  embeddedFontSrc,
  htmlToPdf,
  PDF_PAGE_WIDTH_PX,
  PDF_SCALE,
  savePdf,
} from '@/lib/html-pdf.web';

const g = globalThis as Record<string, unknown>;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);

interface FakeCanvas {
  width: number;
  height: number;
  ctx: { fillStyle: string; fillRect: jest.Mock; drawImage: jest.Mock };
  getContext: () => FakeCanvas['ctx'];
  toBlob: (cb: (b: Blob | null) => void, type: string, quality: number) => void;
}

/** A page whose statement is `height` CSS pixels tall, with a row every 30 px. */
function fakePage(height: number, toBlob?: FakeCanvas['toBlob']) {
  const canvases: FakeCanvas[] = [];
  const frames: { srcdoc: string; remove: jest.Mock }[] = [];
  const rows = Array.from({ length: Math.floor(height / 30) }, (_, i) => ({
    getBoundingClientRect: () => ({ top: 200 + i * 30 }),
  }));
  const frameDoc = {
    fonts: { ready: Promise.resolve() },
    documentElement: { scrollHeight: height },
    defaultView: { scrollY: 0 },
    body: { querySelectorAll: jest.fn(() => rows) },
  };
  const make = (tag: string) => {
    if (tag === 'canvas') {
      const ctx = { fillStyle: '', fillRect: jest.fn(), drawImage: jest.fn() };
      const canvas: FakeCanvas = {
        width: 0,
        height: 0,
        ctx,
        getContext: () => ctx,
        toBlob:
          toBlob ??
          ((cb, type) => {
            expect(type).toBe('image/jpeg');
            cb(new Blob([JPEG], { type: 'image/jpeg' }));
          }),
      };
      canvases.push(canvas);
      return canvas;
    }
    if (tag === 'iframe') {
      const frame = {
        srcdoc: '',
        style: { cssText: '' },
        tabIndex: 0,
        onload: null as (() => void) | null,
        setAttribute: jest.fn(),
        remove: jest.fn(),
        contentDocument: frameDoc,
      };
      frames.push(frame);
      return frame;
    }
    return { href: '', download: '', rel: '', click: jest.fn(), remove: jest.fn() };
  };
  const created: unknown[] = [];
  g.document = {
    createElement: jest.fn((tag: string) => {
      const el = make(tag);
      created.push(el);
      return el;
    }),
    body: {
      appendChild: jest.fn((el: { onload?: (() => void) | null }) => {
        queueMicrotask(() => el.onload?.());
      }),
    },
  };
  g.XMLSerializer = class {
    serializeToString() {
      return '<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl"><body>كشف</body></html>';
    }
  };
  const images: { src: string }[] = [];
  g.Image = class {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    #src = '';
    get src() {
      return this.#src;
    }
    set src(v: string) {
      this.#src = v;
      images.push(this);
      queueMicrotask(() => this.onload?.());
    }
  };
  return { canvases, frames, images, created };
}

afterEach(() => {
  delete g.document;
  delete g.XMLSerializer;
  delete g.Image;
  delete g.navigator;
});

describe('drawing the statement as a PDF', () => {
  it('needs a page with canvases that give JPEGs', () => {
    expect(canDrawPdf()).toBe(false);
    fakePage(100);
    expect(canDrawPdf()).toBe(true);
  });

  it('makes A4 pages at twice the CSS size, white, cut between rows, into one PDF', async () => {
    const page = fakePage(2600);
    const bytes = await htmlToPdf('<!doctype html><html dir="rtl"><body>كشف</body></html>');
    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    // 2,600 px at 1,094 px or less a page: three pages, one canvas each.
    expect(text.match(/\/Type \/Page /g)).toHaveLength(3);
    expect(page.canvases).toHaveLength(3);
    for (const c of page.canvases) {
      expect(c.width).toBe(PDF_PAGE_WIDTH_PX * PDF_SCALE);
      expect(c.ctx.fillStyle).toBe('#ffffff');
      expect(c.ctx.fillRect).toHaveBeenCalledWith(0, 0, c.width, c.height);
    }
    // Page one starts at the top; a cut falls on a row's top (200 + 30n), times the scale.
    const [first, second] = page.canvases;
    expect(first?.ctx.drawImage.mock.calls[0]?.[2]).toBe(0);
    const cut = (second?.ctx.drawImage.mock.calls[0]?.[2] as number) / PDF_SCALE;
    expect((cut - 200) % 30).toBe(0);
    // Pages after the first are drawn under a top margin.
    expect(second?.ctx.drawImage.mock.calls[0]?.[6]).toBeGreaterThan(0);
    // The SVG holds the laid-out HTML in a foreignObject, at twice the size.
    const svg = decodeURIComponent(
      page.images[0]?.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, '') ?? '',
    );
    expect(svg).toContain(`width="${String(PDF_PAGE_WIDTH_PX * PDF_SCALE)}"`);
    expect(svg).toContain(`viewBox="0 0 ${String(PDF_PAGE_WIDTH_PX)} 2600"`);
    expect(svg).toContain('<foreignObject');
    expect(svg).toContain('كشف');
    // The frame the statement was laid out in is gone.
    expect(page.frames[0]?.srcdoc).toContain('<body>كشف</body>');
    expect(page.frames[0]?.remove).toHaveBeenCalledTimes(1);
  });

  it('fails with the SecurityError of a tainted canvas, and leaves no frame behind', async () => {
    const page = fakePage(800, () => {
      throw new DOMException('The canvas has been tainted by cross-origin data.', 'SecurityError');
    });
    await expect(htmlToPdf('<p>x</p>')).rejects.toMatchObject({ name: 'SecurityError' });
    expect(page.frames[0]?.remove).toHaveBeenCalledTimes(1);
  });

  it('fails when a page cannot be encoded', async () => {
    fakePage(800, (cb) => {
      cb(null);
    });
    await expect(htmlToPdf('<p>x</p>')).rejects.toThrow('the page could not be encoded');
  });
});

describe('the font inside the PDF', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('is the web app font as a data: address, fetched once', async () => {
    const fetchFont = jest.fn((_url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(new Uint8Array([119, 79, 70, 50]).buffer),
      }),
    );
    globalThis.fetch = fetchFont as unknown as typeof fetch;
    const src = await embeddedFontSrc('/fonts/test-1.woff2');
    expect(src).toBe("url(data:font/woff2;base64,d09GMg==) format('woff2')");
    expect(await embeddedFontSrc('/fonts/test-1.woff2')).toBe(src);
    expect(fetchFont).toHaveBeenCalledTimes(1);
  });
});

describe('handing over the PDF', () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf-1');
    jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function link(page: ReturnType<typeof fakePage>) {
    return page.created.find((el) => (el as { download?: string }).download !== undefined) as
      { href: string; download: string; click: jest.Mock } | undefined;
  }

  it('downloads it under its name on a computer or Android', async () => {
    const page = fakePage(10);
    const share = jest.fn();
    g.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux', share };
    await savePdf(pdf, 'vamar-statement-October-2026.pdf');
    expect(share).not.toHaveBeenCalled();
    expect(link(page)).toMatchObject({
      href: 'blob:pdf-1',
      download: 'vamar-statement-October-2026.pdf',
    });
    expect(link(page)?.click).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf-1');
  });

  it('opens the share sheet with the file on an iPhone', async () => {
    const page = fakePage(10);
    const share = jest.fn((_data: { files: File[] }) => Promise.resolve());
    g.navigator = { userAgent: iphone, platform: 'iPhone', share, canShare: () => true };
    await savePdf(pdf, 'vamar-statement.pdf');
    const file = share.mock.calls[0]?.[0].files[0];
    expect(file?.name).toBe('vamar-statement.pdf');
    expect(file?.type).toBe('application/pdf');
    expect(link(page)).toBeUndefined();
  });

  it('does nothing more when the owner closes the share sheet', async () => {
    const page = fakePage(10);
    g.navigator = {
      userAgent: iphone,
      platform: 'iPhone',
      canShare: () => true,
      share: () => Promise.reject(new DOMException('cancelled', 'AbortError')),
    };
    await savePdf(pdf, 'a.pdf');
    expect(link(page)).toBeUndefined();
  });

  it('downloads it when Safari refuses the share sheet (the tap was too long ago)', async () => {
    const page = fakePage(10);
    g.navigator = {
      userAgent: iphone,
      platform: 'iPhone',
      canShare: () => true,
      share: () => Promise.reject(new DOMException('no gesture', 'NotAllowedError')),
    };
    await savePdf(pdf, 'a.pdf');
    expect(link(page)?.click).toHaveBeenCalledTimes(1);
  });
});
