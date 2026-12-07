import { describe, expect, it, vi } from "vitest";
import { sweepRefunds } from "../src/refund-sweeper.js";

describe("refund sweeper", () => {
  it("uses the exact partial amount from a cancellation without exceeding the payment", async () => {
    let amount = 0;
    const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/internal/refunds/pending")) return Response.json({ refunds: [{ paymentId: "pay_partial", amountInr: 101, refundAmountPaise: 1010, mode: "test" }] });
      if (url.includes("api.razorpay.com")) { amount = (JSON.parse(String(init?.body)) as { amount: number }).amount; return Response.json({ id: "rfnd_partial", status: "processed" }); }
      return Response.json({ ok: true });
    }) as typeof fetch;
    expect(await sweepRefunds({ bookingUrl: "https://booking.test", internalToken: "token", testId: "id", testSecret: "secret" }, request)).toEqual({ processed: 1, failed: 0 });
    expect(amount).toBe(1010);
  });
  it("uses a stable idempotency key and records processed refunds", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.endsWith("/internal/refunds/pending")) return Response.json({ refunds: [{ paymentId: "pay_abc", amountInr: 333, mode: "test" }] });
      if (url.includes("api.razorpay.com")) return Response.json({ id: "rfnd_abc", status: "processed" });
      return Response.json({ ok: true });
    }) as typeof fetch;
    const config = { bookingUrl: "https://booking.test", internalToken: "token", testId: "id", testSecret: "secret" };
    expect(await sweepRefunds(config, request)).toEqual({ processed: 1, failed: 0 });
    await sweepRefunds(config, request);
    const refunds = calls.filter((call) => call.url.includes("api.razorpay.com"));
    expect(refunds[0].init?.body).toBe('{"amount":33300}');
    expect(new Headers(refunds[0].init?.headers).get("X-Refund-Idempotency")).toBe(new Headers(refunds[1].init?.headers).get("X-Refund-Idempotency"));
    expect(calls.some((call) => call.url.endsWith("/result") && String(call.init?.body).includes('"success":true'))).toBe(true);
  });
  it("records a failed attempt when Razorpay is unavailable", async () => {
    const calls: RequestInit[] = [];
    const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input); if (init) calls.push(init);
      if (url.endsWith("/internal/refunds/pending")) return Response.json({ refunds: [{ paymentId: "pay_1", amountInr: 1, mode: "test" }] });
      if (url.includes("api.razorpay.com")) return new Response(null, { status: 500 });
      return Response.json({ ok: true });
    }) as typeof fetch;
    expect(await sweepRefunds({ bookingUrl: "https://booking.test", internalToken: "token", testId: "id", testSecret: "secret" }, request)).toEqual({ processed: 0, failed: 1 });
    expect(calls.some((call) => String(call.body).includes('"success":false'))).toBe(true);
  });
});
