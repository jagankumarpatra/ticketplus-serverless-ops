import type { IncomingMessage, ServerResponse } from "node:http";
import { Receiver } from "@upstash/qstash";
import { sweepRefunds } from "../../src/refund-sweeper.js";

export const config = { api: { bodyParser: false }, maxDuration: 60 };
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") { res.writeHead(405).end(); return; }
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY, nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
  const url = process.env.QSTASH_SWEEPER_URL, signature = req.headers["upstash-signature"];
  if (!currentSigningKey || !nextSigningKey || !url || typeof signature !== "string") { res.writeHead(401).end(); return; }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const body = Buffer.concat(chunks).toString("utf8");
  try {
    const verified = await new Receiver({ currentSigningKey, nextSigningKey }).verify({ signature, body, url });
    if (!verified) { res.writeHead(401).end(); return; }
  } catch { res.writeHead(401).end(); return; }
  try {
    const { BOOKING_SERVICE_URL, INTERNAL_SERVICE_TOKEN, RAZORPAY_TEST_KEY_ID, RAZORPAY_TEST_KEY_SECRET } = process.env;
    if (!BOOKING_SERVICE_URL || !INTERNAL_SERVICE_TOKEN || !RAZORPAY_TEST_KEY_ID || !RAZORPAY_TEST_KEY_SECRET) throw new Error("Missing sweeper configuration");
    const result = await sweepRefunds({ bookingUrl: BOOKING_SERVICE_URL, internalToken: INTERNAL_SERVICE_TOKEN,
      testId: RAZORPAY_TEST_KEY_ID, testSecret: RAZORPAY_TEST_KEY_SECRET,
      liveId: process.env.RAZORPAY_LIVE_KEY_ID, liveSecret: process.env.RAZORPAY_LIVE_KEY_SECRET });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
  } catch (error) { console.error(error); res.writeHead(500).end(); }
}
