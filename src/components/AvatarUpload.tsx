import { useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { uploadClientAvatar } from "@/lib/avatar";
import { cn } from "@/lib/utils";
import { AvatarPreviewOverlay, useAvatarLongPress } from "@/components/AvatarZoom";

interface AvatarUploadProps {
  clientId: string;
  name: string;
  avatarUrl?: string | null;
  sizeClass?: string;
  textClass?: string;
  onUploaded?: (url: string) => void;
}

// Avatar clicável: toque no ícone troca a foto (comprimida para
// 256px antes do upload). Sem foto, mostra a inicial como antes.
export function AvatarUpload({
  clientId,
  name,
  avatarUrl,
  sizeClass = "h-12 w-12",
  textClass = "text-lg",
  onUploaded,
}: AvatarUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const shownUrl = localUrl ?? avatarUrl;
  const zoom = useAvatarLongPress(!!shownUrl);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Escolha um arquivo de imagem.");
      return;
    }
    setUploading(true);
    try {
      const url = await uploadClientAvatar(clientId, file);
      setLocalUrl(url);
      toast.success(`Foto de ${name} atualizada.`);
      onUploaded?.(url);
    } catch (e) {
      console.error(e);
      toast.error("Não consegui enviar a foto. Tenta de novo.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
    <button
      type="button"
      title="Trocar foto (segure para ampliar)"
      aria-label={`Trocar foto de ${name}`}
      disabled={uploading}
      {...zoom.handlers}
      onClick={(e) => {
        e.stopPropagation();
        if (zoom.consumeClick()) return;
        inputRef.current?.click();
      }}
      className={cn(
        "relative rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center shrink-0 overflow-hidden group",
        sizeClass,
        textClass
      )}
    >
      {shownUrl ? (
        <img src={shownUrl} alt={name} className="h-full w-full object-cover" />
      ) : (
        name.charAt(0).toUpperCase()
      )}
      <span className="absolute inset-0 bg-black/45 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
        {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
      </span>
      {uploading && (
        <span className="absolute inset-0 bg-black/45 text-white flex items-center justify-center">
          <Loader2 className="h-4 w-4 animate-spin" />
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
    </button>
    <AvatarPreviewOverlay open={zoom.open} name={name} avatarUrl={shownUrl} onClose={zoom.close} />
    </>
  );
}
