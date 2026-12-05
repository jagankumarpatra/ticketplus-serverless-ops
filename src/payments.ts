import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { z } from "zod";
import { paymentTargetSchema, validatePaymentTargetResponseSchema } from "@ticketplus/contracts";
import { ApiError } from "./http.js";

type Target = z.infer<typeof paymentTargetSchema>;
type Mode = "test" | "live";
type StoredOrder = { razorpayOrderId: string; userId: string; purpose: Target["purpose"]; targetId: string; slotIndexes: number[]; amountInr: number; mode: Mode };
const storedOrderSchema = z.object({ razorpayOrderId: z.string().min(1), userId: z.string().regex(/^[a-f0-9]{24}$/i), purpose: z.enum(["SOLO_BOOKING", "SPLIT_SHARE"]),
  targetId: z.string().regex(/^[a-f0-9]{24}$/i), slotIndexes: z.array(z.number().int().nonnegative()), amountInr: z.number().int().positive().safe(), mode: z.enum(["test", "live"]) });
type ProviderPayment = { id: string; order_id: string | null; status: string; amount: number | string; currency: string };
type Provider = { create: (amount: number, receipt: string) => Promise<{ id: string }>; fetch: (paymentId: string) => Promise<ProviderPayment> };
export type PaymentConfig = { bookingUrl: string; internalToken: string; testId: string; testSecret: string; testWebhookSecret: string;
  liveId?: string; liveSecret?: string; liveWebhookSecret?: string };
export const orderRequestSchema = z.object({ target: paymentTargetSchema });
export const verifyRequestSchema = z.object({ razorpayOrderId: z.string().min(1).max(100), razorpayPaymentId: z.string().min(1).max(100), razorpaySignature: z.string().regex(/^[a-f0-9]{64}$/i) });
export function toRazorpaySubunits(amountInr: number) {
  if (!Number.isSafeInteger(amountInr) || amountInr < 1 || !Number.isSafeInteger(amountInr * 100)) throw new ApiError(400, "Invalid INR amount");
  return amountInr * 100;
}
export function verifyHmac(secret: string, body: string | Buffer, signature: string) {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}
function keyFor(config: PaymentConfig, mode: Mode) {
  const id = mode === "test" ? config.testId : config.liveId;
  const secret = mode === "test" ? config.testSecret : config.liveSecret;
  if (!id || !secret) throw new ApiError(503, "Payment mode unavailable");
  return { id, secret };
}
function makeProvider(config: PaymentConfig, mode: Mode): Provider {
  const { id, secret } = keyFor(config, mode);
  const client = new Razorpay({ key_id: id, key_secret: secret });
  return { create: async (amount, receipt) => client.orders.create({ amount, currency: "INR", receipt }),
    fetch: async (paymentId) => client.payments.fetch(paymentId) };
}

