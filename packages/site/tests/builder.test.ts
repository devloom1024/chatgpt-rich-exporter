import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_CONFIG, type SourceConversation, type StudioProject } from "@core/contracts";
import { buildStaticSite, compileSiteTemplate, parseSiteThemePack, relativeHref, SITE_TEMPLATE_STARTERS, slugify } from "../src";

const sampleHash = "a".repeat(64);

function makeSampleProject(overrides: Partial<StudioProject> = {}): StudioProject {
  return {
    schemaVersion: 3,
    id: "proj-physics",
    title: "初中物理互动教程",
    description: "用可视化组件与公式理解电学核心概念",
    slug: "physics-guide",
    publishStatus: "published",
    tags: ["物理", "互动课程"],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-15T08:00:00Z",
    sections: [
      {
        id: "sec-1",
        title: "第一章 电流与电路",
        pages: [
          {
            id: "page-1",
            title: "电流的形成",
            summary: "认识电荷定向移动与电流方向",
            included: true,
            blocks: [
              {
                id: "b-md",
                kind: "markdown",
                markdown: "## 核心定义\n\n电荷定向移动形成电流，公式为 $I = Q / t$。\n\n### 方向约定\n\n正电荷定向移动方向为电流方向。"
              },
              {
                id: "b-hidden",
                kind: "markdown",
                included: false,
                markdown: "这段隐藏内容不应出现在静态网页中"
              },
              {
                id: "b-code",
                kind: "code",
                language: "ts",
                filename: "ohm.ts",
                code: "export const current = (v: number, r: number) => v / r;"
              },
              {
                id: "b-formula",
                kind: "formula",
                latex: "I = \\frac{U}{R}",
                display: "block"
              },
              {
                id: "b-table",
                kind: "table",
                headers: ["物理量", "单位"],
                rows: [["电流 I", "安培 (A)"], ["电压 U", "伏特 (V)"]]
              },
              {
                id: "b-callout",
                kind: "callout",
                variant: "tip",
                title: "记忆技巧",
                markdown: "电流表必须**串联**在电路中。"
              },
              {
                id: "b-img",
                kind: "image",
                src: "assets/images/circuit.png",
                assetHash: sampleHash,
                alt: "基础电路图",
                caption: "闭合开关后灯泡发光"
              },
              {
                id: "b-svg",
                kind: "svg",
                title: "安全示意图",
                markup: '<svg viewBox="0 0 20 20"><script>alert(1)</script><circle cx="10" cy="10" r="8" onclick="evil()"/></svg>'
              },
              {
                id: "b-dil",
                kind: "dil-widget",
                title: "可调电阻实验台",
                interactive: {
                  kind: "dil",
                  code: "DIL.render(__dil.jsx('div', {}))",
                  fallbackMarkdown: "拖动滑块观察电流表读数变化"
                }
              }
            ]
          },
          {
            id: "page-2",
            title: "欧姆定律实验",
            included: true,
            blocks: [
              { id: "b-2", kind: "markdown", markdown: "## 控制变量法\n\n保持电阻不变测量电流与电压。" }
            ]
          },
          {
            id: "page-draft",
            title: "未完成草稿页",
            included: false,
            blocks: [
              { id: "b-3", kind: "markdown", markdown: "草稿内容" }
            ]
          }
        ]
      }
    ],
    ...overrides
  };
}

