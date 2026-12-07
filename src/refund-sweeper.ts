import { createHash } from "node:crypto";

type Refund = { paymentId: string; amountInr: number; refundAmountPaise?: number; mode: "test" | "live" };
type Config = { bookingUrl: string; internalToken: string; testId: string; testSecret: string; liveId?: string; liveSecret?: string };

/** Retry safely using a stable Razorpay idempotency key for every captured payment. */
export async function sweepRefunds(config: Config, request: typeof fetch = fetch) {
  const base = config.bookingUrl.replace(/\/$/, "");
  const headers = { "content-type": "application/json", "x-internal-service-token": config.internalToken };
  const sweep = await request(`${base}/internal/sweep`, { method: "POST", headers, body: "{}" });
  if (!sweep.ok) throw new Error("Booking sweep failed");
  const response = await request(`${base}/internal/refunds/pending`, { headers });
  if (!response.ok) throw new Error("Pending refund lookup failed");
  const { refunds } = await response.json() as { refunds: Refund[] };
  let processed = 0, failed = 0;
  for (const refund of refunds) {
    const id = refund.mode === "live" ? config.liveId : config.testId;
    const secret = refund.mode === "live" ? config.liveSecret : config.testSecret;
    try {
      if (!id || !secret) throw new Error(`Missing ${refund.mode} Razorpay credentials`);
      const refundAmountPaise = refund.refundAmountPaise ?? refund.amountInr * 100;
      if (!Number.isSafeInteger(refund.amountInr) || refund.amountInr <= 0 || !Number.isSafeInteger(refundAmountPaise) || refundAmountPaise <= 0 || refundAmountPaise > refund.amountInr * 100) throw new Error("Invalid refund amount");
      const key = `ticketplus_${createHash("sha256").update(refund.paymentId).digest("hex")}`;
      const result = await request(`https://api.razorpay.com/v1/payments/${encodeURIComponent(refund.paymentId)}/refund`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
          "X-Refund-Idempotency": key }, body: JSON.stringify({ amount: refundAmountPaise }),
      });
      if (!result.ok) throw new Error(`Razorpay refund failed (${result.status})`);
      const data = await result.json() as { id?: string; status?: string };
      if (!data.id || data.status !== "processed") throw new Error("Refund not yet processed");
      const saved = await request(`${base}/internal/refunds/${encodeURIComponent(refund.paymentId)}/result`, {
        method: "POST", headers, body: JSON.stringify({ success: true, refundId: data.id }),
      });
      if (!saved.ok) throw new Error("Refund result could not be recorded");
      processed++;
    } catch {
      failed++;
      const saved = await request(`${base}/internal/refunds/${encodeURIComponent(refund.paymentId)}/result`, {
        method: "POST", headers, body: JSON.stringify({ success: false, error: "Refund attempt failed or is pending" }),
      });
      if (!saved.ok) throw new Error("Refund failure could not be recorded");
    }
  }
  return { processed, failed };
}
