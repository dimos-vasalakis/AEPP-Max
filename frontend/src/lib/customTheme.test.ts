import { describe, expect, it } from "vitest";
import {
  BASE_COLORS,
  customThemesCss,
  isDarkColors,
  MAX_THEME_NAME,
  parseCustomThemes,
  parseThemeCode,
  themeCode,
} from "./customTheme";

describe("custom themes", () => {
  it("tells dark from light by the background", () => {
    expect(isDarkColors(BASE_COLORS.dark)).toBe(true);
    expect(isDarkColors(BASE_COLORS.light)).toBe(false);
  });

  it("keeps valid themes and drops malformed ones", () => {
    const good = { id: "custom-abc123", name: "Δοκιμή", colors: BASE_COLORS.dark };
    const badColor = { ...good, id: "custom-bad", colors: { ...BASE_COLORS.dark, bg: "red; } body{" } };
    const badId = { ...good, id: 'x"] {}' };
    expect(parseCustomThemes([good, badColor, badId, null, 3])).toEqual([good]);
    expect(parseCustomThemes("nope")).toEqual([]);
  });

  it("gives a theme saved before the agent color the panel's", () => {
    const older: Record<string, string> = { ...BASE_COLORS.dark };
    delete older.agent;
    const [theme] = parseCustomThemes([{ id: "custom-old", name: "Παλιό", colors: { ...older, panel: "#123456" } }]);
    expect(theme.colors.agent).toBe("#123456");
    expect(customThemesCss([theme])).toContain("--agent-bg:#123456");
  });

  it("emits one rule per theme, keyed on its id", () => {
    const css = customThemesCss([{ id: "custom-abc123", name: "Δοκιμή", colors: BASE_COLORS.light }]);
    expect(css).toContain('[data-theme="custom-abc123"]{');
    expect(css).toContain("--bg:#ffffff");
    expect(css).toContain("color-scheme:light");
  });
});

describe("theme codes", () => {
  it("carry a theme's name and colors there and back", () => {
    const theme = { name: "Νυχτερινό 🌙", colors: { ...BASE_COLORS.light, accent: "#ABCDEF" } };
    const code = themeCode(theme);
    expect(code).toMatch(/^AEPP1\.[0-9a-f]{72}\.[A-Za-z0-9_-]+$/);
    expect(parseThemeCode(`  ${code}\n`)).toEqual({ name: theme.name, colors: { ...theme.colors, accent: "#abcdef" } });
  });

  it("reject anything else", () => {
    const code = themeCode({ name: "α", colors: BASE_COLORS.dark });
    expect(parseThemeCode(code.slice(0, 40))).toBeNull();
    expect(parseThemeCode(code.replace(/^AEPP1/, "AEPP2"))).toBeNull();
    expect(parseThemeCode(code.replace(/\.[^.]*$/, ".}{;"))).toBeNull();
    expect(parseThemeCode("γεια")).toBeNull();
  });

  it("never cut an emoji in half when they cut a long name", () => {
    const name = "α".repeat(MAX_THEME_NAME - 1) + "🌙🌙";
    const parsed = parseThemeCode(themeCode({ name, colors: BASE_COLORS.dark }))?.name ?? "";
    expect(Array.from(parsed)).toHaveLength(MAX_THEME_NAME);
    expect(parsed.endsWith("🌙")).toBe(true);
    const stored = parseCustomThemes([{ id: "custom-a1", name, colors: BASE_COLORS.dark }]);
    expect(stored[0]?.name).toBe(parsed);
  });

  it("give a nameless code the default name", () => {
    expect(parseThemeCode(themeCode({ name: "", colors: BASE_COLORS.dark }))?.name).toBe("Δικό μου θέμα");
  });
});
