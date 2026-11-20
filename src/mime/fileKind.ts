export type FileKind =
  | "archive"
  | "audio"
  | "code"
  | "document"
  | "image"
  | "other"
  | "pdf"
  | "presentation"
  | "spreadsheet"
  | "text"
  | "video";

const list = (kind: FileKind, exts: string): [string, FileKind][] =>
  exts.split(" ").map((e) => [e, kind]);

// Compact standalone table: intentionally does not import the large MIME table.
const EXTENSION_KINDS = new Map<string, FileKind>([
  ...list("archive", "zip tar gz tgz bz2 xz 7z rar zst"),
  ...list("audio", "mp3 wav ogg oga flac aac m4a opus weba"),
  ...list(
    "code",
    "js mjs cjs ts tsx jsx json xml html htm css scss less py go rs java c h cpp hpp cs php rb sh bash sql yaml yml toml svelte vue lua swift kt"
  ),
  ...list("document", "doc docx odt rtf"),
  ...list("image", "png jpg jpeg gif webp avif bmp ico svg tif tiff heic"),
  ...list("pdf", "pdf"),
  ...list("presentation", "ppt pptx odp key"),
  ...list("spreadsheet", "xls xlsx ods csv tsv"),
  ...list("text", "txt md markdown log ini cfg conf"),
  // .webm is ambiguous (audio or video): video unless the MIME says audio.
  ...list("video", "mp4 m4v mov avi mkv webm mpeg mpg ogv wmv"),
]);

const PREVIEWABLE = new Set<FileKind>([
  "audio",
  "code",
  "image",
  "pdf",
  "text",
  "video",
]);

const kindFromMime = (mime: string): FileKind | null => {
  const m = mime.split(";")[0].trim().toLowerCase();
  if (!m) return null;
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  if (m === "application/pdf") return "pdf";
  if (
    m === "text/csv" ||
    m === "text/tab-separated-values" ||
    m.includes("spreadsheet") ||
    m === "application/vnd.ms-excel"
  )
    return "spreadsheet";
  if (m.includes("presentation") || m === "application/vnd.ms-powerpoint")
    return "presentation";
  if (
    m.includes("wordprocessingml") ||
    m === "application/msword" ||
    m === "application/vnd.oasis.opendocument.text" ||
    m === "application/rtf" ||
    m === "text/rtf"
  )
    return "document";
  if (
    /(^|[/+.-])(zip|x-tar|tar|gzip|x-gzip|x-7z-compressed|vnd\.rar|x-rar-compressed|x-bzip2|x-xz|zstd)$/.test(
      m
    )
  )
    return "archive";
  if (
    m === "application/json" ||
    m === "application/xml" ||
    m === "text/xml" ||
    m === "text/html" ||
    m === "text/css" ||
    m === "application/xhtml+xml" ||
    m.endsWith("+json") ||
    m.endsWith("+xml") ||
    /^(application|text)\/(x-)?(javascript|ecmascript|typescript|sh|shellscript|python|php|x-httpd-php|sql|yaml|x-yaml|toml)$/.test(
      m
    )
  )
    return "code";
  if (m.startsWith("text/")) return "text";
  return null;
};

const extOf = (filename: string): string => {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 || (dot === 0 && base.length > 1) ? base.slice(dot + 1).toLowerCase() : "";
};

/**
 * Coarse file classification for icons, preview routing and filtering.
 * MIME type wins; the filename extension is the fallback; otherwise "other".
 * Decisions: `.webm` -> video (unless MIME says audio), `.csv` -> spreadsheet,
 * `.svg` -> image, `.md` -> text, `.html` -> code.
 */
export const getFileKind = (
  contentType?: string | null,
  filename?: string | null
): FileKind => {
  if (contentType) {
    const k = kindFromMime(contentType);
    if (k) return k;
  }
  if (filename) {
    const k = EXTENSION_KINDS.get(extOf(filename));
    if (k) return k;
  }
  return "other";
};

/** True for kinds that can be previewed inline (audio, code, image, pdf, text, video). */
export const isPreviewable = (kind: FileKind): boolean => PREVIEWABLE.has(kind);

/**
 * Adds or overrides extension -> kind mappings (extension without dot,
 * case-insensitive). Affects the extension fallback only.
 */
export const registerFileKinds = (map: Record<string, FileKind>): void => {
  for (const [ext, kind] of Object.entries(map)) {
    EXTENSION_KINDS.set(ext.replace(/^\./, "").toLowerCase(), kind);
  }
};
