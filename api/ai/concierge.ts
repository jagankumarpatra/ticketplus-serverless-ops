import type { IncomingMessage, ServerResponse } from "node:http";
import { conciergeRequestSchema } from "@ticketplus/contracts";
import { geminiModel, runConcierge } from "../../src/concierge.js";
import { ApiError, authenticatedUser, handleError, readJson, respond } from "../../src/http.js";

export const config = { maxDuration: 15 };
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method !== "POST") throw new ApiError(405, "Method not allowed");
    const userId = authenticatedUser(req), input = conciergeRequestSchema.parse(await readJson(req));
    const { GEMINI_API_KEY, GEMINI_MODEL, BOOKING_SERVICE_URL, INTERNAL_SERVICE_TOKEN } = process.env;
    if (!GEMINI_API_KEY || !BOOKING_SERVICE_URL || !INTERNAL_SERVICE_TOKEN) throw new ApiError(503, "Assistant is unavailable");
    const result = await runConcierge({ userId, message: input.message, bookingUrl: BOOKING_SERVICE_URL, internalToken: INTERNAL_SERVICE_TOKEN },
      geminiModel(GEMINI_API_KEY, GEMINI_MODEL || "gemini-2.5-flash"));
    respond(res, 200, result);
  } catch (error) { handleError(res, error); }
}
