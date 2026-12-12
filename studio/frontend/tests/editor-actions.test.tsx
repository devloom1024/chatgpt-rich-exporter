// @vitest-environment jsdom
import { act, useState, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StudioProject } from "@core/contracts";
import { addPageToSection, createEmptyProject, movePageInProject } from "@core/project";
import { TooltipProvider } from "@refolio/ui/components/tooltip";
import { EDITOR_BODY_MIN_WIDTH, getEditorPaneLayout, getPageTocMaxWidth, OUTLINE_PANE, PAGE_TOC_PANE } from "../src/lib/pane-width";
import { extractPageHeadings } from "../src/lib/page-outline";
import { EditorView } from "../src/views/EditorView";

const page = {
  id: "page",
  title: "测试页面",
  blocks: [
    { id: "h1-dup", kind: "markdown" as const, markdown: "# 测试页面" },
    { id: "h2-intro", kind: "markdown" as const, markdown: "## 第一节：基础概念" },
    { id: "block", kind: "markdown" as const, markdown: "测试正文\n\n```py\n# 代码注释不是标题\n```" },
    { id: "h3-sub", kind: "markdown" as const, markdown: "### 1.1 **核心要点**" },
    { id: "hidden-blk", kind: "markdown" as const, markdown: "## 跳过章节", included: false }
  ]
};
const nextPage = { id: "next", title: "下一页", blocks: [{ id: "next-block", kind: "markdown" as const, markdown: "下一页正文" }] };
const project: StudioProject = { ...createEmptyProject("测试项目"), sections: [{ id: "section", title: "测试分组", pages: [page, nextPage] }] };
const noop = () => {};

function TestEditor({ onOpenExportModal }: { onOpenExportModal: () => void }) {
  type EditorProps = ComponentProps<typeof EditorView>;
  const [mode, setMode] = useState<EditorProps["rightPanelMode"]>("closed");
  const [selection, setSelection] = useState<EditorProps["editingBlockRef"]>(null);
  const [activePageId, setActivePageId] = useState(page.id);
  const [collapsed, setCollapsed] = useState(false);
  const [currentProject, setProject] = useState(project);
  return (
    <TooltipProvider>
      <EditorView
        project={collapsed ? { ...currentProject, sections: currentProject.sections.map((section) => ({ ...section, collapsed: true })) } : currentProject}
        sourcesMap={{}}
        sourcesList={[]}
        assetUrlMap={{}}
        activePageId={activePageId}
        editingBlockRef={selection}
        rightPanelMode={mode}
        saveState="idle"
        lastSavedAt={null}
        hideHiddenBlocks={false}
        outlineOpen
        onChangeRightPanelMode={setMode}
        onEditBlock={(pageId, blockId) => {
          setSelection({ pageId, blockId });
          setMode("inspector");
        }}
        onOpenExportModal={onOpenExportModal}
        onToggleOutline={noop}
        onToggleHideHidden={noop}
        onSelectPage={setActivePageId}
        onSelectBlock={noop}
        onAddSection={noop}
        onRenameSection={noop}
        onToggleSectionCollapsed={() => setCollapsed((value) => !value)}
        onReorderSection={noop}
        onDeleteSection={noop}
        onAddPage={(sectionId, afterPageId) => {
          const result = addPageToSection(currentProject, sectionId, "新页面", [], afterPageId);
          setProject(result.project);
          setActivePageId(result.page.id);
        }}
        onRenamePage={noop}
        onDeletePage={noop}
        onMovePage={(pageId, sectionId, index) => setProject((previous) => movePageInProject(previous, pageId, sectionId, index))}
        onAddFirstSection={noop}
        onAddBlockToPage={noop}
        onUpdateBlock={noop}
        onToggleBlockIncluded={noop}
        onRemoveBlock={noop}
        onReorderBlock={noop}
        onMergeBlockWithPrev={noop}
        onSplitMarkdownBlock={noop}
        onSplitGalleryBlock={noop}
        onConvertBlockToEditable={noop}
        onAddMessageToCurrentPage={noop}
        onAddMessageAsNewPage={noop}
        onOpenQuickInit={noop}
        onOpenSourceInLibrary={noop}
        onTriggerImport={noop}
      />
    </TooltipProvider>
  );
}

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => vi.unstubAllGlobals());

