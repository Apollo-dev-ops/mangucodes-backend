import { describe, expect, it } from "vitest";
import { normalizePage, toPage } from "../server/_core/pagination";

describe("pagination helper", () => {
  it("normalizes page and size", () => {
    expect(normalizePage({ page: 0, pageSize: 0 })).toEqual({ page: 1, pageSize: 1, offset: 0 });
    expect(normalizePage({ page: 2, pageSize: 10 })).toEqual({ page: 2, pageSize: 10, offset: 10 });
    expect(normalizePage({ pageSize: 1000 }).pageSize).toBe(100);
  });

  it("builds a page result", () => {
    const res = toPage(["a", "b"], 5, 1, 2);
    expect(res.items).toEqual(["a", "b"]);
    expect(res.totalPages).toBe(3);
    expect(res.total).toBe(5);
  });
});
