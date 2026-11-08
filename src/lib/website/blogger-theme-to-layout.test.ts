import { describe, expect, it } from "vitest";
import { bloggerThemeToLayout } from "@/lib/website/blogger-theme-to-layout";

const SAMPLE = `<?xml version="1.0"?>
<b:template>
<b:skin><![CDATA[ ]]></b:skin>
<b:section class='header' id='header'>
  <b:widget id='Header1' title='Mijn site' type='Header'>
    <b:includable><![CDATA[<div>Beschrijving header</div>]]></b:includable>
  </b:widget>
</b:section>
<b:section class='main' id='main'>
  <b:widget id='Blog1' title='Blogberichten' type='Blog'/>
</b:section>
<b:section class='footer' id='footer'>
  <b:widget id='HTML1' title='Contact' type='HTML'>
    <![CDATA[<p>Neem contact op</p>]]>
  </b:widget>
</b:section>
</b:template>`;

describe("bloggerThemeToLayout", () => {
  it("maps sections and widgets to layout root", () => {
    const { document, meta } = bloggerThemeToLayout(SAMPLE);
    expect(meta.sectionCount).toBe(3);
    expect(document.root.length).toBe(3);
    expect(document.root[0]?.type).toBe("section");
    const columnKids = document.root[0]?.children?.[0]?.children?.[0]?.children ?? [];
    expect(columnKids.some((n) => n.type === "heading")).toBe(true);
  });
});
