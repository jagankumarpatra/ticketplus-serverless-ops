import type { IncomingMessage, ServerResponse } from "node:http";
import { ApiError, authenticatedUser, handleError, rawBody, readJson, respond } from "./http.js";
import { orderRequestSchema, PaymentService, verifyRequestSchema } from "./payments.js";
import { idempotencyStore, withIdempotency } from "./idempotency.js";

function service() {
  const env = process.env;
  if (!env.BOOKING_SERVICE_URL || !env.INTERNAL_SERVICE_TOKEN || !env.RAZORPAY_TEST_KEY_ID || !env.RAZORPAY_TEST_KEY_SECRET || !env.RAZORPAY_TEST_WEBHOOK_SECRET) throw new Error("Missing payment configuration");
  return new PaymentService({ bookingUrl: env.BOOKING_SERVICE_URL, internalToken: env.INTERNAL_SERVICE_TOKEN,
    testId: env.RAZORPAY_TEST_KEY_ID, testSecret: env.RAZORPAY_TEST_KEY_SECRET, testWebhookSecret: env.RAZORPAY_TEST_WEBHOOK_SECRET,
    liveId: env.RAZORPAY_LIVE_KEY_ID, liveSecret: env.RAZORPAY_LIVE_KEY_SECRET, liveWebhookSecret: env.RAZORPAY_LIVE_WEBHOOK_SECRET });
}
export async function orderHandler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method !== "POST") throw new ApiError(405, "Method not allowed");
    const userId = authenticatedUser(req), input = orderRequestSchema.parse(await readJson(req)), key = req.headers["idempotency-key"];
    if (typeof key !== "string") throw new ApiError(400, "Idempotency-Key is required");
    respond(res, 200, await withIdempotency(idempotencyStore(), `${userId}:order`, key, input, () => service().createOrder(userId, input.target, key)));
  } catch (error) { handleError(res, error); }
}
export async function verifyHandler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method !== "POST") throw new ApiError(405, "Method not allowed");
    const userId = authenticatedUser(req), input = verifyRequestSchema.parse(await readJson(req)), key = req.headers["idempotency-key"];
    if (typeof key !== "string") throw new ApiError(400, "Idempotency-Key is required");
    respond(res, 200, await withIdempotency(idempotencyStore(), `${userId}:verify`, key, input, () => service().verify(userId, input)) as object);
  } catch (error) { handleError(res, error); }
}
export async function webhookHandler(req: IncomingMessage, res: ServerResponse, mode: "test" | "live") {
  try {
    if (req.method !== "POST") throw new ApiError(405, "Method not allowed");
    const signature = req.headers["x-razorpay-signature"];
    if (typeof signature !== "string") throw new ApiError(401, "Missing webhook signature");
    respond(res, 200, await service().webhook(mode, await rawBody(req), signature) as object);
  } catch (error) { handleError(res, error); }
}