it("keeps source insertion in the header and opens export directly from the outline", async () => {
  const onExport = vi.fn();
  await withEditor(onExport, async (container) => {
    const toolbar = container.querySelector('[aria-label="编辑器操作"]');
    expect(Array.from(toolbar!.querySelectorAll("button"), (button) => button.getAttribute("aria-label"))).toEqual([
      "切换到阅读模式",
      "插入素材"
    ]);

    const outline = container.querySelector<HTMLElement>('[aria-label="项目目录大纲"]')!;
    await act(async () => getButton(outline, "导出项目").click());
    expect(onExport).toHaveBeenCalledOnce();
  });
});

it("returns focus to the block menu trigger after closing the inspector", async () => {
  await withEditor(noop, async (container) => {
    const trigger = getButton(container, "打开内容块操作菜单");
    await openMenu(trigger);
    await act(async () => getMenuItem("右侧属性与溯源").click());

    const panel = container.querySelector('[role="region"][aria-label="块属性"]');
    expect(document.activeElement).toBe(panel);
    await pressKey(panel!, "Escape");
    expect(container.querySelector('[role="region"][aria-label="块属性"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

it("restores the legacy outline preference and supports keyboard adjustment and reset", async () => {
  localStorage.setItem(OUTLINE_PANE.key, "302");
  try {
    await withEditor(noop, async (container) => {
      const handle = container.querySelector<HTMLElement>('[role="separator"][aria-label="调整目录栏宽度"]')!;
      expect(handle.tabIndex).toBe(0);
      expect(handle.getAttribute("aria-valuenow")).toBe("302");
      await pressKey(handle, "ArrowRight");
      expect(handle.getAttribute("aria-valuenow")).toBe("318");
      expect(localStorage.getItem(OUTLINE_PANE.key)).toBe("318");
      await pressKey(handle, "0");
      expect(handle.getAttribute("aria-valuenow")).toBe("256");
      expect(localStorage.getItem(OUTLINE_PANE.key)).toBeNull();
    });
  } finally {
    localStorage.removeItem(OUTLINE_PANE.key);
  }
});

it("fits both editor side panes around the minimum document width and restores the requested sizes with room", () => {
  const narrow = getEditorPaneLayout(1080, true, true, 360, 480);
  const wide = getEditorPaneLayout(1440, true, true, 360, 480);
  expect(1080 - narrow.outlineWidth - narrow.panelWidth).toBe(EDITOR_BODY_MIN_WIDTH);
  expect(narrow.outlineMax).toBe(narrow.outlineWidth);
  expect(narrow.panelMax).toBe(narrow.panelWidth);
  expect(wide.outlineWidth).toBe(360);
  expect(wide.panelWidth).toBe(480);
});

it("opens and dismisses the group menu from the keyboard without hovering", async () => {
  await withEditor(noop, async (container) => {
    const trigger = getButton(container, "更多分组操作 测试分组");
    await openMenu(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const rename = getMenuItem("重命名分组");
    await act(async () => vi.waitFor(() => expect(document.activeElement).toBe(rename)));

    await pressKey(rename, "Escape");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await act(async () => vi.waitFor(() => expect(document.activeElement).toBe(trigger)));
  });
});

it("keeps rapid group title clicks as disclosure and starts renaming from the group menu", async () => {
  await withEditor(noop, async (container) => {
    const title = [...container.querySelectorAll("button")].find((button) => button.textContent === "测试分组")!;
    await act(async () => title.click());
    expect(outlinePageTitles(container)).toEqual([]);
    expect(title.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      title.click();
      title.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(outlinePageTitles(container)).toEqual([page.title, nextPage.title]);
    expect(title.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('input[aria-label="分组名称"]')).toBeNull();

    await openMenu(getButton(container, "更多分组操作 测试分组"));
    await act(async () => getMenuItem("重命名分组").click());
    expect(container.querySelector<HTMLInputElement>('input[aria-label="分组名称"]')?.value).toBe("测试分组");
  });
});

it("adds a page after the clicked row and exposes only rename and delete in the page menu", async () => {
  await withEditor(noop, async (container) => {
    await act(async () => getButton(container, `在 ${page.title} 下方新建页面`).click());
    expect(outlinePageTitles(container)).toEqual([page.title, "新页面", nextPage.title]);
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("新页面");

    await openMenu(getButton(container, `更多页面操作 ${nextPage.title}`));
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
    expect(items).toEqual(["重命名页面", "删除页面"]);
  });
});

it("reorders pages from the drag handle while keeping the action buttons separate", async () => {
  await withEditor(noop, async (container) => {
    const buttons = [...container.querySelectorAll('button[aria-label^="更多页面操作"]')];
    const firstRow = buttons[0]!.closest(".studio-outline-row")!;
    const secondRow = buttons[1]!.closest(".studio-outline-row")!;
    const handle = secondRow.querySelector('[draggable="true"]')!;
    expect(handle).not.toBeNull();
    const transfer = { setData: vi.fn(), setDragImage: vi.fn(), getData: () => nextPage.id };

    await act(async () => {
      const event = new MouseEvent("dragstart", { bubbles: true });
      Object.defineProperty(event, "dataTransfer", { value: transfer });
      handle.dispatchEvent(event);
    });
    expect(transfer.setData).toHaveBeenCalledWith("text/plain", nextPage.id);

    await act(async () => {
      const event = new MouseEvent("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: transfer });
      firstRow.dispatchEvent(event);
    });
    expect(outlinePageTitles(container)).toEqual([nextPage.title, page.title]);
  });
});

it("keeps one current page and resets the document scroll position when switching", async () => {
  await withEditor(noop, async (container) => {
    const getCurrentPage = () => [...container.querySelectorAll('[aria-current="page"]')].map((element) => element.textContent);
    expect(getCurrentPage()).toEqual([page.title]);

    const documentPane = container.querySelector<HTMLElement>(".studio-canvas-document")!;
    documentPane.scrollTop = 200;
    const nextPageButton = [...container.querySelectorAll("button")].find((button) => button.textContent === nextPage.title)!;
    await act(async () => nextPageButton.click());
    expect(getCurrentPage()).toEqual([nextPage.title]);
    const nextDocumentPane = container.querySelector<HTMLElement>(".studio-canvas-document")!;
    expect(nextDocumentPane.scrollTop).toBe(0);
    expect(nextDocumentPane.textContent).toContain(nextPage.blocks[0]!.markdown);

    const collapseButton = getButton(container, "折叠分组 测试分组");
    expect(collapseButton.getAttribute("aria-expanded")).toBe("true");
    await act(async () => collapseButton.click());
    expect(getButton(container, "展开分组 测试分组").getAttribute("aria-expanded")).toBe("false");
  });
});

it("extracts headings while skipping duplicate H1 and fenced code comments, and toggles between edit and read modes with TOC", async () => {
  expect(extractPageHeadings(page, { includeHidden: false }).map((h) => ({ level: h.level, depth: h.depth, text: h.text }))).toEqual([
    { level: 2, depth: 0, text: "第一节：基础概念" },
    { level: 3, depth: 1, text: "1.1 核心要点" }
  ]);

  await withEditor(noop, async (container) => {
    // Edit mode renders right-side TOC alongside editable controls
    const editToc = container.querySelector<HTMLElement>('aside[aria-label="本页目录"]');
    expect(editToc).not.toBeNull();
    expect(Array.from(editToc!.querySelectorAll("button"), (b) => b.textContent)).toEqual([
      "第一节：基础概念",
      "1.1 核心要点",
      "跳过章节"
    ]);
    expect(container.querySelector('input[aria-label="当前页标题"]')).not.toBeNull();

    // Opening right panel hides the TOC to avoid overlap
    await act(async () => getButton(container, "插入素材").click());
    expect(container.querySelector('aside[aria-label="本页目录"]')).toBeNull();

    // Switching to read mode closes the panel, hides editing chrome and skipped blocks, and keeps TOC visible
    await act(async () => getButton(container, "切换到阅读模式").click());
    expect(container.querySelector('[role="region"][aria-label="插入素材"]')).toBeNull();
    expect(container.querySelector('input[aria-label="当前页标题"]')).toBeNull();
    expect(container.querySelector('button[aria-label="打开内容块操作菜单"]')).toBeNull();
    expect(container.querySelector('button[aria-label="插入素材"]')).toBeNull();

    const readToc = container.querySelector<HTMLElement>('aside[aria-label="本页目录"]');
    expect(readToc).not.toBeNull();
    expect(Array.from(readToc!.querySelectorAll("button"), (b) => b.textContent)).toEqual([
      "第一节：基础概念",
      "1.1 核心要点"
    ]);

    // Switching back to edit mode restores editable controls
    await act(async () => getButton(container, "切换到编辑模式").click());
    expect(container.querySelector('input[aria-label="当前页标题"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="插入素材"]')).not.toBeNull();
  });
});

it("resizes the page TOC divider with keyboard, clamps to protect reading width, and resets on 0", async () => {
  expect(getPageTocMaxWidth(1118)).toBe(298);
  expect(getPageTocMaxWidth(1400)).toBe(PAGE_TOC_PANE.max);
  expect(getPageTocMaxWidth(960)).toBe(PAGE_TOC_PANE.min);

  localStorage.removeItem(PAGE_TOC_PANE.key);
  try {
    await withEditor(noop, async (container) => {
      const handle = container.querySelector<HTMLElement>('[role="separator"][aria-label="调整本页目录宽度"]')!;
      expect(handle).not.toBeNull();
      expect(handle.getAttribute("aria-valuenow")).toBe(String(PAGE_TOC_PANE.initial));

      // Moving start-edge divider left widens the right-side TOC
      await pressKey(handle, "ArrowLeft");
      expect(handle.getAttribute("aria-valuenow")).toBe(String(PAGE_TOC_PANE.initial + 16));
      expect(localStorage.getItem(PAGE_TOC_PANE.key)).toBe(String(PAGE_TOC_PANE.initial + 16));

      await pressKey(handle, "0");
      expect(handle.getAttribute("aria-valuenow")).toBe(String(PAGE_TOC_PANE.initial));
      expect(localStorage.getItem(PAGE_TOC_PANE.key)).toBeNull();
    });
  } finally {
    localStorage.removeItem(PAGE_TOC_PANE.key);
  }
});

async function withEditor(onExport: () => void, check: (container: HTMLElement) => Promise<void>) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    await act(async () => root.render(<TestEditor onOpenExportModal={onExport} />));
    await check(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
}

function outlinePageTitles(container: HTMLElement) {
  return [...container.querySelectorAll('button[aria-label^="更多页面操作"]')]
    .map((button) => button.closest(".studio-outline-row")?.querySelector("button")?.textContent);
}

function getButton(container: HTMLElement, label: string) {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(button, label).not.toBeNull();
  return button!;
}

function getMenuItem(label: string) {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    .find((element) => element.textContent?.trim() === label);
  expect(item, label).toBeDefined();
  return item!;
}

async function openMenu(button: HTMLButtonElement) {
  await act(async () => button.focus());
  await pressKey(button, "ArrowDown");
}

async function pressKey(element: Element, key: string) {
  await act(async () => element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
}
