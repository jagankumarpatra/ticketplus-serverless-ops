import type { IncomingMessage, ServerResponse } from "node:http";
import jwt from "jsonwebtoken";
import { ZodError } from "zod";

export class ApiError extends Error { constructor(public readonly status: number, message: string) { super(message); } }
export async function rawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []; let length = 0;
  for await (const chunk of req) { const buffer = Buffer.from(chunk); length += buffer.length; if (length > 1_000_000) throw new ApiError(413, "Request body too large"); chunks.push(buffer); }
  return Buffer.concat(chunks);
}
export async function readJson(req: IncomingMessage): Promise<unknown> {
  try { return JSON.parse((await rawBody(req)).toString("utf8")); } catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(400, "Invalid JSON"); }
}
export function authenticatedUser(req: IncomingMessage): string {
  const secret = process.env.JWT_SECRET, header = req.headers.authorization;
  if (!secret) throw new Error("JWT_SECRET is required");
  if (!header?.startsWith("Bearer ")) throw new ApiError(401, "Bearer token required");
  try {
    const payload = jwt.verify(header.slice(7), secret, { algorithms: ["HS256"] });
    if (typeof payload === "string" || !payload.sub || !/^[a-f0-9]{24}$/i.test(payload.sub)) throw new Error("Invalid token");
    return payload.sub.toLowerCase();
  } catch { throw new ApiError(401, "Invalid or expired token"); }
}
export function respond(res: ServerResponse, status: number, body: object) { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); }
export function handleError(res: ServerResponse, error: unknown) {
  if (error instanceof ApiError) {
    const code = ({ 400: "VALIDATION_ERROR", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT" } as Record<number, string>)[error.status] ?? "INTERNAL_ERROR";
    respond(res, error.status, { code, message: error.message }); return;
  }
  if (error instanceof ZodError) { respond(res, 400, { code: "VALIDATION_ERROR", message: "Invalid request" }); return; }
  console.error("Internal server error", error instanceof Error ? error.name : "UnknownError");
  respond(res, 500, { code: "INTERNAL_ERROR", message: "Internal server error" });
}
