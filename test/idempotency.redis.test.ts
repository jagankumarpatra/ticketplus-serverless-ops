import { createHash, randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { describe, expect, it, vi } from "vitest";
import { withIdempotency } from "../src/idempotency.js";

describe.skipIf(!process.env.TEST_REDIS_URL)("Redis idempotency", () => {
  it("uses a 30-second processing lease and a one-day completed cache", async () => {
    const redis = new Redis(process.env.TEST_REDIS_URL!, { lazyConnect: true }); await redis.connect();
    const user = randomUUID(), key = `key_${randomUUID()}`;
    const redisKey = `idemp:${createHash("sha256").update(`${user}:${key}`).digest("hex")}`;
    let release!: () => void;
    const operation = vi.fn(async () => { await new Promise<void>((resolve) => { release = resolve; }); return { ok: true }; });
    try {
      const first = withIdempotency(redis, user, key, { target: "seat" }, operation);
      await vi.waitFor(() => expect(release).toBeTypeOf("function"));
      expect(await redis.ttl(redisKey)).toBeGreaterThan(0);
      expect(await redis.ttl(redisKey)).toBeLessThanOrEqual(30);
      await expect(withIdempotency(redis, user, key, { target: "seat" }, operation)).rejects.toMatchObject({ status: 409 });
      release(); await first;
      expect(await redis.ttl(redisKey)).toBeGreaterThan(86000);
      expect(await withIdempotency(redis, user, key, { target: "seat" }, operation)).toEqual({ ok: true });
      expect(operation).toHaveBeenCalledTimes(1);
    } finally { await redis.quit(); }
  }, 30000);
});