describe("packages/site 静态教程站编译器", () => {
  it("publishes project marks in single-project, index and portal pages using relocatable paths", () => {
    const logoHash = "d".repeat(64);
    const path = `assets/media/${logoHash}.png`;
    const project = makeSampleProject({ logo: { assetHash: logoHash, mime: "image/png" } });
    const config = { ...DEFAULT_SITE_CONFIG, basePath: "/docs/" };
    const single = buildStaticSite({ config, projects: [project], sources: {} });
    expect(single.diskAssetRefs).toContainEqual({ path, assetHash: logoHash, mime: "image/png" });
    expect(single.files.find((file) => file.path === "index.html")?.content).toContain(`src="./${path}"`);
    expect(single.files.find((file) => file.path === "physics-guide/index.html")?.content).toContain(`src="../${path}"`);

    const sibling = makeSampleProject({ id: "other", slug: "old-project", title: "旧项目" });
    const portal = buildStaticSite({ config, projects: [project, sibling], sources: {} });
    const home = portal.files.find((file) => file.path === "index.html")?.content;
    expect(home).toContain(`src="./${path}"`);
    expect(home).toContain('site-project-initial" aria-hidden="true">旧</span>');
  });

  it("applies a portable theme to all page types without changing reader URLs or the search index", () => {
    const project = makeSampleProject();
    const original = buildStaticSite({ config: DEFAULT_SITE_CONFIG, projects: [project], sources: {} });
    const image = {
      mime: "image/png",
      base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/uoAAAAAASUVORK5CYII="
    };
    const theme = parseSiteThemePack({
      version: 1, id: "field-notes", name: "实验笔记", preset: "editorial",
      tokens: { accentColor: "#6436c5", background: { light: "#fafaff", dark: "#11111a" }, contentWidth: 880 },
      css: ".site-hero h1 { letter-spacing: 0; }", logo: image, cover: image
    });
    const result = buildStaticSite({
      config: { ...DEFAULT_SITE_CONFIG, basePath: "/docs/", themeId: theme.id, customThemes: [theme] },
      projects: [project], sources: {}
    });
    const file = (path: string) => result.files.find((entry) => entry.path === path)?.content;
    const readingPath = result.manifest.projects[0]!.firstPagePath!;
    expect(result.manifest.theme).toBe("editorial");
    expect(result.manifest.themeId).toBe(theme.id);
    expect(result.manifest.projects[0]!.firstPagePath).toBe(original.manifest.projects[0]!.firstPagePath);
    expect(file("search-index.json")).toBe(original.files.find((entry) => entry.path === "search-index.json")?.content);
    expect(file("assets/theme.css")).toContain("--site-content-width: 880px");
    expect(file("assets/theme.css")).toContain("light-dark(#fafaff, #11111a)");
    expect(file("assets/theme.css")).toContain(theme.css);
    expect(file("assets/theme-logo.png")).toBeInstanceOf(Uint8Array);
    expect(file("assets/theme-cover.png")).toBeInstanceOf(Uint8Array);
    expect(file("index.html")).toContain('src="./assets/theme-cover.png"');
    expect(file(readingPath)).toContain('href="../../assets/theme.css"');
    expect(file(readingPath)).toContain('src="../../assets/theme-logo.png"');
    expect(file(readingPath)).not.toContain("theme-cover.png");
  });

  it("rejects malformed theme values before rendering theme CSS and assets", () => {
    const pack = { version: 1, id: "notes", name: "Notes", preset: "minimal" };
    expect(() => parseSiteThemePack({ ...pack, tokens: { fontFamily: "serif; }" } })).toThrow("字体");
    expect(() => parseSiteThemePack({ ...pack, logo: { mime: "image/png", base64: "PGh0bWw+" } })).toThrow("Logo");
    expect(() => parseSiteThemePack({ ...pack, version: 2 })).toThrow("版本");
  });

  it("renders each configured page template and keeps links, search and reader components", () => {
    const project = makeSampleProject();
    const sibling = makeSampleProject({ id: "another", slug: "second", title: "另一门课", tags: ["第二门"] });
    const inputs = { projects: [project, sibling], sources: {} };
    const original = buildStaticSite({ ...inputs, config: DEFAULT_SITE_CONFIG });
    const custom = parseSiteThemePack({
      version: 1, id: "custom", name: "自定义布局", preset: "minimal",
      templates: {
        home: '<main class="custom-home">{{heading}}<section class="custom-index">{{content}}{{navigation}}</section></main>',
        project: '<main class="custom-project"><header>{{navigation}}</header>{{heading}}{{content}}</main>',
        article: SITE_TEMPLATE_STARTERS.article.replace('<article class="site-article">', '<article class="site-article custom-reader">')
      }
    });
    const config = { ...DEFAULT_SITE_CONFIG, themeId: custom.id, customThemes: [custom] };
    const themed = buildStaticSite({ ...inputs, config });
    const file = (result: typeof themed, path: string) => String(result.files.find((entry) => entry.path === path)?.content);
    const readDoc = (result: typeof themed, path: string) => new DOMParser().parseFromString(file(result, path), "text/html");
    const path = themed.manifest.projects[0]!.firstPagePath!;
    const home = readDoc(themed, "index.html");
    expect(home.querySelector("main.custom-home .custom-index > .site-project-grid + .site-tag-bar")).not.toBeNull();
    expect(home.querySelector(".site-project-grid a")?.getAttribute("href")).toBe("./physics-guide/index.html");
    const index = readDoc(themed, "physics-guide/index.html");
    expect(index.querySelector(".custom-project > header .site-chapter-index")).not.toBeNull();
    expect(index.querySelector(".site-project-cta")?.getAttribute("href")).toBe(relativeHref("physics-guide/index.html", path));
    const article = readDoc(themed, path);
    expect(article.querySelectorAll("main")).toHaveLength(1);
    expect(article.querySelector(".custom-reader .site-prose [data-dil-island-id]")).not.toBeNull();
    expect(article.querySelector(".custom-reader .site-heading[id]")).not.toBeNull();
    expect(article.querySelector(".custom-reader .site-pager a")).not.toBeNull();
    expect(article.querySelector("#site-outline-drawer .site-toc-link")).not.toBeNull();
    expect(article.querySelector("#site-search-dialog")).not.toBeNull();
    expect(themed.manifest.projects.map((entry) => entry.firstPagePath)).toEqual(
      original.manifest.projects.map((entry) => entry.firstPagePath)
    );
    expect(file(themed, "search-index.json")).toBe(file(original, "search-index.json"));

    const single = buildStaticSite({ config, projects: [project], sources: {} });
    const singleHome = readDoc(single, "index.html");
    expect(singleHome.querySelector(".custom-home .site-chapter-index")).not.toBeNull();
    expect(singleHome.querySelector(".custom-home .site-outline-sections")).not.toBeNull();
    expect(singleHome.querySelector(".custom-project")).toBeNull();
    const singleArticle = readDoc(single, single.manifest.projects[0]!.firstPagePath!);
    expect(singleArticle.querySelector(".site-breadcrumbs a")?.getAttribute("href")).toBe("../index.html");
    expect(singleArticle.querySelector(".site-sidebar-project")?.getAttribute("href")).toBe("../index.html");
    expect(singleArticle.querySelector(".site-brand")?.getAttribute("href")).toBe("../../index.html");
  });

  it("validates template fragments and escapes authored text and attributes", () => {
    const home = SITE_TEMPLATE_STARTERS.home;
    expect(() => compileSiteTemplate("home", home.replace("{{content}}", ""))).toThrow("缺少 {{content}}");
    expect(() => compileSiteTemplate("home", home.replace("{{content}}", "{{heading}}{{content}}"))).toThrow("只能出现一次");
    expect(() => compileSiteTemplate("home", home.replace("{{content}}", "<p>{{content}}</p>"))).toThrow("块级容器");
    expect(() => compileSiteTemplate("home", home.replace("{{content}}", "{{unknown}}"))).toThrow("不支持占位符");
    expect(() => compileSiteTemplate("home", home.replace("</main>", ""))).toThrow("闭合标签");
    expect(() => compileSiteTemplate("home", home.replace("</main>", "<script>console.log(1)</script></main>"))).toThrow("不支持 <script>");
    expect(() => compileSiteTemplate("home", home.replace("{{content}}", '<div onclick="console.log(1)">{{content}}</div>'))).toThrow("不支持 onclick 属性");
    expect(() => compileSiteTemplate("article", SITE_TEMPLATE_STARTERS.article.replace("  {{course}}", "").replace("{{heading}}", "{{heading}}{{course}}"))).toThrow("<main> 外");
    const render = compileSiteTemplate("home", home.replace("{{heading}}", '<p aria-label="a &quot; b">&lt;strong&gt;</p>{{heading}}'));
    expect(render({ heading: "<h1>Title</h1>" })).toContain('<p aria-label="a &quot; b">&lt;strong&gt;</p><h1>Title</h1>');
  });

  it("slugify 与 relativeHref 支持中英文路径和可重定位相对链接", () => {
    expect(slugify("Hello, World! 2026")).toBe("hello-world-2026");
    expect(slugify("第一章：电流与电路")).toBe("第一章-电流与电路");
    expect(relativeHref("physics-guide/sec-1/page-1.html", "assets/site.css")).toBe("../../assets/site.css");
    expect(relativeHref("physics-guide/sec-1/page-1.html", "index.html")).toBe("../../index.html");
  });

  it("单项目模式下首页直接展示教程目录，并正确预渲染全块级内容、DIL 岛屿、SVG 净化与媒体去重", () => {
    const project = makeSampleProject();
    const sources: Record<string, SourceConversation> = {
      "src-1": {
        id: "src-1",
        importedAt: "2026-01-01T00:00:00Z",
        document: {
          id: "src-1",
          title: "ChatGPT 物理备课",
          sourceUrl: "https://chatgpt.com/c/1",
          source: "api-json",
          messages: [],
          assets: [
            {
              id: "img-1",
              kind: "image",
              mime: "image/png",
              localPath: "assets/images/circuit.png",
              assetHash: sampleHash,
              status: "downloaded"
              // content omitted -> disk-backed Go blob ref
            }
          ],
          metadata: { messageCount: 0 }
        }
      }
    };

    const result = buildStaticSite({
      config: {
        ...DEFAULT_SITE_CONFIG,
        title: "Refolio 学院",
        description: "互动学习教程站",
        siteUrl: "https://docs.example.com",
        theme: "editorial",
        accentColor: "#2563eb"
      },
      projects: [project],
      sources,
      publishedAt: "2026-02-01T00:00:00Z"
    });

    expect(result.stats.singleProjectMode).toBe(true);
    expect(result.stats.projectCount).toBe(1);
    expect(result.stats.pageCount).toBe(2); // skipped included:false page
    expect(result.diskAssetRefs).toEqual([
      { path: `assets/media/${sampleHash}.png`, assetHash: sampleHash, mime: "image/png" }
    ]);

    const fileMap = new Map(result.files.map((f) => [f.path, String(f.content)]));
    expect(fileMap.has("index.html")).toBe(true);
    expect(fileMap.has("404.html")).toBe(true);
    expect(fileMap.has("sitemap.xml")).toBe(true);
    expect(fileMap.has("rss.xml")).toBe(true);
    expect(fileMap.has("search-index.json")).toBe(true);
    expect(fileMap.has("assets/search-index.js")).toBe(true);
    expect(fileMap.has("assets/site.css")).toBe(true);
    expect(fileMap.has("assets/site-runtime.js")).toBe(true);

    // Home page directly shows tutorial outline in single-project mode
    const homeHtml = fileMap.get("index.html")!;
    expect(homeHtml).toContain('data-site-theme="editorial"');
    expect(homeHtml).toContain("初中物理互动教程");
    expect(homeHtml).toContain("开始阅读");
    expect(homeHtml).toContain('aria-label="课程目录"');
    const homeDoc = new DOMParser().parseFromString(homeHtml!, "text/html");
    const chapterLink = homeDoc.querySelector(".site-chapter-index a")?.getAttribute("href");
    expect(homeDoc.getElementById(chapterLink!.slice(1))?.querySelector("h2")?.textContent).toBe("第一章 电流与电路");
    expect(homeHtml).toContain("电流的形成");
    expect(homeHtml).not.toContain("未完成草稿页");

    // Theme accent applied in CSS
    expect(fileMap.get("assets/site.css")).toContain("--site-accent: #2563eb");
    expect(fileMap.get("assets/site.css")).toContain("--dil-text: light-dark(#0d0d0d, #ededed);");

    // First tutorial page content checks
    const page1Path = "physics-guide/第一章-电流与电路/电流的形成.html";
    const page1Html = fileMap.get(page1Path)!;
    expect(page1Html).toBeDefined();
    expect(page1Html).not.toContain("这段隐藏内容不应出现在静态网页中");
    expect(page1Html).toContain("核心定义");
    expect(page1Html).toContain("本篇大纲");
    expect(page1Html).toContain('aria-controls="site-nav-drawer"');
    expect(page1Html).toContain('aria-controls="site-outline-drawer"');
    expect(page1Html).toContain('<details class="site-sidebar-group" open>');
    expect(page1Html).toContain('class="site-toc-nav"');
    expect(page1Html).toContain('class="tok-keyword"');
    expect(page1Html).toContain("katex");
    expect(page1Html).toContain('<th scope="col">物理量</th>');
    expect(page1Html).toContain("site-callout-tip");
    expect(page1Html).toContain(`../../assets/media/${sampleHash}.png`);
    expect(page1Html).toContain('data-lightbox-src="../../assets/media/');
    expect(page1Html).toContain('data-dil-island-id="b-dil"');
    expect(page1Html).toContain("拖动滑块观察电流表读数变化");
    // SVG sanitized
    expect(page1Html).not.toContain("<script>alert(1)</script>");
    expect(page1Html).not.toContain("onclick=");
    // Pager links to page 2
    expect(page1Html).toContain("下一篇");
    expect(page1Html).toContain("欧姆定律实验");

    // Search index
    const searchIndex = JSON.parse(fileMap.get("search-index.json")!) as Array<{ title: string; headings: string[] }>;
    expect(searchIndex).toHaveLength(2);
    expect(searchIndex[0]!.headings).toContain("核心定义");

    // Sitemap & RSS
    expect(fileMap.get("sitemap.xml")).toContain("https://docs.example.com/");
    expect(fileMap.get("rss.xml")).toContain("<rss version=\"2.0\">");
  });

  it("多项目模式下首页渲染博客门户卡片网格与标签筛选栏", () => {
    const p1 = makeSampleProject({ id: "p1", title: "物理教程", slug: "physics", tags: ["物理", "基础"] });
    const p2 = makeSampleProject({ id: "p2", title: "TypeScript 指南", slug: "ts-guide", tags: ["编程", "基础"] });

    const result = buildStaticSite({
      config: { ...DEFAULT_SITE_CONFIG, title: "我的知识花园" },
      projects: [p1, p2],
      sources: {}
    });

    expect(result.stats.singleProjectMode).toBe(false);
    expect(result.stats.projectCount).toBe(2);

    const fileMap = new Map(result.files.map((f) => [f.path, String(f.content)]));
    const homeHtml = fileMap.get("index.html")!;
    expect(homeHtml).toContain('data-site-tag-filter="物理"');
    expect(homeHtml).toContain('data-site-tag-filter="编程"');
    expect(homeHtml).toContain("物理教程");
    expect(homeHtml).toContain("TypeScript 指南");
    expect(fileMap.has("physics/index.html")).toBe(true);
    expect(fileMap.has("ts-guide/index.html")).toBe(true);
  });
});
