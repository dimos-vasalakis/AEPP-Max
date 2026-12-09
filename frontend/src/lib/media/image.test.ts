import { describe, expect, it } from "vitest";
import { MAX_IMAGES, MAX_SIDE, fitSize } from "./image";

describe("fitSize", () => {
  it("shrinks the longest side to MAX_SIDE", () => {
    expect(MAX_SIDE).toBe(1600);
    expect(MAX_IMAGES).toBe(3);
    expect(fitSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitSize(1000, 3000)).toEqual({ width: 533, height: 1600 });
  });

  it("never enlarges a small image", () => {
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
