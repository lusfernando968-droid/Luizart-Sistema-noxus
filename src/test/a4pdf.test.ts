import { describe, expect, it } from "vitest";
import { a4Mm, a4Px, buildA4Pdf } from "@/lib/a4pdf";

describe("A4", () => {
  it("dimensões 210x297mm e 2480x3508px a 300dpi", () => {
    expect(a4Mm(false)).toEqual({ width: 210, height: 297 });
    expect(a4Mm(true)).toEqual({ width: 297, height: 210 });
    expect(a4Px(false)).toEqual({ width: 2480, height: 3508 });
    expect(a4Px(true)).toEqual({ width: 3508, height: 2480 });
  });
  it("PDF com MediaBox A4 retrato e paisagem", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const read = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
    const portrait = await read(buildA4Pdf(jpeg, 2480, 3508, false));
    expect(portrait).toContain("%PDF-1.4");
    expect(portrait).toContain("/MediaBox [0 0 595.28 841.89]");
    const landscape = await read(buildA4Pdf(jpeg, 3508, 2480, true));
    expect(landscape).toContain("/MediaBox [0 0 841.89 595.28]");
  });
});
