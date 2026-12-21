import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

const MAX_LEN = 128;
const SAFE = /^[A-Za-z0-9._-]+$/;

export function createRequestIdMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    let id = req.get("x-request-id") || req.get("x-correlation-id") || "";
    if (!id || id.length > MAX_LEN || !SAFE.test(id)) {
      id = crypto.randomUUID();
    }
    (req as Request & { requestId?: string }).requestId = id;
    res.setHeader("X-Request-Id", id);
    next();
  };
}