export class PaymentService {
  constructor(private readonly config: PaymentConfig, private readonly request: typeof fetch = fetch,
    private readonly provider: (mode: Mode) => Provider = (mode) => makeProvider(config, mode)) {}
  private async booking(path: string, method = "GET", body?: object) {
    const response = await this.request(new URL(path, this.config.bookingUrl), { method, headers: { "content-type": "application/json", "x-internal-service-token": this.config.internalToken },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new ApiError(response.status === 404 ? 404 : response.status === 409 ? 409 : 502, "Booking service rejected the request");
    return response.json();
  }
  private async byKey(userId: string, key: string): Promise<StoredOrder | undefined> {
    try { return storedOrderSchema.parse(await this.booking(`/internal/payments/orders/by-key?userId=${encodeURIComponent(userId)}&key=${encodeURIComponent(key)}`)); }
    catch (error) { if (error instanceof ApiError && error.status === 404) return undefined; throw error; }
  }
  private assertTarget(order: StoredOrder, userId: string, target: Target) {
    const slots = target.purpose === "SPLIT_SHARE" ? target.slotIndexes : [];
    if (order.userId !== userId || order.purpose !== target.purpose || order.targetId !== target.targetId || JSON.stringify(order.slotIndexes) !== JSON.stringify(slots)) throw new ApiError(409, "Idempotency key belongs to another request");
  }
  async createOrder(userId: string, target: Target, key: string) {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw new ApiError(400, "Invalid idempotency key");
    const prior = await this.byKey(userId, key);
    if (prior) { this.assertTarget(prior, userId, target); return { orderId: prior.razorpayOrderId, amountInr: prior.amountInr, currency: "INR", mode: prior.mode, keyId: keyFor(this.config, prior.mode).id }; }
    const validated = validatePaymentTargetResponseSchema.parse(await this.booking("/internal/payments/validate-target", "POST", { userId, target }));
    const amount = toRazorpaySubunits(validated.amountInr);
    const liveConfigured = Boolean(this.config.liveId || this.config.liveSecret || this.config.liveWebhookSecret);
    const liveReady = Boolean(this.config.liveId && this.config.liveSecret && this.config.liveWebhookSecret);
    if (!validated.isGuest && liveConfigured && !liveReady) throw new ApiError(503, "Live payment configuration is incomplete");
    const mode: Mode = !validated.isGuest && liveReady ? "live" : "test";
    const providerOrder = await this.provider(mode).create(amount, `tp_${randomUUID().replace(/-/g, "")}`);
    let saved: StoredOrder;
    try { saved = storedOrderSchema.parse(await this.booking("/internal/payments/orders", "POST", { razorpayOrderId: providerOrder.id, userId, target, amountInr: validated.amountInr, mode, idempotencyKey: key })); }
    catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      const existing = await this.byKey(userId, key); if (!existing) throw error;
      this.assertTarget(existing, userId, target); saved = existing;
    }
    this.assertTarget(saved, userId, target);
    return { orderId: saved.razorpayOrderId, amountInr: saved.amountInr, currency: "INR", mode: saved.mode, keyId: keyFor(this.config, saved.mode).id };
  }
  private async order(orderId: string) { return storedOrderSchema.parse(await this.booking(`/internal/payments/orders/${encodeURIComponent(orderId)}`)); }
  private async settle(order: StoredOrder, paymentId: string) {
    const payment = await this.provider(order.mode).fetch(paymentId);
    if (payment.id !== paymentId || payment.order_id !== order.razorpayOrderId || payment.status !== "captured" ||
        payment.currency !== "INR" || Number(payment.amount) !== toRazorpaySubunits(order.amountInr)) throw new ApiError(409, "Payment is not captured or does not match the order");
    const target: Target = order.purpose === "SPLIT_SHARE" ? { purpose: "SPLIT_SHARE", targetId: order.targetId, slotIndexes: order.slotIndexes } : { purpose: "SOLO_BOOKING", targetId: order.targetId };
    return this.booking("/internal/payments/settle", "POST", { razorpayOrderId: order.razorpayOrderId, razorpayPaymentId: paymentId,
      userId: order.userId, amountInr: order.amountInr, mode: order.mode, target });
  }
  async verify(userId: string, input: z.infer<typeof verifyRequestSchema>) {
    const order = await this.order(input.razorpayOrderId);
    if (order.userId !== userId) throw new ApiError(403, "Order belongs to another user");
    if (!verifyHmac(keyFor(this.config, order.mode).secret, `${order.razorpayOrderId}|${input.razorpayPaymentId}`, input.razorpaySignature)) throw new ApiError(401, "Invalid payment signature");
    return this.settle(order, input.razorpayPaymentId);
  }
  async webhook(mode: Mode, raw: Buffer, signature: string) {
    const secret = mode === "test" ? this.config.testWebhookSecret : this.config.liveWebhookSecret;
    if (!secret || !verifyHmac(secret, raw, signature)) throw new ApiError(401, "Invalid webhook signature");
    let body: unknown; try { body = JSON.parse(raw.toString("utf8")); } catch { throw new ApiError(400, "Invalid webhook JSON"); }
    const event = z.object({ event: z.string(), payload: z.object({ payment: z.object({ entity: z.object({ id: z.string(), order_id: z.string() }) }).optional() }).optional() }).parse(body);
    if (event.event !== "payment.captured") return { ignored: true };
    const payment = event.payload?.payment?.entity;
    if (!payment) throw new ApiError(400, "Missing payment payload");
    const order = await this.order(payment.order_id);
    if (order.mode !== mode) throw new ApiError(403, "Webhook mode mismatch");
    return this.settle(order, payment.id);
  }
}
