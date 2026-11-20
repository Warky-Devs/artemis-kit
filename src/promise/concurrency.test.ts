import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import {
  sleep,
  withTimeout,
  TimeoutError,
  pLimit,
  pMap,
  memoizeAsync,
  fetchWithRetry,
} from "./index";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("withTimeout", () => {
  it("resolves when the task is fast and clears the timer", async () => {
    await expect(withTimeout(Promise.resolve(5), 100)).resolves.toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("propagates task rejection", async () => {
    await expect(withTimeout(Promise.reject(new Error("x")), 100)).rejects.toThrow("x");
  });

  it("rejects with TimeoutError and aborts the signal", async () => {
    let seen: AbortSignal | undefined;
    const p = withTimeout((s) => {
      seen = s;
      return new Promise<never>(() => {});
    }, 100);
    const assertion = expect(p).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(seen?.aborted).toBe(true);
    expect(seen?.reason).toBeInstanceOf(TimeoutError);
  });

  it("rejects with AbortError on external abort and aborts the task signal", async () => {
    const ac = new AbortController();
    let seen: AbortSignal | undefined;
    const p = withTimeout((s) => ((seen = s), new Promise<never>(() => {})), 1000, { signal: ac.signal });
    const assertion = expect(p).rejects.toMatchObject({ name: "AbortError" });
    ac.abort();
    await assertion;
    expect(seen?.aborted).toBe(true);
  });

  it("rejects immediately when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const fn = vi.fn(() => Promise.resolve(1));
    await expect(withTimeout(fn, 100, { signal: ac.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("works with a plain promise", async () => {
    const p = withTimeout(sleep(500).then(() => "late"), 100);
    const assertion = expect(p).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
  });
});

describe("pLimit", () => {
  it("never exceeds the concurrency limit and keeps queue order", async () => {
    const limit = pLimit(2);
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    const task = (i: number) =>
      limit(async () => {
        order.push(i);
        active++;
        peak = Math.max(peak, active);
        await sleep(10);
        active--;
        return i;
      });
    const ps = [0, 1, 2, 3, 4].map(task);
    await vi.advanceTimersByTimeAsync(100);
    expect(await Promise.all(ps)).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
    expect(order).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps running after a task rejects", async () => {
    const limit = pLimit(1);
    const a = limit(() => Promise.reject(new Error("a")));
    const b = limit(async () => "b");
    await expect(a).rejects.toThrow("a");
    await expect(b).resolves.toBe("b");
  });

  it("validates concurrency", () => {
    expect(() => pLimit(0)).toThrow(RangeError);
    expect(() => pLimit(1.5)).toThrow(RangeError);
    expect(() => pLimit(Infinity)).not.toThrow();
  });
});

describe("pMap", () => {
  it("keeps input order and respects concurrency", async () => {
    let active = 0;
    let peak = 0;
    const p = pMap(
      [30, 10, 20, 5],
      async (ms, i) => {
        active++;
        peak = Math.max(peak, active);
        await sleep(ms);
        active--;
        return i;
      },
      { concurrency: 2 }
    );
    await vi.advanceTimersByTimeAsync(200);
    expect(await p).toEqual([0, 1, 2, 3]);
    expect(peak).toBe(2);
  });

  it("handles empty input and sync mappers", async () => {
    expect(await pMap([], async () => 1)).toEqual([]);
    expect(await pMap([1, 2], (n) => n * 2)).toEqual([2, 4]);
  });

  it("stopOnError rejects with the first error and stops starting new calls", async () => {
    const fn = vi.fn(async (n: number) => {
      if (n === 1) throw new Error("boom");
      return n;
    });
    await expect(pMap([0, 1, 2, 3], fn, { concurrency: 1 })).rejects.toThrow("boom");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("stopOnError false runs everything and throws AggregateError", async () => {
    const fn = vi.fn(async (n: number) => {
      if (n % 2) throw new Error(`bad${n}`);
      return n;
    });
    const err = await pMap([0, 1, 2, 3], fn, { stopOnError: false }).catch((e) => e);
    expect(err).toBeInstanceOf(AggregateError);
    expect(err.errors.map((e: Error) => e.message)).toEqual(["bad1", "bad3"]);
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it("aborts without starting new calls", async () => {
    const ac = new AbortController();
    const fn = vi.fn(async (n: number) => {
      if (n === 1) ac.abort();
      return n;
    });
    await expect(pMap([0, 1, 2, 3], fn, { concurrency: 1, signal: ac.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("validates concurrency", async () => {
    await expect(pMap([1], async () => 1, { concurrency: 0 })).rejects.toThrow(RangeError);
  });
});

describe("memoizeAsync", () => {
  it("shares in-flight calls and caches until ttl", async () => {
    const fn = vi.fn(async (n: number) => {
      await sleep(10);
      return n * 2;
    });
    const m = memoizeAsync(fn, { ttl: 1000 });
    const ps = [m(2), m(2), m(3)];
    await vi.advanceTimersByTimeAsync(10);
    expect(await Promise.all(ps)).toEqual([4, 4, 6]);
    expect(fn).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(999);
    await m(2);
    expect(fn).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2);
    const p = m(2);
    await vi.advanceTimersByTimeAsync(10);
    await p;
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not cache rejections", async () => {
    const fn = vi
      .fn<(n: number) => Promise<string>>()
      .mockRejectedValueOnce(new Error("no"))
      .mockResolvedValue("yes");
    const m = memoizeAsync(fn, { ttl: 1000 });
    await expect(m(1)).rejects.toThrow("no");
    await expect(m(1)).resolves.toBe("yes");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("supports a custom key and clear()", async () => {
    const fn = vi.fn(async (a: number, b: number) => a + b);
    const m = memoizeAsync(fn, { key: (a) => String(a) });
    expect(await m(1, 1)).toBe(2);
    expect(await m(1, 99)).toBe(2);
    expect(fn).toHaveBeenCalledTimes(1);
    m.clear("1");
    expect(await m(1, 99)).toBe(100);
    m.clear();
    await m(1, 1);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("caches forever by default", async () => {
    const fn = vi.fn(async () => 1);
    const m = memoizeAsync(fn);
    await m();
    await vi.advanceTimersByTimeAsync(10 ** 9);
    await m();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("fetchWithRetry timeout", () => {
  it("aborts a hung attempt and retries it", async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(
        (_u: unknown, init: RequestInit) =>
          new Promise((_r, reject) =>
            init.signal!.addEventListener("abort", () => reject(init.signal!.reason))
          )
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { timeout: 100, delay: 10 });
    await vi.advanceTimersByTimeAsync(110);
    expect((await p).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("throws TimeoutError when every attempt times out", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const p = fetchWithRetry("/x", undefined, { timeout: 50, attempts: 2, delay: 10 });
    const assertion = expect(p).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(500);
    await assertion;
  });

  it("honours user abort during an attempt", async () => {
    const ac = new AbortController();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const p = fetchWithRetry("/x", undefined, { timeout: 1000, signal: ac.signal });
    const assertion = expect(p).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10);
    ac.abort();
    await assertion;
  });
});
