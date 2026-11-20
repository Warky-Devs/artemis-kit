/**
 * Configuration options for the WaitUntil function
 */
interface WaitUntilOptions {
  /** Maximum time to wait in milliseconds before timing out (default: 5000ms) */
  timeout?: number;
  /** Interval between condition checks in milliseconds (default: 100ms) */
  interval?: number;
}

/**
 * Asynchronously waits until a condition is met or times out
 * @param condition - Function that returns true when the wait condition is satisfied
 * @param options - Configuration options for timeout and check interval
 * @throws {Error} When the timeout period is exceeded
 * @returns Promise that resolves when the condition is met
 * @example
 * await WaitUntil(() => someElement.isVisible(), { timeout: 10000 });
 */
export const WaitUntil = async (
  condition: () => boolean,
  options?: WaitUntilOptions
): Promise<void> =>
  new Promise((resolve, reject) => {
    const interval = setInterval(() => {
      if (!condition()) {
        return;
      }
      clearInterval(interval);
      resolve();
    }, options?.interval ?? 100);

    setTimeout(() => {
      clearInterval(interval);
      reject(Error("Wait Timeout"));
    }, options?.timeout ?? 5000);
  });

/**
 * Creates a debounced version of a function that delays its execution
 * until after the specified wait time has elapsed since the last call
 */
export const debounce = <T extends (...args: any[]) => any>(
  func: T,
  wait: number
): ((...args: Parameters<T>) => void) => {
  let timeoutId: ReturnType<typeof setTimeout>;

  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => func(...args), wait);
  };
};

/**
 * Creates a throttled version of a function that executes at most once
 * during the specified interval
 */
export const throttle = <T extends (...args: any[]) => any>(
  func: T,
  limit: number
): ((...args: Parameters<T>) => void) => {
  let inThrottle = false;

  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      func(...args);
      inThrottle = true;
      setTimeout(() => (inThrottle = false), limit);
    }
  };
};

/**
 * Measures the execution time of an async function
 */
export const measureTime = async <T>(
  fn: () => Promise<T>
): Promise<{ result: T; duration: number }> => {
  const start = performance.now();
  const result = await fn();
  const duration = performance.now() - start;
  return { result, duration };
};

const abortError = (signal?: AbortSignal): Error => {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
};

/**
 * Resolves after `ms` milliseconds. Rejects with an `AbortError` when the
 * signal is aborted (immediately if it is already aborted).
 */
export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export interface RetryOptions {
  /** Total attempts including the first (default 3) */
  attempts?: number;
  /** Base delay in ms (default 500) */
  delay?: number;
  /** Delay strategy (default "fixed") */
  backoff?: "fixed" | "exponential";
  /** Exponential growth factor (default 2) */
  factor?: number;
  /** Upper bound for a single delay in ms */
  maxDelay?: number;
  /** Random reduction of the delay, 0..1 (default 0): delay * (1 - jitter * random) */
  jitter?: number;
  /** Return false to stop retrying and throw the error immediately */
  shouldRetry?: (error: unknown, attempt: number) => boolean | Promise<boolean>;
  /** Called before waiting for the next attempt */
  onRetry?: (error: unknown, attempt: number, nextDelay: number) => void;
  /** Aborts waiting and further attempts */
  signal?: AbortSignal;
}

const computeDelay = (attempt: number, o: RetryOptions): number => {
  const base = o.delay ?? 500;
  let d =
    o.backoff === "exponential" ? base * (o.factor ?? 2) ** (attempt - 1) : base;
  if (o.maxDelay !== undefined) d = Math.min(d, o.maxDelay);
  const jitter = Math.min(1, Math.max(0, o.jitter ?? 0));
  if (jitter > 0) d = d * (1 - jitter * Math.random());
  return Math.max(0, d);
};

/**
 * Runs `fn` until it succeeds or attempts are exhausted. Throws the last
 * error; non-retryable errors (per `shouldRetry`) throw immediately.
 * `attempt` is 1-based.
 */
export const retry = async <T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> => {
  const attempts = Math.max(1, Math.floor(options.attempts ?? 3));
  for (let attempt = 1; ; attempt++) {
    if (options.signal?.aborted) throw abortError(options.signal);
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= attempts) throw error;
      if (options.signal?.aborted) throw abortError(options.signal);
      if (options.shouldRetry && !(await options.shouldRetry(error, attempt))) {
        throw error;
      }
      const nextDelay = computeDelay(attempt, options);
      options.onRetry?.(error, attempt, nextDelay);
      await sleep(nextDelay, options.signal);
    }
  }
};

export interface FetchWithRetryOptions extends RetryOptions {
  /** HTTP statuses that trigger a retry (default 502, 503, 504) */
  retryStatuses?: number[];
}

class RetryableStatusError extends Error {
  constructor(public response: Response) {
    super(`HTTP ${response.status}`);
  }
}

/**
 * `fetch` with retries on thrown network errors and retryable statuses
 * (default 502/503/504). Other statuses, including 4xx, are returned
 * immediately. When retries are exhausted on a retryable status the last
 * Response is returned (not thrown); exhausted network errors throw the last
 * error. `init.signal` is used for aborting unless `options.signal` is set.
 */
export const fetchWithRetry = async (
  url: RequestInfo | URL,
  init?: RequestInit,
  options: FetchWithRetryOptions = {}
): Promise<Response> => {
  const statuses = options.retryStatuses ?? [502, 503, 504];
  const signal = options.signal ?? init?.signal ?? undefined;
  try {
    return await retry(
      async () => {
        const res = await fetch(url, init);
        if (statuses.includes(res.status)) throw new RetryableStatusError(res);
        return res;
      },
      {
        ...options,
        signal,
        shouldRetry: (error, attempt) =>
          options.shouldRetry ? options.shouldRetry(error, attempt) : true,
      }
    );
  } catch (error) {
    if (error instanceof RetryableStatusError) return error.response;
    throw error;
  }
};

/**
 * Wraps `fn` so concurrent callers share one in-flight promise. The slot is
 * cleared when the promise settles (fulfilled or rejected).
 */
export const singleFlight = <A extends unknown[], T>(
  fn: (...args: A) => Promise<T>
): ((...args: A) => Promise<T>) => {
  let inflight: Promise<T> | null = null;
  return (...args: A) => {
    if (!inflight) {
      inflight = Promise.resolve()
        .then(() => fn(...args))
        .finally(() => {
          inflight = null;
        });
    }
    return inflight;
  };
};
