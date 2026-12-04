import { evaluate } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import * as runtime from "react/jsx-runtime";
import type { ComponentType } from "react";
import { mdxComponents } from "../components/MdxComponents";

export async function compileMdx(source: string): Promise<ComponentType> {
  const widgetImports = new Map<string, string>();
  let prepared = source.replace(
    /^import\s+\{[^}]+\}\s+from\s+["']\.\.?\/runtime\/components\.js["'];?\s*\n?/gm,
    ""
  );
  prepared = prepared.replace(
    /^import\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+from\s+["']\.\.?\/(assets\/widgets\/[^"']+\.js)["'];?\s*\n?/gm,
    (_full, varName: string, assetPath: string) => {
      widgetImports.set(varName, assetPath);
      return "";
    }
  );
  for (const [varName, assetPath] of widgetImports) {
    prepared = prepared.split(`data={${varName}}`).join(`src={${JSON.stringify(assetPath)}}`);
  }

  const result = await evaluate(prepared, {
    ...runtime,
    remarkPlugins: [remarkGfm],
    useMDXComponents: () => mdxComponents
  });
  return result.default as ComponentType;
}
