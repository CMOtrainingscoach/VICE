import { describe, expect, it } from "vitest";
import { emptyLayoutDocument } from "@/lib/website/editor-schema";
import { exportElementorJson } from "@/lib/website/export-elementor";

describe("exportElementorJson", () => {
  it("produces elementor section array", () => {
    const doc = emptyLayoutDocument();
    const json = exportElementorJson(doc);
    const parsed = JSON.parse(json) as unknown[];
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
    const section = parsed[0] as { elType?: string };
    expect(section.elType).toBe("section");
  });
});
