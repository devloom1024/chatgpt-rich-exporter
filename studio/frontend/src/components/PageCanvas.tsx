import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Check,
  Code2,
  Eye,
  EyeOff,
  FilePlus2,
  FolderKanban,
  Library,
  MessageSquareQuote,
  PanelRightOpen,
  Pencil,
  Plus,
  Sigma,
  Sparkles,
  Table2,
  Trash2,
  Upload
} from "lucide-react";
import type {
  PageBlock,
  PageBlockKind,
  ProjectPage,
  ProjectSection,
  SourceConversation,
  StudioProject
} from "@core/contracts";
import {
  materializePageDocument,
  pageBlockToPreviewMessage,
  type NewPageBlockDraft
} from "@core/project";
import { ConversationPreview } from "@runtime/ConversationPreview";
import { hydrateDocumentWithAssets } from "../loaders/importer";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { Textarea } from "@ui/textarea";

type PageCanvasProps = {
  mode: "page" | "overview";
  project: StudioProject;
  activeSection?: ProjectSection;
  activePage?: ProjectPage;
  activeBlockId: string | null;
  sidebarOpen: boolean;
  hideHiddenBlocks: boolean;
  sources: Record<string, SourceConversation>;
  assetUrlMap: Record<string, string>;
  onToggleHideHidden: () => void;
  onSelectPage: (pageId: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onSelectBlock: (pageId: string, blockId: string) => void;
  onEditBlock: (pageId: string, blockId: string) => void;
  onUpdateBlock: (pageId: string, blockId: string, updater: (block: PageBlock) => PageBlock) => void;
  onToggleBlockIncluded: (pageId: string, blockId: string) => void;
  onRemoveBlock: (pageId: string, blockId: string) => void;
  onReorderBlock: (pageId: string, fromIndex: number, toIndex: number) => void;
  onMergeBlockWithPrev: (pageId: string, blockId: string) => void;
  onAddBlockToPage: (pageId: string, draft: NewPageBlockDraft, insertIndex?: number) => void;
  onOpenSourcesDrawer: () => void;
  onAddFirstSection: () => void;
  onOpenQuickInit: () => void;
  onTriggerImport: () => void;
};

const BLOCK_KIND_LABELS: Record<PageBlockKind, { label: string; style: string }> = {
  markdown: { label: "文本", style: "border-border bg-secondary/80 text-foreground" },
  code: { label: "代码", style: "border-indigo-500/20 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300" },
  formula: { label: "公式", style: "border-violet-500/20 bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  table: { label: "表格", style: "border-cyan-500/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300" },
  callout: { label: "卡片", style: "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  image: { label: "图片", style: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  "image-gallery": { label: "图集", style: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  svg: { label: "SVG", style: "border-teal-500/20 bg-teal-500/10 text-teal-700 dark:text-teal-300" },
  "dil-widget": { label: "交互组件", style: "border-pink-500/20 bg-pink-500/10 text-pink-700 dark:text-pink-300" },
  mathml: { label: "MathML", style: "border-orange-500/20 bg-orange-500/10 text-orange-700 dark:text-orange-300" },
  unknown: { label: "未适配", style: "border-border bg-muted text-muted-foreground" }
};

function InlineMarkdownEditor({
  value,
  onChange,
  onDone,
  onOpenDrawer
}: {
  value: string;
  onChange: (next: string) => void;
  onDone: () => void;
  onOpenDrawer: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const supportsFieldSizing = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (!supportsFieldSizing) {
      el.style.height = "auto";
      el.style.height = `${Math.max(72, el.scrollHeight + 4)}px`;
    }
  }, [supportsFieldSizing]);

  useEffect(() => {
    if (supportsFieldSizing) return;
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(72, el.scrollHeight + 4)}px`;
  }, [value, supportsFieldSizing]);

  return (
    <div
      className="rounded-xl border border-primary/50 bg-background/95 p-3 shadow-xs ring-2 ring-primary/10"
      onClick={(e) => e.stopPropagation()}
    >
      <Textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
            e.preventDefault();
            onDone();
          }
        }}
        spellCheck={false}
        aria-label="原地编辑 Markdown"
        className="min-h-18 max-h-[60vh] w-full resize-y border-0 bg-transparent p-0 font-mono text-[13px] leading-6 text-foreground shadow-none focus-visible:ring-0"
      />
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
        <span>支持 Markdown / 行内公式 · Esc 或 ⌘Enter 完成</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenDrawer}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <PanelRightOpen className="size-3" />
            <span>右侧高级编辑</span>
          </button>
          <button
            type="button"
            onClick={onDone}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-90"
          >
            <Check className="size-3" />
            <span>完成</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function PageCanvas({
  mode,
  project,
  activeSection,
  activePage,
  activeBlockId,
  sidebarOpen,
  hideHiddenBlocks,
  sources,
  assetUrlMap,
  onToggleHideHidden,
  onSelectPage,
  onRenamePage,
  onSelectBlock,
  onEditBlock,
  onUpdateBlock,
  onToggleBlockIncluded,
  onRemoveBlock,
  onReorderBlock,
  onMergeBlockWithPrev,
  onAddBlockToPage,
  onOpenSourcesDrawer,
  onAddFirstSection,
  onOpenQuickInit,
  onTriggerImport
}: PageCanvasProps) {
  const [inlineEditBlockId, setInlineEditBlockId] = useState<string | null>(null);
  const sourceList = useMemo(() => Object.values(sources), [sources]);

  useEffect(() => {
    setInlineEditBlockId(null);
  }, [activePage?.id]);

  // Empty project welcome canvas
  const totalPages = project.sections.reduce((n, s) => n + s.pages.length, 0);
  if (totalPages === 0) {
    return (
      <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-16 text-center">
        <div className="max-w-lg space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-card text-foreground shadow-xs">
            <FolderKanban className="size-6 stroke-[1.6]" />
          </div>
          <h2 className="text-lg font-semibold text-foreground">
            开始编排《{project.title || "未命名项目"}》
          </h2>
          <p className="text-xs leading-6 text-muted-foreground">
            导入的 ChatGPT 会话会沉淀在右侧<strong>全局素材库</strong>中（当前已有 {sourceList.length} 个会话）。
            你可以手动建立「分组 → 页面」，也可以一键从素材库拆解为可逐块编辑的页面内容。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {sourceList.length > 0 ? (
              <>
                <Button className="gap-1.5" onClick={onOpenQuickInit}>
                  <Sparkles className="size-3.5" />
                  <span>从素材库快速生成页面</span>
                </Button>
                <Button variant="outline" className="gap-1.5" onClick={onAddFirstSection}>
                  <Plus className="size-3.5" />
                  <span>手动新建分组 / 页面</span>
                </Button>
                <Button variant="ghost" className="gap-1.5" onClick={onOpenSourcesDrawer}>
                  <Library className="size-3.5" />
                  <span>浏览素材库 ({sourceList.length})</span>
                </Button>
              </>
            ) : (
              <>
                <Button className="gap-1.5" onClick={onTriggerImport}>
                  <Upload className="size-3.5" />
                  <span>导入会话源包 (-source.zip)</span>
                </Button>
                <Button variant="outline" className="gap-1.5" onClick={onAddFirstSection}>
                  <Plus className="size-3.5" />
                  <span>手动新建空白页面</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Mode 2: Full-project reading overview
  if (mode === "overview") {
    return (
      <section aria-label="全文通览" className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
        <div className="mx-auto max-w-3xl space-y-10">
          <header className="border-b border-border pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{project.title}</h1>
            <p className="mt-1.5 text-xs text-muted-foreground">
              全文通览模式 · 共 {project.sections.length} 个分组 · {project.sections.reduce((n, s) => n + s.pages.filter((p) => p.included !== false).length, 0)} 个页面参与导出
            </p>
          </header>

          {project.sections.map((section, secIdx) => {
            const visiblePages = section.pages.filter((p) => p.included !== false);
            if (!visiblePages.length) return null;
            return (
              <div key={section.id} className="space-y-6">
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                    SECTION {secIdx + 1}
                  </span>
                  <h2 className="text-base font-bold text-foreground">{section.title}</h2>
                  <div className="h-px flex-1 bg-border" />
                </div>

                {visiblePages.map((page) => {
                  const doc = hydrateDocumentWithAssets(
                    materializePageDocument(page, section, sources),
                    assetUrlMap
                  );
                  return (
                    <article key={page.id} className="studio-overview-page rounded-2xl border border-border bg-card p-6 shadow-xs">
                      <div className="mb-4 flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                        <h3 className="text-base font-semibold text-foreground">{page.title}</h3>
                        <Button variant="outline" size="sm" onClick={() => onSelectPage(page.id)}>
                          编辑此页
                        </Button>
                      </div>
                      {doc.messages.length > 0 ? (
                        <div className="studio-block-preview">
                          <ConversationPreview doc={doc} compact />
                        </div>
                      ) : (
                        <p className="py-4 text-xs text-muted-foreground">本页暂无可见内容块</p>
                      )}
                    </article>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  // Mode 1: Focused Single-Page Authoring Canvas (Notion-style borderless continuous flow)
  if (!activePage || !activeSection) {
    return (
      <section className="flex min-h-0 flex-1 items-center justify-center text-xs text-muted-foreground">
        请在左侧目录选择一个页面开始编辑
      </section>
    );
  }

  const hiddenCount = activePage.blocks.filter((b) => b.included === false).length;
  const visibleBlocks = hideHiddenBlocks
    ? activePage.blocks.filter((b) => b.included !== false)
    : activePage.blocks;

  return (
    <section aria-label="单页编辑画布" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Focused page header */}
      <div className="shrink-0 border-b border-border bg-card/60 px-6 py-2.5">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {!sidebarOpen && (
              <div className="truncate text-[11px] font-medium text-muted-foreground">
                {activeSection.title}
              </div>
            )}
            <Input
              value={activePage.title}
              onChange={(e) => onRenamePage(activePage.id, e.target.value)}
              aria-label="当前页标题"
              className="h-8 w-full border-transparent bg-transparent px-0 text-base font-bold text-foreground hover:border-border focus:border-input focus:bg-background focus:px-2"
            />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden text-[11px] text-muted-foreground md:inline">
              {activePage.blocks.length} 块 · 双击任意块编辑
            </span>
            {hiddenCount > 0 && (
              <Button
                variant={hideHiddenBlocks ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
                onClick={onToggleHideHidden}
                title={hideHiddenBlocks ? "显示已跳过的内容块" : "折叠隐藏已跳过的内容块"}
              >
                {hideHiddenBlocks ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                <span>已跳过 {hiddenCount}</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => onAddBlockToPage(activePage.id, {
                kind: "markdown",
                markdown: "在此输入正文内容…"
              })}
              title="追加 Markdown 文本块"
            >
              <FilePlus2 className="size-3.5" />
              <span className="hidden sm:inline">添加文本</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Continuous document sheet */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-5">
          {activePage.blocks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
              <p className="text-sm font-medium text-foreground">本页还没有内容块</p>
              <p className="mt-1 text-xs text-muted-foreground">
                点击下方按钮插入手写内容块，或打开右侧素材库将任意会话消息拆解后加入本页。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" onClick={onOpenSourcesDrawer}>+ 从素材库加入消息</Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "## 小节标题\n\n在此输入正文内容。" })}
                >
                  + 插入 Markdown 块
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Borderless Notion-like paper sheet */}
              <div className="rounded-2xl border border-border/80 bg-card px-4 py-6 shadow-xs sm:px-8 sm:py-7">
                <div className="space-y-1">
                  {visibleBlocks.map((block: PageBlock) => {
                    const realIdx = activePage.blocks.findIndex((b) => b.id === block.id);
                    const prevBlock = realIdx > 0 ? activePage.blocks[realIdx - 1] : undefined;
                    const canMergeWithPrev = block.kind === "markdown" && prevBlock?.kind === "markdown";
                    const isSelected = activeBlockId === block.id;
                    const isInlineEditing = inlineEditBlockId === block.id && block.kind === "markdown";
                    const isHidden = block.included === false;
                    const kindInfo = BLOCK_KIND_LABELS[block.kind];
                    const origin = block.origin;
                    const srcConv = origin ? sources[origin.conversationId] : undefined;

                    const previewMsg = pageBlockToPreviewMessage(block, 0, activeSection);
                    const singleBlockDoc = previewMsg
                      ? hydrateDocumentWithAssets({
                        id: block.id,
                        title: "",
                        sourceUrl: srcConv?.document.sourceUrl || "",
                        source: srcConv?.document.source || "none",
                        messages: [previewMsg],
                        assets: srcConv?.document.assets || [],
                        metadata: { messageCount: 1 }
                      }, assetUrlMap)
                      : null;

                    return (
                      <div
                        key={block.id}
                        tabIndex={isInlineEditing ? undefined : 0}
                        onClick={() => onSelectBlock(activePage.id, block.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (block.kind === "markdown") {
                              setInlineEditBlockId(block.id);
                              onSelectBlock(activePage.id, block.id);
                            } else {
                              setInlineEditBlockId(null);
                              onEditBlock(activePage.id, block.id);
                            }
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (block.kind === "markdown") {
                            setInlineEditBlockId(block.id);
                            onSelectBlock(activePage.id, block.id);
                          } else {
                            setInlineEditBlockId(null);
                            onEditBlock(activePage.id, block.id);
                          }
                        }}
                        className={`group relative rounded-xl border px-3 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          isInlineEditing
                            ? "border-transparent px-0 py-1"
                            : isSelected
                              ? "border-primary/40 bg-primary/[0.03] ring-1 ring-primary/15"
                              : isHidden
                                ? "border-dashed border-border/80 bg-muted/30"
                                : "border-transparent hover:border-border/70 hover:bg-secondary/35"
                        }`}
                      >
                        {/* Floating action pill: hidden during calm reading, revealed on hover, focus, or selection */}
                        {!isInlineEditing && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-full border border-border bg-card/95 px-1.5 py-0.5 text-[10.5px] shadow-sm backdrop-blur-xs transition-opacity ${
                              isSelected
                                ? "opacity-100"
                                : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                            }`}
                          >
                            <Badge className={`px-1.5 py-0 text-[10px] ${kindInfo.style}`}>
                              {kindInfo.label}
                              {block.kind === "code" && block.language ? ` · ${block.language}` : ""}
                              {block.kind === "image-gallery" ? ` · ${block.images.length}` : ""}
                            </Badge>
                            {origin?.isModified && (
                              <Badge className="border-blue-500/20 bg-blue-500/10 px-1.5 py-0 text-[10px] text-blue-700 dark:text-blue-300">
                                已改写
                              </Badge>
                            )}
                            {isHidden && (
                              <Badge className="border-destructive/20 bg-destructive/10 px-1.5 py-0 text-[10px] text-destructive">
                                不导出
                              </Badge>
                            )}

                            <span className="mx-0.5 h-3 w-px bg-border" />

                            <button
                              type="button"
                              onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "" }, realIdx + 1)}
                              title="在此块下方插入文本块"
                              aria-label="在此块下方插入文本块"
                              className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <Plus className="size-3" aria-hidden="true" />
                            </button>
                            {canMergeWithPrev && (
                              <button
                                type="button"
                                onClick={() => onMergeBlockWithPrev(activePage.id, block.id)}
                                title="合并到上一个文本块"
                                aria-label="合并到上一个文本块"
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <ArrowUpToLine className="size-3" aria-hidden="true" />
                              </button>
                            )}
                            {realIdx > 0 && (
                              <button
                                type="button"
                                onClick={() => onReorderBlock(activePage.id, realIdx, realIdx - 1)}
                                title="上移此块"
                                aria-label="上移此块"
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <ArrowUp className="size-3" aria-hidden="true" />
                              </button>
                            )}
                            {realIdx < activePage.blocks.length - 1 && (
                              <button
                                type="button"
                                onClick={() => onReorderBlock(activePage.id, realIdx, realIdx + 1)}
                                title="下移此块"
                                aria-label="下移此块"
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <ArrowDown className="size-3" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onToggleBlockIncluded(activePage.id, block.id)}
                              title={isHidden ? "恢复导出此块" : "导出时跳过此块"}
                              aria-label={isHidden ? "恢复导出此块" : "导出时跳过此块"}
                              className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              {isHidden ? <Eye className="size-3" aria-hidden="true" /> : <EyeOff className="size-3" aria-hidden="true" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setInlineEditBlockId(null);
                                onEditBlock(activePage.id, block.id);
                              }}
                              title={block.kind === "dil-widget" ? "查看组件属性" : "在右侧编辑器中打开"}
                              className="inline-flex min-h-6 cursor-pointer items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <Pencil className="size-2.5" aria-hidden="true" />
                              <span>{block.kind === "dil-widget" ? "属性" : "编辑"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveBlock(activePage.id, block.id)}
                              title="删除此块（不影响素材库原件）"
                              aria-label="删除此块"
                              className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-full p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {/* Block body: inline editor for Markdown OR seamless rendered content */}
                        {isInlineEditing && block.kind === "markdown" ? (
                          <InlineMarkdownEditor
                            value={block.markdown}
                            onChange={(nextMarkdown) =>
                              onUpdateBlock(activePage.id, block.id, (b) =>
                                b.kind === "markdown"
                                  ? {
                                    ...b,
                                    markdown: nextMarkdown,
                                    ...(b.origin ? { origin: { ...b.origin, isModified: true } } : {})
                                  }
                                  : b
                              )
                            }
                            onDone={() => setInlineEditBlockId(null)}
                            onOpenDrawer={() => {
                              setInlineEditBlockId(null);
                              onEditBlock(activePage.id, block.id);
                            }}
                          />
                        ) : (
                          <div className={`studio-block-preview ${isHidden ? "opacity-40 grayscale" : ""}`}>
                            {isHidden && (
                              <span className="mb-1 inline-block rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                                已跳过 · 导出不包含
                              </span>
                            )}
                            {singleBlockDoc ? (
                              <ConversationPreview doc={singleBlockDoc} compact />
                            ) : (
                              <div className="py-1 text-xs text-muted-foreground">（空白内容块，双击编辑）</div>
                            )}
                            {block.kind === "dil-widget" && block.caption?.trim() && (
                              <p className="mt-2 text-center text-xs text-muted-foreground">{block.caption}</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Clean bottom append toolbar */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border/90 bg-card/50 px-4 py-3 text-xs">
                <span className="mr-1 text-[11px] text-muted-foreground">插入内容块：</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "在此输入正文…" })}
                >
                  <FilePlus2 className="size-3.5" />
                  <span>Markdown</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "code", language: "typescript", code: "// 代码示例\n" })}
                >
                  <Code2 className="size-3.5" />
                  <span>代码</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "formula", latex: "E = mc^2" })}
                >
                  <Sigma className="size-3.5" />
                  <span>公式</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "table", headers: ["列 1", "列 2"], rows: [["", ""]] })}
                >
                  <Table2 className="size-3.5" />
                  <span>表格</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => onAddBlockToPage(activePage.id, { kind: "callout", variant: "tip", title: "提示", markdown: "在此填写补充说明…" })}
                >
                  <MessageSquareQuote className="size-3.5" />
                  <span>提示卡片</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={onOpenSourcesDrawer}
                >
                  <Library className="size-3.5" />
                  <span>从素材库加入</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
