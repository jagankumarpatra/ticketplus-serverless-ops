import { createHash, randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { ApiError } from "./http.js";

type Store = { set: (key: string, value: string, mode: "EX", ttl: number, condition: "NX") => Promise<unknown>;
  get: (key: string) => Promise<string | null>; eval: (script: string, count: number, ...args: string[]) => Promise<unknown> };
const doneScript = "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('set',KEYS[1],ARGV[2],'EX',ARGV[3]) else return nil end";
const releaseScript = "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
export async function withIdempotency<T>(store: Store, userId: string, key: string, body: object, operation: () => Promise<T>): Promise<T> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw new ApiError(400, "Invalid idempotency key");
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const redisKey = `idemp:${hash(`${userId}:${key}`)}`, requestHash = hash(JSON.stringify(body));
  const processing = JSON.stringify({ status: "PROCESSING", requestHash, token: randomUUID() });
  if (!(await store.set(redisKey, processing, "EX", 30, "NX"))) {
    const raw = await store.get(redisKey);
    if (!raw) throw new ApiError(409, "Request is being retried; try again");
    let record: { status?: string; requestHash?: string; body?: T };
    try { record = JSON.parse(raw); } catch { throw new ApiError(503, "Idempotency state unavailable"); }
    if (record.requestHash !== requestHash) throw new ApiError(409, "Idempotency key belongs to another request");
    if (record.status === "DONE" && record.body !== undefined) return record.body;
    throw new ApiError(409, "Request is already processing");
  }
  try {
    const result = await operation();
    await store.eval(doneScript, 1, redisKey, processing, JSON.stringify({ status: "DONE", requestHash, statusCode: 200, body: result }), "86400");
    return result;
  } catch (error) {
    await store.eval(releaseScript, 1, redisKey, processing);
    throw error;
  }
}
let redis: Redis | undefined;
export function idempotencyStore(): Store {
  if (!process.env.REDIS_URL) throw new ApiError(503, "Payment idempotency is unavailable");
  if (!redis) { redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 }); redis.on("error", (error) => console.error("Idempotency store error", error.message)); }
  return redis;
}
