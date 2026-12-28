import { secureAvatarUpload } from "@/lib/noxusSecure";

// Foto de perfil comprimida: recorta quadrado no centro, reduz para
// 256x256 e exporta WebP (JPEG se o navegador não suportar), para o
// ícone ficar leve no free tier. O arquivo vai para o bucket privado
// "avatars" e o avatar_url guarda uma signed URL de longa duração,
// assim todos os ícones existentes (Alunos, Clientes, Agenda)
// exibem sem precisar resolver path em cada tela.
const AVATAR_SIZE = 256;
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 365 * 10; // 10 anos

async function compressAvatar(file: File): Promise<{ blob: Blob; ext: string }> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();

  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.82));

  const webp = await toBlob("image/webp");
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp" };
  const jpeg = await toBlob("image/jpeg");
  if (!jpeg) throw new Error("Não consegui comprimir a foto");
  return { blob: jpeg, ext: "jpg" };
}

export async function uploadClientAvatar(clientId: string, file: File): Promise<string> {
  const { blob, ext } = await compressAvatar(file);
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buffer.length; i += 0x8000) {
    binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
  }
  const { avatar_url } = await secureAvatarUpload(clientId, ext, btoa(binary));
  return avatar_url;
}
