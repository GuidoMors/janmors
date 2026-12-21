const LIMIT = 19 * 1024 * 1024; // Dropbox makes no smaller versions of photos above 20 MB
const FINE = /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i;

/** Photos go to Dropbox as they are. Only very large ones and HEIC photos of an iPhone are turned into a JPEG first. */
export async function forUpload(f: File): Promise<{ name: string; data: Blob }> {
  if (FINE.test(f.name) && f.size <= LIMIT) return { name: f.name, data: f };
  const name = f.name.replace(/\.\w+$/, "") + ".jpg";
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(f);
  } catch {
    throw new Error("This browser cannot open that photo. Save it as a JPEG first.");
  }
  for (const side of [6000, 4000]) {
    const k = Math.min(1, side / Math.max(picture.width, picture.height)),
      c = document.createElement("canvas");
    c.width = Math.round(picture.width * k);
    c.height = Math.round(picture.height * k);
    c.getContext("2d")!.drawImage(picture, 0, 0, c.width, c.height);
    const data = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.92));
    if (data && data.size <= LIMIT) return { name, data };
  }
  throw new Error("That photo is larger than 20 MB.");
}
