import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/http.js";
import { PaymentService, verifyHmac } from "../src/payments.js";

const userId = "0123456789abcdef01234567", holdId = "0123456789abcdef01234568";
const target = { purpose: "SOLO_BOOKING" as const, targetId: holdId };
const config = { bookingUrl: "https://booking.test", internalToken: "internal", testId: "test-key", testSecret: "test-secret", testWebhookSecret: "webhook-secret", liveId: "live-key", liveSecret: "live-secret" };

function setup(isGuest = true, liveWebhookSecret?: string) {
  let stored: Record<string, unknown> | undefined, settled = false, capture = true, created = 0;
  const modes: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/by-key")) return stored ? Response.json(stored) : new Response(null, { status: 404 });
    if (url.pathname.endsWith("/validate-target")) return Response.json({ amountInr: 500, isGuest, expiresAt: "2030-01-01T00:00:00.000Z", serverNow: "2029-01-01T00:00:00.000Z" });
    if (url.pathname === "/internal/payments/orders" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      stored = { razorpayOrderId: body.razorpayOrderId, userId: body.userId, purpose: body.target.purpose,
        targetId: body.target.targetId, slotIndexes: [], amountInr: body.amountInr, mode: body.mode };
      return Response.json(stored);
    }
    if (url.pathname.startsWith("/internal/payments/orders/")) return stored ? Response.json(stored) : new Response(null, { status: 404 });
    if (url.pathname.endsWith("/settle")) { const duplicate = settled; settled = true; return Response.json({ paymentId: "pay_test", status: "CAPTURED", duplicate }); }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const provider = (mode: "test" | "live") => ({
    create: async (amount: number) => { modes.push(mode); expect(amount).toBe(50_000); created++; return { id: "order_test" }; },
    fetch: async (paymentId: string) => ({ id: paymentId, order_id: "order_test", status: capture ? "captured" : "authorized", amount: 50_000, currency: "INR" }),
  });
  return { service: new PaymentService({ ...config, liveWebhookSecret }, request, provider), modes, created: () => created, uncapture: () => { capture = false; } };
}
describe("payment security and idempotency", () => {
  it("keeps guest payments in test mode and settles callback plus webhook once", async () => {
    const { service, modes, created } = setup();
    expect(await service.createOrder(userId, target, "request_123")).toMatchObject({ orderId: "order_test", amountInr: 500, mode: "test" });
    await service.createOrder(userId, target, "request_123");
    expect(created()).toBe(1); expect(modes).toEqual(["test"]);
    const signature = createHmac("sha256", "test-secret").update("order_test|pay_test").digest("hex");
    const body = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_test", order_id: "order_test" } } } }));
    const webhookSignature = createHmac("sha256", "webhook-secret").update(body).digest("hex");
    const results = await Promise.all([
      service.verify(userId, { razorpayOrderId: "order_test", razorpayPaymentId: "pay_test", razorpaySignature: signature }),
      service.webhook("test", body, webhookSignature),
    ]) as { duplicate: boolean }[];
    expect(results.map((result) => result.duplicate).sort()).toEqual([false, true]);
  });
  it("rejects wrong users, bad signatures, wrong webhook modes, and uncaptured payments", async () => {
    const { service, uncapture } = setup(); await service.createOrder(userId, target, "request_456");
    const signature = createHmac("sha256", "test-secret").update("order_test|pay_test").digest("hex");
    await expect(service.verify(holdId, { razorpayOrderId: "order_test", razorpayPaymentId: "pay_test", razorpaySignature: signature })).rejects.toMatchObject({ status: 403 });
    await expect(service.verify(userId, { razorpayOrderId: "order_test", razorpayPaymentId: "pay_test", razorpaySignature: "0".repeat(64) })).rejects.toMatchObject({ status: 401 });
    await expect(service.webhook("live", Buffer.from("{}"), "0".repeat(64))).rejects.toBeInstanceOf(ApiError);
    uncapture(); await expect(service.verify(userId, { razorpayOrderId: "order_test", razorpayPaymentId: "pay_test", razorpaySignature: signature })).rejects.toMatchObject({ status: 409 });
    expect(verifyHmac("secret", "body", "abcd")).toBe(false);
  });
  it("requires a complete live configuration for non-guests", async () => {
    await expect(setup(false).service.createOrder(userId, target, "request_live1")).rejects.toMatchObject({ status: 503 });
    const complete = setup(false, "live-webhook-secret");
    expect(await complete.service.createOrder(userId, target, "request_live2")).toMatchObject({ mode: "live", keyId: "live-key" });
    expect(complete.modes).toEqual(["live"]);
  });
});
