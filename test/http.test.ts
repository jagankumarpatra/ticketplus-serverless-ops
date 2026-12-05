import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import jwt from "jsonwebtoken";
import { expect, it } from "vitest";
import { authenticatedUser } from "../src/http.js";

it("derives the identity only from a valid signed JWT, never a forwarded user header", () => {
  process.env.JWT_SECRET = "http-test-secret-at-least-32-characters";
  const userId = "0123456789abcdef01234567";
  const req = Readable.from([]) as IncomingMessage;
  req.headers = { authorization: `Bearer ${jwt.sign({}, process.env.JWT_SECRET, { subject: userId, algorithm: "HS256" })}`, "x-user-id": "ffffffffffffffffffffffff" };
  expect(authenticatedUser(req)).toBe(userId);
  req.headers.authorization = "Bearer invalid";
  expect(() => authenticatedUser(req)).toThrow("Invalid or expired token");
});
