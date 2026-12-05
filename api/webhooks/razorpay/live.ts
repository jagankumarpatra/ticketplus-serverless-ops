import type { IncomingMessage, ServerResponse } from "node:http";
import { webhookHandler } from "../../../src/payment-handlers.js";
export default (req: IncomingMessage, res: ServerResponse) => webhookHandler(req, res, "live");
