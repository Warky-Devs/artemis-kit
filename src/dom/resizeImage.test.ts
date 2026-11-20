import { describe, it, expect, vi, afterEach } from "vitest";
import { resizeImage } from "./resizeImage";

const img = (name = "photo.png", type = "image/png", size = 1000) =>
  new File([new Uint8Array(size)], name, { type });

function mockEnv(opts: {
  w: number;
  h: number;
  outType?: string;
  outSize?: number;
  decodeFails?: boolean;
  noContext?: boolean;
  nullBlob?: boolean;
}) {
  const close = vi.fn();
  const drawImage = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => {
      if (opts.decodeFails) throw new Error("decode");
      return { width: opts.w, height: opts.h, close };
    })
  );
  const sizes: { w: number; h: number }[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      sizes.push({ w: this.width, h: this.height });
      return opts.noContext ? null : ({ drawImage } as unknown as CanvasRenderingContext2D);
    } as never
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(((
    cb: BlobCallback,
    type?: string
  ) => {
    cb(
      opts.nullBlob
        ? null
        : new Blob([new Uint8Array(opts.outSize ?? 100)], {
            type: opts.outType ?? type,
          })
    );
  }) as never);
  return { close, drawImage, sizes };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("resizeImage", () => {
  it("passes through non-images and svg", async () => {
    const txt = new File(["x"], "a.txt", { type: "text/plain" });
    const svg = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    expect(await resizeImage(txt)).toBe(txt);
    expect(await resizeImage(svg)).toBe(svg);
  });

  it("downscales by ratio, rewrites extension and closes the bitmap", async () => {
    const env = mockEnv({ w: 1000, h: 500 });
    const out = await resizeImage(img(), { maxSize: 100 });
    expect(env.sizes[0]).toEqual({ w: 100, h: 50 });
    expect(out.type).toBe("image/webp");
    expect(out.name).toBe("photo.webp");
    expect(env.close).toHaveBeenCalled();
  });

  it("never upscales and keeps >=1px", async () => {
    const env = mockEnv({ w: 50, h: 20, outSize: 10 });
    await resizeImage(img(), { maxSize: 256 });
    expect(env.sizes[0]).toEqual({ w: 50, h: 20 });

    const env2 = mockEnv({ w: 10000, h: 1 });
    await resizeImage(img(), { maxSize: 100 });
    expect(env2.sizes[0]).toEqual({ w: 100, h: 1 });
  });

  it("returns original when not downscaled and output is not smaller", async () => {
    mockEnv({ w: 10, h: 10, outSize: 5000 });
    const f = img();
    expect(await resizeImage(f)).toBe(f);
  });

  it("re-encodes when keepIfSmaller is false", async () => {
    mockEnv({ w: 10, h: 10, outSize: 5000 });
    const out = await resizeImage(img(), { keepIfSmaller: false });
    expect(out.name).toBe("photo.webp");
  });

  it("returns original on decode failure", async () => {
    mockEnv({ w: 1, h: 1, decodeFails: true });
    const f = img();
    expect(await resizeImage(f)).toBe(f);
  });

  it("returns original when context unavailable, encoder wrong type, or null blob", async () => {
    const f = img();
    mockEnv({ w: 1000, h: 1000, noContext: true });
    expect(await resizeImage(f)).toBe(f);
    vi.restoreAllMocks();
    mockEnv({ w: 1000, h: 1000, outType: "image/png" });
    expect(await resizeImage(f)).toBe(f);
    vi.restoreAllMocks();
    mockEnv({ w: 1000, h: 1000, nullBlob: true });
    expect(await resizeImage(f)).toBe(f);
  });

  it("returns original when createImageBitmap is missing", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const f = img();
    expect(await resizeImage(f)).toBe(f);
  });

  it("keeps base name for multi-dot names and honours jpeg", async () => {
    mockEnv({ w: 1000, h: 1000 });
    const out = await resizeImage(img("my.logo.png"), {
      maxSize: 10,
      type: "image/jpeg",
    });
    expect(out.name).toBe("my.logo.jpg");
  });
});
