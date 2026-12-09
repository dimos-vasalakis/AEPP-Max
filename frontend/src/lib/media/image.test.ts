import { describe, expect, it } from "vitest";
import { MAX_IMAGES, MAX_SIDE, fitSize, pastedImages } from "./image";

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

describe("pastedImages", () => {
  const image = new File(["x"], "a.png", { type: "image/png" });
  const clipboard = (text: string, files: File[]) => ({ files, getData: () => text });

  it("takes the images of a pasted screenshot", () => {
    expect(pastedImages(clipboard("", [image]))).toEqual([image]);
  });

  it("leaves text alone, even with a picture of it alongside (Word, Excel)", () => {
    expect(pastedImages(clipboard("ΓΡΑΨΕ x", [image]))).toEqual([]);
  });

  it("skips files that aren't images", () => {
    const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
    expect(pastedImages(clipboard("", [pdf]))).toEqual([]);
  });
});
