import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface PreparedImage {
  dataUrl: string; // JPEG, small enough to store (< ~900KB) and send to the AI
  width: number;
  height: number;
  /** Full-resolution grayscale copy for wall detection (not stored). */
  analysis?: { gray: Uint8Array; width: number; height: number; paperMetersPerPx?: number };
}

function grayOf(c: HTMLCanvasElement) {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  const g = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
  return g;
}

/** Turn an uploaded PDF (first page) or image into a downscaled JPEG. */
export async function prepareFloorPlan(file: File, page = 1): Promise<PreparedImage> {
  let canvas: HTMLCanvasElement;
  let paperMetersPerPx: number | undefined;
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pg = await pdf.getPage(Math.min(page, pdf.numPages));
    const base = pg.getViewport({ scale: 1 });
    const scale = 2400 / Math.max(base.width, base.height);
    paperMetersPerPx = 0.0254 / 72 / scale; // PDF units are 1/72 inch
    const vp = pg.getViewport({ scale });
    canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pg.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
  } else {
    const img = await loadImage(URL.createObjectURL(file));
    canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
  }
  // analysis copy: at most ~3000px on the long side
  const a = Math.min(1, 3000 / Math.max(canvas.width, canvas.height));
  let ac = canvas;
  if (a < 1) {
    ac = document.createElement('canvas');
    ac.width = Math.round(canvas.width * a); ac.height = Math.round(canvas.height * a);
    ac.getContext('2d')!.drawImage(canvas, 0, 0, ac.width, ac.height);
  }
  const out = shrink(canvas, 1800);
  out.analysis = { gray: grayOf(ac), width: ac.width, height: ac.height, paperMetersPerPx: paperMetersPerPx && paperMetersPerPx / a };
  return out;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Could not read that image'));
    i.src = src;
  });
}

function shrink(src: HTMLCanvasElement, maxSide: number): PreparedImage {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * s);
  c.height = Math.round(src.height * s);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  let q = 0.82;
  let dataUrl = c.toDataURL('image/jpeg', q);
  while (dataUrl.length > 900_000 && q > 0.35) {
    q -= 0.1;
    dataUrl = c.toDataURL('image/jpeg', q);
  }
  return { dataUrl, width: c.width, height: c.height };
}
