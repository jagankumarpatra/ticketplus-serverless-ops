import { expect, it, vi } from "vitest";
import { withIdempotency } from "../src/idempotency.js";

it("serializes requests, caches completed responses, and rejects key reuse for another target", async () => {
  const values = new Map<string, string>(); const ttls: number[] = [];
  const store = {
    set: async (key: string, value: string, mode: "EX", ttl: number, condition: "NX") => {
      expect(mode).toBe("EX"); expect(condition).toBe("NX");
      if (values.has(key)) return null; values.set(key, value); ttls.push(ttl); return "OK";
    },
    get: async (key: string) => values.get(key) ?? null,
    eval: async (script: string, _count: number, ...args: string[]) => {
      const [key, expected, result, ttl] = args; if (values.get(key) !== expected) return 0;
      if (script.includes("'set'")) { values.set(key, result); ttls.push(Number(ttl)); return "OK"; }
      values.delete(key); return 1;
    },
  };
  let release!: () => void;
  const operation = vi.fn(async () => { await new Promise<void>((resolve) => { release = resolve; }); return { orderId: "order1" }; });
  const first = withIdempotency(store, "user", "request_123", { target: "seat1" }, operation);
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  await expect(withIdempotency(store, "user", "request_123", { target: "seat1" }, operation)).rejects.toMatchObject({ status: 409 });
  release(); expect(await first).toEqual({ orderId: "order1" });
  expect(await withIdempotency(store, "user", "request_123", { target: "seat1" }, operation)).toEqual({ orderId: "order1" });
  await expect(withIdempotency(store, "user", "request_123", { target: "seat2" }, operation)).rejects.toMatchObject({ status: 409 });
  expect(operation).toHaveBeenCalledTimes(1); expect(ttls).toEqual([30, 86400]);
});
