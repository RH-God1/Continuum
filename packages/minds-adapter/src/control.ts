export interface MindsRuntimeControlOptions {
  readonly maxCallsPerWindow: number;
  readonly windowMs: number;
}

export interface MindsRuntimeControlStatus {
  readonly enabled: boolean;
  readonly killReason: string | null;
  readonly callsInWindow: number;
  readonly maxCallsPerWindow: number;
  readonly windowMs: number;
}

const validateOptions = (
  options: MindsRuntimeControlOptions,
): MindsRuntimeControlOptions => {
  if (
    !Number.isSafeInteger(options.maxCallsPerWindow) ||
    options.maxCallsPerWindow < 1 ||
    options.maxCallsPerWindow > 10_000
  ) {
    throw new Error('maxCallsPerWindow must be between 1 and 10000');
  }
  if (
    !Number.isSafeInteger(options.windowMs) ||
    options.windowMs < 1_000 ||
    options.windowMs > 86_400_000
  ) {
    throw new Error('windowMs must be between one second and one day');
  }
  return Object.freeze({ ...options });
};

export class MindsRuntimeControl {
  readonly #options: MindsRuntimeControlOptions;
  readonly #attempts: number[] = [];
  #enabled = true;
  #killReason: string | null = null;

  constructor(options: MindsRuntimeControlOptions) {
    this.#options = validateOptions(options);
  }

  disable(reason: string): void {
    const normalized = reason.trim();
    if (normalized.length === 0 || normalized.length > 512) {
      throw new Error('kill-switch reason must contain 1 to 512 characters');
    }
    this.#enabled = false;
    this.#killReason = normalized;
  }

  enable(): void {
    this.#enabled = true;
    this.#killReason = null;
  }

  authorizeAttempt(nowMs: number): void {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
      throw new Error('runtime clock must be a non-negative safe integer');
    }
    if (!this.#enabled) {
      throw new Error(
        `MINDS_KILL_SWITCH_ACTIVE: ${this.#killReason ?? 'disabled'}`,
      );
    }
    const cutoff = nowMs - this.#options.windowMs;
    while ((this.#attempts[0] ?? Number.POSITIVE_INFINITY) <= cutoff) {
      this.#attempts.shift();
    }
    if (this.#attempts.length >= this.#options.maxCallsPerWindow) {
      throw new Error('MINDS_LOCAL_RATE_LIMIT_EXCEEDED');
    }
    this.#attempts.push(nowMs);
  }

  status(nowMs: number): MindsRuntimeControlStatus {
    const cutoff = nowMs - this.#options.windowMs;
    const callsInWindow = this.#attempts.filter(
      (attempt) => attempt > cutoff,
    ).length;
    return Object.freeze({
      enabled: this.#enabled,
      killReason: this.#killReason,
      callsInWindow,
      maxCallsPerWindow: this.#options.maxCallsPerWindow,
      windowMs: this.#options.windowMs,
    });
  }
}
