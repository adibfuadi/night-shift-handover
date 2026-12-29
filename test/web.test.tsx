import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it } from "vitest";
import { HandoverView } from "../web/HandoverView.tsx";

it("renders HTML in source text as plain text", () => {
  const html = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  const markup = renderToStaticMarkup(createElement(HandoverView, {
    data: {
      requestId: "r", morningDate: "2026-05-30", warnings: [], sources: { a: { text: html } },
      items: [{ title: "T", text: `T: ${html}`, action: null, flags: [html], priority: "act", state: "new_tonight", refs: ["a"] }],
    },
  }));
  expect(markup).not.toMatch(/<img|<script/);
  expect(markup).toContain("&lt;script&gt;");
});
