import { useCallback, useEffect, useRef, useState } from "react";
import {
  Crop, Download, Eraser, FlipHorizontal2, FlipVertical2, Hand, ImagePlus,
  PenLine, Printer, Redo2, RotateCw, Undo2, ZoomIn, FileDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { STENCIL_PRESETS, cmToPx300, computeStencil, heightCmForWidth } from "@/lib/stencil";
import { a4Mm, a4Px, buildA4Pdf } from "@/lib/a4pdf";

type Tool = "mover" | "desenhar" | "apagar";
interface Stroke { mode: "desenhar" | "apagar"; size: number; points: { x: number; y: number }[] }

const MAX_DIM = 1600;

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

export default function Decalque() {
  const [fileName, setFileName] = useState("");
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [detail, setDetail] = useState(STENCIL_PRESETS.detalhado.detail);
  const [contrast, setContrast] = useState(STENCIL_PRESETS.detalhado.contrast);
  const [thickness, setThickness] = useState(STENCIL_PRESETS.detalhado.thickness);
  const [invert, setInvert] = useState(false);
  const [cleanBg, setCleanBg] = useState(false);
  const [compare, setCompare] = useState(100); // 100 = só decalque
  const [tool, setTool] = useState<Tool>("mover");
  const [brush, setBrush] = useState(14);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cropping, setCropping] = useState(false);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [widthCm, setWidthCm] = useState(15);
  const [landscape, setLandscape] = useState(false);
  const [marginMm, setMarginMm] = useState(10);
  const [busy, setBusy] = useState(false);

  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultRef = useRef<HTMLCanvasElement | null>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ kind: string; startX: number; startY: number; panX: number; panY: number } | null>(null);
  const currentStroke = useRef<Stroke | null>(null);
  const cropStart = useRef<{ x: number; y: number } | null>(null);
  const originalImgRef = useRef<HTMLImageElement | null>(null);

  const heightCm = dims ? heightCmForWidth(widthCm, dims.w, dims.h) : 0;
  const page = a4Mm(landscape);
  const maxWidthCm = (page.width - marginMm * 2) / 10;
  const maxHeightCm = (page.height - marginMm * 2) / 10;
  const fitsA4 = widthCm <= maxWidthCm && heightCm <= maxHeightCm;

  const renderResult = useCallback(() => {
    const src = sourceCanvasRef.current;
    const out = resultRef.current;
    if (!src || !out) return;
    const sctx = src.getContext("2d", { willReadFrequently: true })!;
    const img = sctx.getImageData(0, 0, src.width, src.height);
    const rgba = computeStencil(img.data, src.width, src.height, {
      detail, contrast, thickness, invert, cleanBackground: cleanBg,
    });
    const base = makeCanvas(src.width, src.height);
    base.getContext("2d")!.putImageData(new ImageData(rgba, src.width, src.height), 0, 0);
    baseRef.current = base;
    out.width = src.width; out.height = src.height;
    const ctx = out.getContext("2d")!;
    ctx.drawImage(base, 0, 0);
    // Reaplica traços manuais (coordenadas normalizadas)
    for (const s of strokes) {
      ctx.strokeStyle = s.mode === "desenhar" ? (invert ? "#fff" : "#000") : (invert ? "#000" : "#fff");
      ctx.lineWidth = s.size;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      s.points.forEach((p, i) => {
        const x = p.x * out.width, y = p.y * out.height;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (s.points.length === 1) ctx.lineTo(s.points[0].x * out.width + 0.1, s.points[0].y * out.height);
      ctx.stroke();
    }
  }, [detail, contrast, thickness, invert, cleanBg, strokes]);

  useEffect(() => {
    if (!dims) return;
    const t = setTimeout(renderResult, 60);
    return () => clearTimeout(t);
  }, [renderResult, dims]);

  const setSource = (canvas: HTMLCanvasElement, name?: string) => {
    sourceCanvasRef.current = canvas;
    setDims({ w: canvas.width, h: canvas.height });
    setSourceUrl(canvas.toDataURL("image/jpeg", 0.85));
    if (name) setFileName(name);
    setStrokes([]); setRedoStack([]); setZoom(1); setPan({ x: 0, y: 0 });
    setCropping(false); setCropRect(null);
    // Largura inicial: cabe no A4 com margem
    const fitW = Math.min(maxWidthCm, (maxHeightCm * canvas.width) / canvas.height);
    setWidthCm(Math.max(3, Math.floor(fitW * 10) / 10));
  };

  const onFile = (file: File) => {
    if (!file.type.startsWith("image/")) { toast.error("Escolha uma imagem."); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
      const c = makeCanvas(Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      setSource(c, file.name.replace(/\.[^.]+$/, ""));
      toast.success("Imagem carregada. Ajuste o detalhe e baixe o decalque.");
    };
    img.onerror = () => toast.error("Não consegui abrir essa imagem.");
    img.src = url;
  };

  const transform = (kind: "rotate" | "flipH" | "flipV") => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    const c = kind === "rotate" ? makeCanvas(src.height, src.width) : makeCanvas(src.width, src.height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    if (kind === "rotate") { ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); }
    if (kind === "flipH") { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    if (kind === "flipV") { ctx.translate(0, c.height); ctx.scale(1, -1); }
    ctx.drawImage(src, 0, 0);
    setSource(c);
  };

  const applyCrop = () => {
    const src = sourceCanvasRef.current;
    if (!src || !cropRect || cropRect.w < 0.03 || cropRect.h < 0.03) {
      toast.error("Arraste sobre a imagem original para marcar o recorte.");
      return;
    }
    const sx = Math.round(cropRect.x * src.width), sy = Math.round(cropRect.y * src.height);
    const sw = Math.round(cropRect.w * src.width), sh = Math.round(cropRect.h * src.height);
    const c = makeCanvas(sw, sh);
    c.getContext("2d")!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    setSource(c);
    toast.success("Recortado.");
  };

  // Ponteiro no decalque: mover (pan) ou desenhar/apagar
  const pointerPos = (e: React.PointerEvent) => {
    const rect = resultRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (tool === "mover") {
      dragRef.current = { kind: "pan", startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y };
    } else {
      currentStroke.current = { mode: tool, size: brush, points: [pointerPos(e)] };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragRef.current?.kind === "pan") {
      setPan({ x: dragRef.current.panX + e.clientX - dragRef.current.startX, y: dragRef.current.panY + e.clientY - dragRef.current.startY });
    } else if (currentStroke.current) {
      currentStroke.current.points.push(pointerPos(e));
      renderResultWith(currentStroke.current);
    }
  };
  const renderResultWith = (extra: Stroke) => {
    const out = resultRef.current; const base = baseRef.current;
    if (!out || !base) return;
    const ctx = out.getContext("2d")!;
    ctx.drawImage(base, 0, 0);
    for (const s of [...strokes, extra]) {
      ctx.strokeStyle = s.mode === "desenhar" ? (invert ? "#fff" : "#000") : (invert ? "#000" : "#fff");
      ctx.lineWidth = s.size; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      s.points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x * out.width, p.y * out.height) : ctx.lineTo(p.x * out.width, p.y * out.height));
      ctx.stroke();
    }
  };
  const onPointerUp = () => {
    dragRef.current = null;
    if (currentStroke.current) {
      setStrokes((prev) => [...prev, currentStroke.current!]);
      setRedoStack([]);
      currentStroke.current = null;
    }
  };

  const undo = () => setStrokes((prev) => {
    if (!prev.length) return prev;
    setRedoStack((r) => [...r, prev[prev.length - 1]]);
    return prev.slice(0, -1);
  });
  const redo = () => setRedoStack((prev) => {
    if (!prev.length) return prev;
    setStrokes((s) => [...s, prev[prev.length - 1]]);
    return prev.slice(0, -1);
  });

  const buildA4Canvas = (): HTMLCanvasElement | null => {
    const out = resultRef.current;
    if (!out) return null;
    const px = a4Px(landscape);
    const c = makeCanvas(px.width, px.height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = invert ? "#000" : "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    const wPx = cmToPx300(widthCm);
    const hPx = Math.round((wPx * out.height) / out.width);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(out, Math.round((c.width - wPx) / 2), Math.round((c.height - hPx) / 2), wPx, hPx);
    return c;
  };

  const download = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const downloadPng = () => {
    const c = buildA4Canvas();
    if (!c) return;
    setBusy(true);
    c.toBlob((b) => { setBusy(false); if (b) download(b, `decalque-${fileName || "noxus"}-A4.png`); }, "image/png");
  };

  const downloadPdf = () => {
    const c = buildA4Canvas();
    if (!c) return;
    setBusy(true);
    c.toBlob(async (b) => {
      setBusy(false);
      if (!b) return;
      const jpeg = new Uint8Array(await b.arrayBuffer());
      download(buildA4Pdf(jpeg, c.width, c.height, landscape), `decalque-${fileName || "noxus"}-A4.pdf`);
    }, "image/jpeg", 0.92);
  };

  const printA4 = () => {
    const c = buildA4Canvas();
    if (!c) return;
    const url = c.toDataURL("image/png");
    const w = window.open("", "_blank");
    if (!w) { toast.error("Permita pop-up para imprimir, ou baixe o PDF A4."); return; }
    w.document.write(`<!doctype html><html><head><title>Decalque A4</title><style>
      @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 0; }
      html,body{margin:0;padding:0} img{width:${page.width}mm;height:${page.height}mm;display:block}
    </style></head><body><img src="${url}" onload="setTimeout(()=>window.print(),150)"></body></html>`);
    w.document.close();
  };

  const applyPreset = (name: keyof typeof STENCIL_PRESETS) => {
    const p = STENCIL_PRESETS[name];
    setDetail(p.detail); setContrast(p.contrast); setThickness(p.thickness); setCleanBg(p.cleanBackground);
  };

  const cropPointer = (e: React.PointerEvent, phase: "down" | "move" | "up") => {
    const img = originalImgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    if (phase === "down") { cropStart.current = { x, y }; setCropRect({ x, y, w: 0, h: 0 }); }
    if (phase === "move" && cropStart.current) {
      const s = cropStart.current;
      setCropRect({ x: Math.min(s.x, x), y: Math.min(s.y, y), w: Math.abs(x - s.x), h: Math.abs(y - s.y) });
    }
    if (phase === "up") cropStart.current = null;
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4">
      <h1 className="text-xl font-bold">Decalque</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        Envie a imagem, ajuste os traços e baixe em A4 no tamanho certo. Tudo processado no seu aparelho.
      </p>

      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <Button className="mb-4 h-12 w-full text-base" onClick={() => fileRef.current?.click()}>
        <ImagePlus className="mr-2 h-5 w-5" /> {dims ? "Trocar imagem" : "Enviar imagem"}
      </Button>

      {!dims && (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          Nenhuma imagem ainda. Envie a referência (ex.: o guerreiro) para gerar os traços.
        </Card>
      )}

      {dims && sourceUrl && (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            {/* Antes / depois */}
            <Card className="overflow-hidden p-2">
              <div className="mb-2 flex items-center justify-between px-1 text-xs font-medium">
                <span>Original</span><span>Decalque</span>
              </div>
              <div className="relative mx-auto w-full max-w-[520px] overflow-hidden rounded-lg bg-white"
                style={{ aspectRatio: `${dims.w} / ${dims.h}` }}>
                <img ref={originalImgRef} src={sourceUrl} alt="Original" draggable={false}
                  className="absolute inset-0 h-full w-full object-contain"
                  style={{ touchAction: cropping ? "none" : "auto" }}
                  onPointerDown={cropping ? (e) => cropPointer(e, "down") : undefined}
                  onPointerMove={cropping ? (e) => cropPointer(e, "move") : undefined}
                  onPointerUp={cropping ? (e) => cropPointer(e, "up") : undefined} />
                {cropping && cropRect && (
                  <div className="pointer-events-none absolute border-2 border-primary bg-primary/20"
                    style={{ left: `${cropRect.x * 100}%`, top: `${cropRect.y * 100}%`, width: `${cropRect.w * 100}%`, height: `${cropRect.h * 100}%` }} />
                )}
                {!cropping && (
                  <div className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 0 0 ${100 - compare}%)` }}>
                    <div className="h-full w-full" style={{ transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}>
                      <canvas ref={resultRef} className="h-full w-full touch-none"
                        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
                        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
                    </div>
                  </div>
                )}
              </div>
              <label className="mt-2 block px-1 text-xs text-muted-foreground">Comparar antes/depois</label>
              <Slider value={[compare]} min={0} max={100} step={1} onValueChange={([v]) => setCompare(v)} />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant={tool === "mover" ? "default" : "outline"} onClick={() => setTool("mover")}><Hand className="mr-1 h-4 w-4" />Mover</Button>
                <Button size="sm" variant={tool === "desenhar" ? "default" : "outline"} onClick={() => setTool("desenhar")}><PenLine className="mr-1 h-4 w-4" />Desenhar</Button>
                <Button size="sm" variant={tool === "apagar" ? "default" : "outline"} onClick={() => setTool("apagar")}><Eraser className="mr-1 h-4 w-4" />Apagar</Button>
                <Button size="sm" variant="outline" onClick={undo} disabled={!strokes.length}><Undo2 className="h-4 w-4" /></Button>
                <Button size="sm" variant="outline" onClick={redo} disabled={!redoStack.length}><Redo2 className="h-4 w-4" /></Button>
              </div>
              {(tool !== "mover") && (
                <>
                  <label className="mt-3 block px-1 text-xs text-muted-foreground">Pincel: {brush}px</label>
                  <Slider value={[brush]} min={2} max={60} step={1} onValueChange={([v]) => setBrush(v)} />
                </>
              )}
              <label className="mt-3 flex items-center gap-2 px-1 text-xs text-muted-foreground">
                <ZoomIn className="h-4 w-4" /> Zoom {zoom.toFixed(1)}x
              </label>
              <Slider value={[zoom]} min={1} max={4} step={0.1}
                onValueChange={([v]) => { setZoom(v); if (v === 1) setPan({ x: 0, y: 0 }); }} />
            </Card>

            {/* Edição da imagem */}
            <Card className="p-3">
              <p className="mb-2 text-sm font-semibold">Editar imagem</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={cropping ? "default" : "outline"}
                  onClick={() => { setCropping(!cropping); setCropRect(null); }}>
                  <Crop className="mr-1 h-4 w-4" />Recortar
                </Button>
                {cropping && <Button size="sm" onClick={applyCrop}>Aplicar recorte</Button>}
                <Button size="sm" variant="outline" onClick={() => transform("rotate")}><RotateCw className="mr-1 h-4 w-4" />Girar</Button>
                <Button size="sm" variant="outline" onClick={() => transform("flipH")}><FlipHorizontal2 className="mr-1 h-4 w-4" />Espelhar</Button>
                <Button size="sm" variant="outline" onClick={() => transform("flipV")}><FlipVertical2 className="mr-1 h-4 w-4" />Virar</Button>
              </div>
              {cropping && <p className="mt-2 text-xs text-muted-foreground">Arraste sobre a imagem original para marcar a área.</p>}
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="p-3">
              <p className="mb-2 text-sm font-semibold">Traços</p>
              <div className="mb-3 grid grid-cols-2 gap-2">
                <Button size="sm" variant="outline" onClick={() => applyPreset("formas")}>Formas principais</Button>
                <Button size="sm" variant="outline" onClick={() => applyPreset("detalhado")}>Detalhado</Button>
              </div>
              <label className="text-xs text-muted-foreground">Detalhe: {detail}</label>
              <Slider value={[detail]} min={0} max={100} step={1} onValueChange={([v]) => setDetail(v)} />
              <label className="mt-3 block text-xs text-muted-foreground">Contraste: {contrast}</label>
              <Slider value={[contrast]} min={0} max={100} step={1} onValueChange={([v]) => setContrast(v)} />
              <label className="mt-3 block text-xs text-muted-foreground">Espessura: {thickness}</label>
              <Slider value={[thickness]} min={1} max={5} step={1} onValueChange={([v]) => setThickness(v)} />
              <div className="mt-4 space-y-3">
                <label className="flex items-center justify-between text-sm">Limpar fundo
                  <Switch checked={cleanBg} onCheckedChange={setCleanBg} /></label>
                <label className="flex items-center justify-between text-sm">Inverter (branco no preto)
                  <Switch checked={invert} onCheckedChange={setInvert} /></label>
              </div>
            </Card>

            <Card className="p-3">
              <p className="mb-2 text-sm font-semibold">Impressão A4 · 300 dpi</p>
              <div className="mb-3 grid grid-cols-2 gap-2">
                <Button size="sm" variant={!landscape ? "default" : "outline"} onClick={() => setLandscape(false)}>Retrato</Button>
                <Button size="sm" variant={landscape ? "default" : "outline"} onClick={() => setLandscape(true)}>Paisagem</Button>
              </div>
              <label className="text-xs text-muted-foreground">
                Largura do desenho: {widthCm.toFixed(1)} cm × {heightCm.toFixed(1)} cm
              </label>
              <Slider value={[widthCm]} min={3} max={Math.max(4, Math.floor(maxWidthCm * 10) / 10)} step={0.5}
                onValueChange={([v]) => setWidthCm(v)} />
              <label className="mt-3 block text-xs text-muted-foreground">Margem da folha: {marginMm} mm</label>
              <Slider value={[marginMm]} min={5} max={25} step={1} onValueChange={([v]) => setMarginMm(v)} />
              <p className={`mt-2 text-xs ${fitsA4 ? "text-muted-foreground" : "font-semibold text-destructive"}`}>
                Folha {page.width}×{page.height}mm · área útil {maxWidthCm.toFixed(1)}×{maxHeightCm.toFixed(1)}cm
                {fitsA4 ? " · cabe na folha" : " · NÃO cabe: reduza a largura ou use paisagem"}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2">
                <Button onClick={downloadPdf} disabled={busy || !fitsA4}><FileDown className="mr-2 h-4 w-4" />Baixar PDF A4</Button>
                <Button variant="outline" onClick={downloadPng} disabled={busy || !fitsA4}><Download className="mr-2 h-4 w-4" />Baixar PNG A4</Button>
                <Button variant="outline" onClick={printA4} disabled={!fitsA4}><Printer className="mr-2 h-4 w-4" />Imprimir A4</Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Imprima em 100% / tamanho real, sem “ajustar à página”.
              </p>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
