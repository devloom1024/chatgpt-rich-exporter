import { evaluate } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import * as runtime from "react/jsx-runtime";
import type { ComponentType } from "react";
import { mdxComponents } from "../components/MdxComponents";

export async function compileMdx(source: string): Promise<ComponentType> {
  const sourceWithoutGeneratedRuntimeImport = source.replace(
    /^import \{[^}]+\} from "\.\/runtime\/components";\s*/m,
    ""
  );
  const result = await evaluate(sourceWithoutGeneratedRuntimeImport, {
    ...runtime,
    remarkPlugins: [remarkGfm],
    useMDXComponents: () => mdxComponents
  });
  return result.default as ComponentType;
}
