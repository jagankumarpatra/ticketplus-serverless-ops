import type { IncomingMessage, ServerResponse } from "node:http";

// Liveness only: this does not verify provider credentials or backend connectivity.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET") { res.writeHead(405, { allow: "GET" }).end(); return; }
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ ok: true }));
}
