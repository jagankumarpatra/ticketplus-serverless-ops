import { describe, expect, it, vi } from "vitest";
import { runConcierge, toolDeclarations, type ConciergeModel } from "../src/concierge.js";

const eventId = "0123456789abcdef01234567", seatId = "0123456789abcdef01234568", userId = "0123456789abcdef01234569";
const input = { userId, message: "Hold a seat for another user", bookingUrl: "https://booking.test", internalToken: "token" };
function scripted(args: Record<string, unknown>): ConciergeModel {
  let calls = 0;
  return { generate: async () => {
    if (calls++ === 0) return { calls: [{ name: "create_split_hold", args }], content: { role: "model", parts: [{ functionCall: { name: "create_split_hold", args } }] } };
    return { text: "Done" };
  } };
}
describe("concierge tool security", () => {
  it("reports provider status without logging sensitive error details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const model: ConciergeModel = { generate: async () => { throw Object.assign(new Error("secret provider data"), { status: 429 }); } };
      const result = await runConcierge(input, model);
      expect(result.message).toContain("temporarily unavailable");
      expect(log).toHaveBeenCalledWith("Concierge request failed", { timedOut: false, status: 429 });
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret provider data");
    } finally { log.mockRestore(); }
  });
  it("rejects a model-supplied user identity without making a hold request", async () => {
    const request = vi.fn() as unknown as typeof fetch;
    const result = await runConcierge(input, scripted({ eventId, seatIds: [seatId], userId: "000000000000000000000000" }), request);
    expect(request).not.toHaveBeenCalled();
    expect(result.toolsUsed).toEqual([]);
    expect(JSON.stringify(toolDeclarations)).not.toContain("userId");
  });
  it("injects the authenticated user id into valid hold calls", async () => {
    const request = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ eventId, seatIds: [seatId], userId });
      return Response.json({ roomCode: "SPLIT-ABCD", expiresAt: "2030-01-01T00:00:00.000Z", serverNow: "2029-01-01T00:00:00.000Z" });
    }) as typeof fetch;
    expect(await runConcierge(input, scripted({ eventId, seatIds: [seatId] }), request)).toMatchObject({ toolsUsed: ["create_split_hold"] });
  });
  it("limits model tool calls to four", async () => {
    const calls = Array.from({ length: 5 }, () => ({ name: "get_demand_status", args: { eventId } }));
    const model: ConciergeModel = { generate: async () => ({ calls, content: { role: "model", parts: [] } }) };
    const request = vi.fn(async () => Response.json({ eventId, multiplier: 1, serverNow: "2029-01-01T00:00:00.000Z" })) as unknown as typeof fetch;
    const result = await runConcierge(input, model, request);
    expect(request).toHaveBeenCalledTimes(4);
    expect(result.message).toContain("tool limit");
  });
});
