import { describe, it, expect } from "vitest";
import { getFileKind, isPreviewable, registerFileKinds, type FileKind } from "./fileKind";

describe("getFileKind", () => {
  it("classifies by MIME", () => {
    const cases: [string, FileKind][] = [
      ["image/png", "image"],
      ["image/svg+xml", "image"],
      ["audio/mpeg", "audio"],
      ["video/mp4", "video"],
      ["application/pdf", "pdf"],
      ["application/vnd.ms-excel", "spreadsheet"],
      ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "spreadsheet"],
      ["text/csv", "spreadsheet"],
      ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "presentation"],
      ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"],
      ["application/msword", "document"],
      ["application/zip", "archive"],
      ["application/x-tar", "archive"],
      ["application/gzip", "archive"],
      ["application/json", "code"],
      ["application/ld+json", "code"],
      ["application/xml", "code"],
      ["text/html", "code"],
      ["text/javascript", "code"],
      ["text/plain", "text"],
      ["text/markdown", "text"],
      ["text/plain; charset=utf-8", "text"],
    ];
    for (const [mime, kind] of cases) expect(getFileKind(mime), mime).toBe(kind);
  });

  it("MIME wins over extension", () => {
    expect(getFileKind("image/png", "x.zip")).toBe("image");
    expect(getFileKind("application/pdf", "x.txt")).toBe("pdf");
  });

  it("falls back to extension (case-insensitive, last segment)", () => {
    expect(getFileKind("application/octet-stream", "Report.PDF")).toBe("pdf");
    expect(getFileKind(null, "backup.tar.gz")).toBe("archive");
    expect(getFileKind("", "photo.JPG")).toBe("image");
    expect(getFileKind(undefined, "notes.md")).toBe("text");
    expect(getFileKind(undefined, "data.csv")).toBe("spreadsheet");
    expect(getFileKind(undefined, "page.html")).toBe("code");
    expect(getFileKind(undefined, "logo.svg")).toBe("image");
    expect(getFileKind(undefined, "dir/sub.v2/file.ts")).toBe("code");
  });

  it("returns other for unknown or empty input", () => {
    expect(getFileKind()).toBe("other");
    expect(getFileKind(null, null)).toBe("other");
    expect(getFileKind("application/octet-stream", "file.unknownext")).toBe("other");
    expect(getFileKind(undefined, "noextension")).toBe("other");
    expect(getFileKind(undefined, "trailingdot.")).toBe("other");
  });

  it(".webm is video unless MIME says audio", () => {
    expect(getFileKind(undefined, "clip.webm")).toBe("video");
    expect(getFileKind("application/octet-stream", "clip.webm")).toBe("video");
    expect(getFileKind("audio/webm", "clip.webm")).toBe("audio");
    expect(getFileKind("video/webm", "clip.webm")).toBe("video");
  });

  it("registerFileKinds adds and overrides", () => {
    registerFileKinds({ ".Foo": "archive", md: "document" });
    expect(getFileKind(undefined, "a.foo")).toBe("archive");
    expect(getFileKind(undefined, "a.md")).toBe("document");
    registerFileKinds({ md: "text" });
  });
});

describe("isPreviewable", () => {
  it("is true only for previewable kinds", () => {
    const yes: FileKind[] = ["audio", "code", "image", "pdf", "text", "video"];
    const no: FileKind[] = ["archive", "document", "other", "presentation", "spreadsheet"];
    yes.forEach((k) => expect(isPreviewable(k), k).toBe(true));
    no.forEach((k) => expect(isPreviewable(k), k).toBe(false));
  });
});
