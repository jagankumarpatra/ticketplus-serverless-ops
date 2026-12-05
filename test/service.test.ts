import { expect, it } from "vitest";
import { serviceName } from "../src/index.js";

it("identifies this service", () => expect(serviceName).toBe("ticketplus-serverless-ops"));
