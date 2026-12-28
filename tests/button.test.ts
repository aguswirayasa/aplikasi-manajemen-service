import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("button composition", () => {
  it("marks every Button rendered as a Link as non-native", () => {
    const linkButtons: Array<{ file: string; nativeButton: string | undefined }> = [];

    for (const file of [...sourceFiles(join(process.cwd(), "app")), ...sourceFiles(join(process.cwd(), "components"))]) {
      const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === "Button") {
          const render = node.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText(source) === "render");
          const rendered = render?.initializer && ts.isJsxExpression(render.initializer) ? render.initializer.expression : undefined;
          const renderedTag = rendered && (ts.isJsxElement(rendered) ? rendered.openingElement.tagName : ts.isJsxSelfClosingElement(rendered) ? rendered.tagName : undefined);
          if (renderedTag?.getText(source) === "Link") {
            const native = node.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText(source) === "nativeButton");
            linkButtons.push({ file, nativeButton: native?.initializer?.getText(source) });
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }

    expect(linkButtons.length).toBeGreaterThan(0);
    expect(linkButtons.filter(({ nativeButton }) => nativeButton !== "{false}")).toEqual([]);
  });
});
