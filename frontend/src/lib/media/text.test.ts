import { describe, expect, it } from "vitest";
import { insertSpoken } from "./text";

describe("insertSpoken", () => {
  it("joins the words to what is there with a space", () => {
    expect(insertSpoken("ΓΡΑΨΕ", 5, 5, "x")).toEqual({ text: "ΓΡΑΨΕ x", cursor: 7 });
    expect(insertSpoken("α β", 1, 1, "και")).toEqual({ text: "α και β", cursor: 5 });
  });

  it("fills an empty box with the words alone", () => {
    expect(insertSpoken("", 0, 0, "Γεια σου")).toEqual({ text: "Γεια σου", cursor: 8 });
  });

  it("replaces the selected text", () => {
    expect(insertSpoken("ένα δύο τρία", 4, 7, "πέντε")).toEqual({
      text: "ένα πέντε τρία",
      cursor: 9,
    });
  });

  it("adds no space next to whitespace already there", () => {
    expect(insertSpoken("α ", 2, 2, "β")).toEqual({ text: "α β", cursor: 3 });
  });
});
