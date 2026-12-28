import { describe, expect, it } from "vitest";
import { cmToPx300, computeStencil, heightCmForWidth } from "@/lib/stencil";

function squareImage(size = 60): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      const inside = x >= 15 && x < 45 && y >= 15 && y < 45;
      const v = inside ? 20 : 245;
      rgba[p] = v; rgba[p + 1] = v; rgba[p + 2] = v; rgba[p + 3] = 255;
    }
  }
  return rgba;
}

const base = { detail: 72, contrast: 60, thickness: 1, invert: false, cleanBackground: false };

describe("computeStencil", () => {
  it("gera traço preto no branco nas bordas e fundo limpo", () => {
    const out = computeStencil(squareImage(), 60, 60, base);
    const px = (x: number, y: number) => out[(y * 60 + x) * 4];
    expect(px(2, 2)).toBe(255); // fundo
    expect(px(30, 30)).toBe(255); // interior sem borda
    let dark = 0;
    for (let i = 0; i < out.length; i += 4) if (out[i] === 0) dark++;
    expect(dark).toBeGreaterThan(80); // contorno do quadrado
    expect(dark).toBeLessThan(900);
  });

  it("inverte cores", () => {
    const out = computeStencil(squareImage(), 60, 60, { ...base, invert: true });
    expect(out[0]).toBe(0);
  });

  it("espessura maior gera mais pixels de traço", () => {
    const count = (t: number) => {
      const out = computeStencil(squareImage(), 60, 60, { ...base, thickness: t });
      let n = 0;
      for (let i = 0; i < out.length; i += 4) if (out[i] === 0) n++;
      return n;
    };
    expect(count(4)).toBeGreaterThan(count(1));
  });

  it("limpar fundo remove sujeira isolada", () => {
    const img = squareImage();
    // ponto escuro isolado no canto
    const p = (5 * 60 + 5) * 4;
    img[p] = 0; img[p + 1] = 0; img[p + 2] = 0;
    const dirty = computeStencil(img, 60, 60, { ...base, detail: 95 });
    const clean = computeStencil(img, 60, 60, { ...base, detail: 95, cleanBackground: true });
    const darkNear = (out: Uint8ClampedArray) => {
      let n = 0;
      for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) if (out[(y * 60 + x) * 4] === 0) n++;
      return n;
    };
    expect(darkNear(clean)).toBeLessThanOrEqual(darkNear(dirty));
    expect(darkNear(clean)).toBe(0);
  });
});

describe("tamanho impressão", () => {
  it("altura proporcional e 300dpi", () => {
    expect(heightCmForWidth(10, 1000, 2000)).toBe(20);
    expect(cmToPx300(2.54)).toBe(300);
    expect(cmToPx300(10)).toBe(1181);
  });
});
