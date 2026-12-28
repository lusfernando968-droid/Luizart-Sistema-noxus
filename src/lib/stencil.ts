// Geração de decalque (stencil) 100% no aparelho: Sobel + limiar + dilatação.
// Nenhuma imagem sai do navegador.

export interface StencilOptions {
  /** 0-100: mais detalhe = limiar menor, menos suavização */
  detail: number;
  /** 0-100: contraste aplicado antes da detecção de bordas */
  contrast: number;
  /** 1-5: espessura do traço (dilatação) */
  thickness: number;
  /** true = traço branco em fundo preto */
  invert: boolean;
  /** remove manchas pequenas / fundo sujo */
  cleanBackground: boolean;
}

export const STENCIL_PRESETS = {
  formas: { detail: 30, contrast: 55, thickness: 2, cleanBackground: true },
  detalhado: { detail: 72, contrast: 60, thickness: 1, cleanBackground: false },
} as const;

function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius < 1) return src;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const win = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -radius; x <= radius; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / win;
      const xOut = Math.max(0, x - radius);
      const xIn = Math.min(w - 1, x + radius + 1);
      acc += src[y * w + xIn] - src[y * w + xOut];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -radius; y <= radius; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      const yOut = Math.max(0, y - radius);
      const yIn = Math.min(h - 1, y + radius + 1);
      acc += tmp[yIn * w + x] - tmp[yOut * w + x];
    }
  }
  return out;
}

/** Remove componentes conectados menores que minSize (sujeira de fundo). */
function removeSmallComponents(mask: Uint8Array, w: number, h: number, minSize: number) {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const component: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    component.length = 0;
    stack.length = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      component.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    if (component.length < minSize) for (const p of component) mask[p] = 0;
  }
}

function dilate(mask: Uint8Array, w: number, h: number, iterations: number): Uint8Array {
  let cur = mask;
  for (let it = 0; it < iterations; it++) {
    const next = new Uint8Array(cur);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (cur[i]) continue;
        if (
          (x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) ||
          (y > 0 && cur[i - w]) || (y < h - 1 && cur[i + w])
        ) next[i] = 1;
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Recebe RGBA e devolve RGBA do decalque (preto no branco, ou invertido).
 */
export function computeStencil(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  opts: StencilOptions,
): Uint8ClampedArray {
  const detail = Math.min(100, Math.max(0, opts.detail));
  const contrast = Math.min(100, Math.max(0, opts.contrast));
  // Cinza + contraste
  let gray = new Float32Array(w * h);
  const factor = 0.4 + (contrast / 100) * 1.8; // 0.4 .. 2.2
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const g = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    gray[i] = Math.min(255, Math.max(0, (g - 128) * factor + 128));
  }
  // Suavização: menos detalhe = mais blur (só formas principais)
  const blurRadius = detail >= 80 ? 0 : detail >= 55 ? 1 : detail >= 35 ? 2 : 3;
  gray = boxBlur(gray, w, h, blurRadius);

  // Sobel
  const threshold = Math.max(8, 115 - detail * 1.18); // detalhe 72 -> ~30 (calibrado no guerreiro); 30 -> ~80 formas
  let mask = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1] +
        gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1];
      const gy =
        -gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1] +
        gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1];
      const mag = Math.sqrt(gx * gx + gy * gy) / 4;
      if (mag > threshold) mask[i] = 1;
    }
  }

  if (opts.cleanBackground) {
    const minSize = Math.max(12, Math.round((w * h) / 60000));
    removeSmallComponents(mask, w, h, minSize);
  }
  const extra = Math.min(4, Math.max(0, Math.round(opts.thickness) - 1));
  if (extra > 0) mask = dilate(mask, w, h, extra);

  const out = new Uint8ClampedArray(w * h * 4);
  const line = opts.invert ? 255 : 0;
  const bg = opts.invert ? 0 : 255;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const v = mask[i] ? line : bg;
    out[p] = v; out[p + 1] = v; out[p + 2] = v; out[p + 3] = 255;
  }
  return out;
}

/** Altura em cm mantendo proporção. */
export function heightCmForWidth(widthCm: number, imgW: number, imgH: number): number {
  if (!imgW) return 0;
  return Math.round(((widthCm * imgH) / imgW) * 10) / 10;
}

/** Pixels para impressão a 300 dpi a partir de cm. */
export function cmToPx300(cm: number): number {
  return Math.round((cm / 2.54) * 300);
}
