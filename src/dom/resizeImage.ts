export interface ResizeImageOptions {
  /** Longest side in px after resize (default 256). Never upscales. */
  maxSize?: number;
  /** Encoder quality 0..1 (default 0.85) */
  quality?: number;
  /** Output type (default image/webp) */
  type?: "image/webp" | "image/jpeg" | "image/png";
  /**
   * Return the original when no downscale happened and the re-encoded output
   * is not smaller (default true).
   */
  keepIfSmaller?: boolean;
}

const EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

const renameExt = (name: string, ext: string): string => {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}.${ext}`;
};

const encode = async (
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => void,
  type: string,
  quality: number
): Promise<Blob | null> => {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    draw(ctx);
    return canvas.convertToBlob({ type, quality });
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
};

/**
 * Downscales an image file client-side (browser only).
 *
 * Returns the input file unchanged when: it is not an image, it is an SVG,
 * the environment has no DOM/canvas/`createImageBitmap` (no error is thrown),
 * decoding or encoding fails, the encoder does not produce the requested
 * type, or no downscale happened and the output is not smaller (see
 * `keepIfSmaller`). Output is re-encoded (EXIF dropped) and the extension is
 * rewritten to match the output type.
 */
export const resizeImage = async (
  file: File,
  options: ResizeImageOptions = {}
): Promise<File> => {
  const {
    maxSize = 256,
    quality = 0.85,
    type = "image/webp",
    keepIfSmaller = true,
  } = options;

  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    return file;
  }
  if (typeof createImageBitmap === "undefined") return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > maxSize ? maxSize / longest : 1;
    const downscaled = scale < 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const blob = await encode(
      w,
      h,
      (ctx) => ctx.drawImage(bitmap, 0, 0, w, h),
      type,
      quality
    );
    if (!blob || blob.type !== type) return file;
    if (!downscaled && keepIfSmaller && blob.size >= file.size) return file;

    return new File([blob], renameExt(file.name, EXT[type]), {
      type,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    bitmap.close?.();
  }
};
