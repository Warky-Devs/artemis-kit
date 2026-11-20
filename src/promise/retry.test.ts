import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { sleep, retry, fetchWithRetry, singleFlight } from "./index";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sleep", () => {
  it("resolves after ms", async () => {
    const done = vi.fn();
    sleep(100).then(done);
    await vi.advanceTimersByTimeAsync(99);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
  });

  it("rejects with AbortError when aborted", async () => {
    const ac = new AbortController();
    const p = sleep(1000, ac.signal);
    const assertion = expect(p).rejects.toMatchObject({ name: "AbortError" });
    ac.abort();
    await assertion;
  });

  it("rejects immediately if already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(sleep(10, ac.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("retry", () => {
  it("returns on first success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    await expect(retry(fn)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(1);
  });

  it("uses default of 3 attempts and throws the last error", async () => {
    const fn = vi.fn().mockImplementation(async (n: number) => {
      throw new Error(`fail${n}`);
    });
    const p = retry(fn);
    const assertion = expect(p).rejects.toThrow("fail3");
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("uses fixed delays", async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockRejectedValue(new Error("x"));
    const p = retry(fn, {
      attempts: 4,
      delay: 100,
      onRetry: (_e, _a, d) => delays.push(d),
    });
    const assertion = expect(p).rejects.toThrow("x");
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(delays).toEqual([100, 100, 100]);
  });

  it("uses exponential delays capped by maxDelay", async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockRejectedValue(new Error("x"));
    const p = retry(fn, {
      attempts: 5,
      delay: 100,
      backoff: "exponential",
      factor: 2,
      maxDelay: 300,
      onRetry: (_e, _a, d) => delays.push(d),
    });
    const assertion = expect(p).rejects.toThrow("x");
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(delays).toEqual([100, 200, 300, 300]);
  });

  it("keeps jittered delay within bounds", async () => {
    const delays: number[] = [];
    const fn = vi.fn().mockRejectedValue(new Error("x"));
    const p = retry(fn, {
      attempts: 20,
      delay: 100,
      jitter: 0.5,
      onRetry: (_e, _a, d) => delays.push(d),
    });
    const assertion = expect(p).rejects.toThrow("x");
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(delays.length).toBe(19);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(50);
      expect(d).toBeLessThanOrEqual(100);
    }
  });

  it("stops early when shouldRetry returns false (sync and async)", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fatal"));
    await expect(retry(fn, { shouldRetry: () => false })).rejects.toThrow("fatal");
    expect(fn).toHaveBeenCalledTimes(1);

    const fn2 = vi.fn().mockRejectedValue(new Error("fatal2"));
    await expect(
      retry(fn2, { shouldRetry: async () => false })
    ).rejects.toThrow("fatal2");
    expect(fn2).toHaveBeenCalledTimes(1);
  });

  it("succeeds after failures", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("a"))
      .mockResolvedValue("done");
    const p = retry(fn, { delay: 10 });
    await vi.advanceTimersByTimeAsync(10);
    await expect(p).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("aborts during sleep", async () => {
    const ac = new AbortController();
    const fn = vi.fn().mockRejectedValue(new Error("x"));
    const p = retry(fn, { delay: 1000, signal: ac.signal });
    const assertion = expect(p).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10);
    ac.abort();
    await assertion;
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not run when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const fn = vi.fn();
    await expect(retry(fn, { signal: ac.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("fetchWithRetry", () => {
  const res = (status: number) => new Response(null, { status });

  it("retries 503 then succeeds", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(200));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { delay: 10 });
    await vi.advanceTimersByTimeAsync(10);
    expect((await p).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retries thrown network errors", async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(res(200));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { delay: 10 });
    await vi.advanceTimersByTimeAsync(10);
    expect((await p).status).toBe(200);
  });

  it("returns 4xx without retry", async () => {
    const f = vi.fn().mockResolvedValue(res(404));
    vi.stubGlobal("fetch", f);
    expect((await fetchWithRetry("/x")).status).toBe(404);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("returns the last retryable response when exhausted", async () => {
    const f = vi.fn().mockImplementation(async () => res(502));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { attempts: 3, delay: 10 });
    await vi.advanceTimersByTimeAsync(100);
    expect((await p).status).toBe(502);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("throws the last network error when exhausted", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("down"));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { attempts: 2, delay: 10 });
    const assertion = expect(p).rejects.toThrow("down");
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("honours custom retryStatuses", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(429)).mockResolvedValueOnce(res(200));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("/x", undefined, { delay: 10, retryStatuses: [429] });
    await vi.advanceTimersByTimeAsync(10);
    expect((await p).status).toBe(200);
  });
});

describe("singleFlight", () => {
  it("shares one invocation among concurrent callers and runs again after settle", async () => {
    let n = 0;
    const fn = vi.fn(async () => {
      n++;
      await sleep(10);
      return n;
    });
    const sf = singleFlight(fn);
    const ps = [sf(), sf(), sf()];
    await vi.advanceTimersByTimeAsync(10);
    expect(await Promise.all(ps)).toEqual([1, 1, 1]);
    expect(fn).toHaveBeenCalledTimes(1);

    const p2 = sf();
    await vi.advanceTimersByTimeAsync(10);
    expect(await p2).toBe(2);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("propagates rejection to all and resets", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("ok");
    const sf = singleFlight(fn);
    const results = await Promise.allSettled([sf(), sf()]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(fn).toHaveBeenCalledTimes(1);
    await expect(sf()).resolves.toBe("ok");
  });
});
