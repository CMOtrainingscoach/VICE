import { describe, expect, it } from "vitest";
import { coerceBrandExtractPayload } from "@/lib/brand/brand-from-audit-ai";

describe("coerceBrandExtractPayload", () => {
  it("normalises nested keys, tone-of-voice, rgb colours and type metrics", () => {
    const coerced = coerceBrandExtractPayload({
      brand_kit: {
        brand_name: "Zeus Athletics",
        tone_of_voice: "Direct en motiverend",
        colors: [{ name: "Primair", color: "rgb(139, 69, 19)", role: "primair" }],
        typography: { h1: { size: "48 / 56", fontFamily: "Oswald", fontWeight: 600 } },
      },
    }) as {
      brandName?: string;
      voice?: string;
      colors?: { name: string; hex: string; role: string }[];
      typography?: { h1?: { family?: string; size?: string; lineHeight?: string; weight?: string } };
    };

    expect(coerced.brandName).toBe("Zeus Athletics");
    expect(coerced.voice).toBe("Direct en motiverend");
    expect(coerced.colors).toEqual([{ name: "Primair", hex: "#8B4513", role: "primary" }]);
    expect(coerced.typography?.h1).toMatchObject({
      family: "Oswald",
      size: "48",
      lineHeight: "56",
      weight: "600",
    });
  });
});