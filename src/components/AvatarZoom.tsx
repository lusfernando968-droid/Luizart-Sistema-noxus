import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

// Segurar (long press ~450ms) na foto abre preview ampliado estilo
// Instagram; soltar, tocar fora ou Esc fecha. Arrastar/rolar cancela.
// O clique após long press é suprimido (toque curto segue normal).
export function useAvatarLongPress(enabled: boolean) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const longPressed = useRef(false);

  const clearTimer = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!enabled) return;
      longPressed.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimer();
      timer.current = window.setTimeout(() => {
        longPressed.current = true;
        setOpen(true);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clearTimer();
    },
    onPointerUp: () => clearTimer(),
    onPointerLeave: () => clearTimer(),
    onPointerCancel: () => clearTimer(),
    onContextMenu: (e: React.MouseEvent) => {
      if (enabled) e.preventDefault();
    },
  };

  // true se o clique veio de um long press (deve ser ignorado)
  const consumeClick = () => {
    if (longPressed.current) {
      longPressed.current = false;
      return true;
    }
    return false;
  };

  return { open, close, handlers, consumeClick };
}

export function AvatarPreviewOverlay({
  open,
  name,
  avatarUrl,
  onClose,
}: {
  open: boolean;
  name: string;
  avatarUrl?: string | null;
  onClose: () => void;
}) {
  if (!open || !avatarUrl) return null;
  return createPortal(
    <div
      role="dialog"
      aria-label={`Foto de ${name}`}
      className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-4 p-6 select-none"
      onClick={onClose}
      onPointerUp={onClose}
    >
      <img
        src={avatarUrl}
        alt={name}
        draggable={false}
        className="h-64 w-64 max-h-[70vw] max-w-[70vw] rounded-full object-cover ring-4 ring-white/20 shadow-2xl animate-in zoom-in-95 duration-150"
      />
      <p className="text-white font-bold text-lg text-center">{name}</p>
    </div>,
    document.body
  );
}

// Avatar simples (sem upload) com zoom ao segurar.
export function ZoomableAvatar({
  name,
  avatarUrl,
  className,
  imgClassName = "rounded-full",
}: {
  name: string;
  avatarUrl?: string | null;
  className?: string;
  imgClassName?: string;
}) {
  const { open, close, handlers, consumeClick } = useAvatarLongPress(!!avatarUrl);
  return (
    <>
      <div
        {...handlers}
        onClick={(e) => {
          if (consumeClick()) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
        className={cn("touch-manipulation select-none", className)}
        title={avatarUrl ? "Segure para ampliar" : undefined}
      >
        {avatarUrl ? (
          <img src={avatarUrl} alt={name} draggable={false} className={cn("h-full w-full object-cover", imgClassName)} />
        ) : (
          name.charAt(0).toUpperCase()
        )}
      </div>
      <AvatarPreviewOverlay open={open} name={name} avatarUrl={avatarUrl} onClose={close} />
    </>
  );
}
