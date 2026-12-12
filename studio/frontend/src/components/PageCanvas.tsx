import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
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
  GripVertical,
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
  SourceConversation,
  StudioProject
} from "@core/contracts";
import {
  pageBlockToContentBlocks,
  type NewPageBlockDraft
} from "@core/project";
import { hydrateContentBlocksWithAssets } from "../loaders/importer";
import { extractPageHeadings } from "../lib/page-outline";
import {
  clampPaneWidth,
  getPageTocMaxWidth,
  PAGE_TOC_PANE,
  usePaneContainerWidth,
  usePaneWidthPreference
} from "../lib/pane-width";
import { PageOutline } from "./PageOutline";
import { PreviewSlot, StudioDocumentPreview } from "./StudioDocumentPreview";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@refolio/ui/components/dropdown-menu";
import { Separator } from "@refolio/ui/components/separator";
import { Textarea } from "@refolio/ui/components/textarea";
import { cn } from "../lib/utils";

type PageCanvasProps = {
  canvasMode?: "edit" | "read";
  actions: ReactNode;
  rightPanel: ReactNode;
  project: StudioProject;
  activePage?: ProjectPage;
  activeBlockId: string | null;
  sidebarOpen: boolean;
  hideHiddenBlocks: boolean;
  sources: Record<string, SourceConversation>;
  assetUrlMap: Record<string, string>;
  onToggleHideHidden: () => void;
  onRenamePage: (pageId: string, title: string) => void;
  onSelectBlock: (pageId: string, blockId: string) => void;
  onEditBlock: (pageId: string, blockId: string, trigger: HTMLElement | null) => void;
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

const BLOCK_KIND_LABELS: Record<PageBlockKind, string> = {
  markdown: "文本",
  code: "代码",
  formula: "公式",
  table: "表格",
  callout: "提示卡片",
  image: "图片",
  "image-gallery": "图集",
  svg: "SVG",
  "dil-widget": "交互组件",
  mathml: "MathML",
  unknown: "未适配"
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
      className="rounded-lg border border-primary/45 bg-card p-3 shadow-xs ring-2 ring-primary/10"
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
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
        <span>Esc 或 ⌘Enter 完成编辑</span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onOpenDrawer}
            className="gap-1 text-muted-foreground hover:text-foreground"
          >
            <PanelRightOpen className="size-3" aria-hidden="true" />
            <span>右侧高级编辑</span>
          </Button>
          <Button
            type="button"
            size="xs"
            onClick={onDone}
            className="gap-1"
          >
            <Check className="size-3" aria-hidden="true" />
            <span>完成</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

function CanvasLayout({
  heading,
  rightPanel,
  outline,
  frameRef,
  tocWidth,
  documentRef,
  isReadMode,
  sidebarOpen,
  pageId,
  children
}: {
  heading: ReactNode;
  rightPanel: ReactNode;
  outline?: ReactNode;
  frameRef?: RefObject<HTMLDivElement | null>;
  tocWidth?: number;
  documentRef?: RefObject<HTMLDivElement | null>;
  isReadMode?: boolean;
  sidebarOpen: boolean;
  pageId?: string;
  children: ReactNode;
}) {
  return (
    <div
      ref={frameRef}
      className="studio-canvas-frame flex min-h-0 min-w-0 flex-1 overflow-hidden"
      style={tocWidth ? ({ "--studio-toc-width": `${tocWidth}px` } as CSSProperties) : undefined}
    >
      <section aria-label={isReadMode ? "单页阅读画布" : "单页编辑画布"} className="studio-canvas-layout relative grid min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
        <header className="studio-canvas-heading studio-pane-container studio-scroll-header min-w-0">
          <div className="studio-canvas-sheet mx-auto pt-6 pb-3" data-mode={isReadMode ? "read" : undefined}>
            <div
              className={
                isReadMode
                  ? cn("flex flex-col gap-2", !sidebarOpen && "ps-6 sm:ps-0")
                  : cn("flex flex-col gap-2 pe-3 sm:ps-[3.125rem]", sidebarOpen ? "ps-3" : "ps-6")
              }
            >
              {heading}
            </div>
          </div>
        </header>
        <div
          key={pageId ? `doc-${pageId}` : "doc-empty"}
          ref={documentRef}
          className="studio-canvas-document studio-pane-container studio-scroll-region min-h-0 min-w-0 overflow-y-auto"
        >
          {children}
        </div>
        {outline}
        {rightPanel}
      </section>
    </div>
  );
}

const PageBlockPreview = memo(function PageBlockPreview({
  block,
  assetUrlMap
}: {
  block: PageBlock;
  assetUrlMap: Record<string, string>;
}) {
  const contentBlocks = hydrateContentBlocksWithAssets(pageBlockToContentBlocks(block), assetUrlMap);
  return (
    <div className={cn("studio-block-preview", block.included === false && "opacity-45 grayscale")}>
      {contentBlocks.length > 0 ? (
        <StudioDocumentPreview blocks={contentBlocks} />
      ) : (
        <div className="py-1 text-xs text-muted-foreground">空白内容块</div>
      )}
      {block.kind === "dil-widget" && block.caption?.trim() && (
        <p className="mt-2 text-center text-xs text-muted-foreground">{block.caption}</p>
      )}
    </div>
  );
});

export function PageCanvas({
  canvasMode = "edit",
  actions,
  rightPanel,
  sidebarOpen,
  project,
  activePage,
  activeBlockId,
  hideHiddenBlocks,
  sources,
  assetUrlMap,
  onToggleHideHidden,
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
  const blockControlId = useId();
  const [inlineEditBlockId, setInlineEditBlockId] = useState<string | null>(null);
  const documentRef = useRef<HTMLDivElement>(null);
  const { ref: canvasFrameRef, width: canvasFrameWidth } = usePaneContainerWidth();
  const tocPreference = usePaneWidthPreference(PAGE_TOC_PANE);
  const tocMax = getPageTocMaxWidth(canvasFrameWidth);
  const tocWidth = clampPaneWidth(
    tocPreference.preview ?? tocPreference.preferred ?? PAGE_TOC_PANE.initial,
    PAGE_TOC_PANE.min,
    tocMax
  );
  const isReadMode = canvasMode === "read";
  const sourceList = useMemo(() => Object.values(sources), [sources]);

  useEffect(() => {
    setInlineEditBlockId(null);
  }, [activePage?.id, isReadMode]);

  const pageHeadings = useMemo(
    () => extractPageHeadings(activePage, { includeHidden: !isReadMode && !hideHiddenBlocks }),
    [activePage, isReadMode, hideHiddenBlocks]
  );

  const projectHeading = (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 flex-[1_1_10rem] text-xl font-semibold tracking-tight break-anywhere sm:text-2xl">
        {project.title || "未命名项目"}
      </h2>
      {actions}
    </div>
  );

  // Empty project onboarding canvas
  const totalPages = project.sections.reduce((n, s) => n + s.pages.length, 0);
  if (totalPages === 0) {
    return (
      <CanvasLayout heading={projectHeading} rightPanel={rightPanel} sidebarOpen={sidebarOpen}>
        <div className="flex min-h-full flex-col items-center justify-center px-4 py-8 text-center sm:px-6 sm:py-12">
          <div className="flex max-w-sm flex-col items-center gap-3">
            <FolderKanban className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight">项目还没有页面</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {sourceList.length > 0 ? "新建空白页面，或从素材库里的会话生成目录。" : "新建空白页面开始编排，也可以导入会话素材。"}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" onClick={onAddFirstSection}>
                <Plus data-icon="inline-start" aria-hidden="true" />
                新建空白页面
              </Button>
              {sourceList.length > 0 ? (
                <>
                  <Button size="sm" variant="outline" onClick={onOpenQuickInit}>
                    <Sparkles data-icon="inline-start" aria-hidden="true" />
                    从素材生成目录
                  </Button>
                  <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={onOpenSourcesDrawer}>
                    <Library className="size-3.5" aria-hidden="true" />
                    <span>浏览素材 ({sourceList.length})</span>
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="outline" onClick={onTriggerImport}>
                  <Upload data-icon="inline-start" aria-hidden="true" />
                  导入会话源包
                </Button>
              )}
            </div>
          </div>
        </div>
      </CanvasLayout>
    );
  }

  if (!activePage) {
    return (
      <CanvasLayout heading={projectHeading} rightPanel={rightPanel} sidebarOpen={sidebarOpen}>
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">在左侧目录选择一个页面开始编辑</p>
      </CanvasLayout>
    );
  }

  const hiddenCount = activePage.blocks.filter((b) => b.included === false).length;
  const visibleBlocksInReadMode = isReadMode
    ? activePage.blocks.filter((b) => b.included !== false)
    : activePage.blocks;

  const pageHeading = (
    <div className="flex flex-col gap-2 border-b border-(--studio-chrome-border) pb-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {isReadMode ? (
          <h1 className="min-w-0 flex-[1_1_12rem] text-xl font-bold tracking-tight text-foreground sm:text-[26px]">
            {activePage.title || "未命名页面"}
          </h1>
        ) : (
          <input
            type="text"
            value={activePage.title}
            onChange={(e) => onRenamePage(activePage.id, e.target.value)}
            placeholder="输入页面标题…"
            aria-label="当前页标题"
            className="min-w-0 flex-[1_1_12rem] border-0 bg-transparent p-0 text-xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/45 focus-visible:underline sm:text-[26px]"
          />
        )}
        {actions}
      </div>
      {!isReadMode && hiddenCount > 0 && (
        <button
          type="button"
          onClick={onToggleHideHidden}
          className="inline-flex min-h-6 cursor-pointer items-center self-end gap-1 rounded px-1.5 text-xs text-muted-foreground tabular-nums transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {hideHiddenBlocks ? <Eye className="size-3" aria-hidden="true" /> : <EyeOff className="size-3" aria-hidden="true" />}
          <span>{hideHiddenBlocks ? `显示 ${hiddenCount} 个跳过块` : `隐藏 ${hiddenCount} 个跳过块`}</span>
        </button>
      )}
    </div>
  );

  const pageOutline = !rightPanel && pageHeadings.length > 0 ? (
    <PageOutline
      key={`toc-${activePage.id}`}
      headings={pageHeadings}
      scrollContainerRef={documentRef}
      divider={{
        width: tocWidth,
        min: PAGE_TOC_PANE.min,
        max: tocMax,
        onPreview: tocPreference.setPreview,
        onSave: tocPreference.save
      }}
    />
  ) : null;

  return (
    <CanvasLayout
      heading={pageHeading}
      rightPanel={rightPanel}
      outline={pageOutline}
      frameRef={canvasFrameRef}
      tocWidth={tocWidth}
      documentRef={documentRef}
      isReadMode={isReadMode}
      sidebarOpen={sidebarOpen}
      pageId={activePage.id}
    >
      <div className="studio-canvas-sheet mx-auto pt-3 pb-20" data-mode={isReadMode ? "read" : undefined}>
        {/* Block Flow */}
        {isReadMode ? (
          visibleBlocksInReadMode.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">本页暂无可阅读内容</p>
          ) : (
            <div className="space-y-3">
              {visibleBlocksInReadMode.map((block) => (
                <div key={block.id} data-canvas-block-id={block.id} className="min-w-0 py-0.5">
                  {block.kind === "dil-widget" || (block.kind === "markdown" && block.markdown.length > 2500) ? (
                    <PreviewSlot estimatedHeight={block.kind === "dil-widget" ? 640 : 320}>
                      <PageBlockPreview block={block} assetUrlMap={assetUrlMap} />
                    </PreviewSlot>
                  ) : (
                    <PageBlockPreview block={block} assetUrlMap={assetUrlMap} />
                  )}
                </div>
              ))}
            </div>
          )
        ) : activePage.blocks.length === 0 ? (
          <div className="ms-0 rounded-xl border border-dashed border-border bg-sidebar/45 px-6 py-12 text-center sm:ms-[3.125rem] sm:me-3">
            <p className="text-sm font-medium text-foreground">本页暂无内容</p>
            <p className="mt-1 text-xs text-muted-foreground">
              插入手写内容块，或从全局素材库挑选消息拆解加入。
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" onClick={onOpenSourcesDrawer} className="gap-1.5">
                <Library className="size-3.5" aria-hidden="true" />
                <span>从素材库加入</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "## 小节标题\n\n在此输入正文内容。" })}
              >
                插入 Markdown 块
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {activePage.blocks.map((block, realIdx) => {
              const isHidden = block.included === false;
              if (hideHiddenBlocks && isHidden) return null;
              const prevBlock = realIdx > 0 ? activePage.blocks[realIdx - 1] : undefined;
              const canMergeWithPrev = block.kind === "markdown" && prevBlock?.kind === "markdown";
              const isSelected = activeBlockId === block.id;
              const isInlineEditing = inlineEditBlockId === block.id && block.kind === "markdown";
              const kindLabel = BLOCK_KIND_LABELS[block.kind];
              const menuTriggerId = `${blockControlId}-${block.id}-menu`;
              const surfaceId = `${blockControlId}-${block.id}-content`;

              const openInspector = (trigger: HTMLElement | null) => {
                setInlineEditBlockId(null);
                onEditBlock(activePage.id, block.id, trigger);
              };
              const openInspectorFromMenu = () => openInspector(document.getElementById(menuTriggerId));

              return (
                <div
                  key={block.id}
                  data-canvas-block-id={block.id}
                  className="group relative flex items-start gap-1.5"
                >
                  {/* Left-margin tactile block gutter (+ and ⋮⋮ menu) */}
                  {!isInlineEditing && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`studio-hover-reveal hidden w-8 shrink-0 items-center justify-end gap-0.5 pt-2 transition-opacity sm:flex ${
                        isSelected
                          ? "opacity-100"
                          : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "" }, realIdx + 1)}
                        title="在下方插入文本块"
                        aria-label="在此块下方插入文本块"
                        className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger
                          id={menuTriggerId}
                          render={
                            <button
                              type="button"
                              title="块操作菜单"
                              aria-label="打开内容块操作菜单"
                              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            />
                          }
                        >
                          <GripVertical className="size-3.5" aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="bottom" sideOffset={4} className="w-44 text-xs">
                          <DropdownMenuItem
                            onClick={() => {
                              if (block.kind === "markdown") {
                                setInlineEditBlockId(block.id);
                                onSelectBlock(activePage.id, block.id);
                              } else {
                                openInspectorFromMenu();
                              }
                            }}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            <span>{block.kind === "markdown" ? "原地编辑" : "在右侧编辑属性"}</span>
                          </DropdownMenuItem>
                          {block.kind === "markdown" && (
                            <DropdownMenuItem onClick={openInspectorFromMenu}>
                              <PanelRightOpen className="size-3.5" aria-hidden="true" />
                              <span>右侧属性与溯源</span>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          {canMergeWithPrev && (
                            <DropdownMenuItem onClick={() => onMergeBlockWithPrev(activePage.id, block.id)}>
                              <ArrowUpToLine className="size-3.5" aria-hidden="true" />
                              <span>合并到上一文本块</span>
                            </DropdownMenuItem>
                          )}
                          {realIdx > 0 && (
                            <DropdownMenuItem onClick={() => onReorderBlock(activePage.id, realIdx, realIdx - 1)}>
                              <ArrowUp className="size-3.5" aria-hidden="true" />
                              <span>上移此块</span>
                            </DropdownMenuItem>
                          )}
                          {realIdx < activePage.blocks.length - 1 && (
                            <DropdownMenuItem onClick={() => onReorderBlock(activePage.id, realIdx, realIdx + 1)}>
                              <ArrowDown className="size-3.5" aria-hidden="true" />
                              <span>下移此块</span>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => onToggleBlockIncluded(activePage.id, block.id)}>
                            {isHidden ? <Eye className="size-3.5" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
                            <span>{isHidden ? "恢复导出此块" : "导出时跳过此块"}</span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => onRemoveBlock(activePage.id, block.id)}
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            <span>删除此块</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}

                  {/* Block Content Surface */}
                  <div
                    id={surfaceId}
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
                          openInspector(e.currentTarget);
                        }
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (block.kind === "markdown") {
                        setInlineEditBlockId(block.id);
                        onSelectBlock(activePage.id, block.id);
                      } else {
                        openInspector(e.currentTarget);
                      }
                    }}
                    className={`relative min-w-0 flex-1 rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      isInlineEditing
                        ? "px-0 py-1 sm:ms-[2.375rem]"
                        : isSelected
                          ? "bg-accent/35 ring-1 ring-primary/30"
                          : isHidden
                            ? "border border-dashed border-border bg-muted/35"
                            : "hover:bg-muted/40"
                    }`}
                  >
                    {!isInlineEditing && (isSelected || isHidden) && (
                      <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
                        <div className="flex items-center gap-1.5">
                          {isSelected && (
                            <span className="font-medium text-primary">
                              {kindLabel}
                              {block.kind === "code" && block.language ? ` ${block.language}` : ""}
                              {block.kind === "image-gallery" ? ` (${block.images.length})` : ""}
                            </span>
                          )}
                          {isHidden && (
                            <Badge className="border-destructive/25 bg-destructive/10 px-1.5 py-0 text-[10px] text-destructive">
                              导出跳过
                            </Badge>
                          )}
                        </div>
                        {isSelected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openInspector(e.currentTarget);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                          >
                            <Pencil className="size-2.5" aria-hidden="true" />
                            <span>{block.kind === "dil-widget" ? "组件属性" : "编辑"}</span>
                          </button>
                        )}
                      </div>
                    )}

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
                        onOpenDrawer={() => openInspector(document.getElementById(surfaceId))}
                      />
                    ) : (
                      block.kind === "dil-widget" || (block.kind === "markdown" && block.markdown.length > 2500) ? (
                        <PreviewSlot eager={isSelected} estimatedHeight={block.kind === "dil-widget" ? 640 : 320}>
                          <PageBlockPreview block={block} assetUrlMap={assetUrlMap} />
                        </PreviewSlot>
                      ) : (
                        <PageBlockPreview block={block} assetUrlMap={assetUrlMap} />
                      )
                    )}
                  </div>
                </div>
              );
            })}

            {/* Slim inline append strip directly beneath last block */}
            <div className="mt-6 flex flex-wrap items-center gap-1 border-t border-border/70 pt-3 text-xs text-muted-foreground opacity-80 transition-opacity hover:opacity-100 focus-within:opacity-100 sm:ms-[3.125rem] sm:me-3">
              <span className="mr-1 text-[11px]">插入</span>
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "markdown", markdown: "在此输入正文…" })}
              >
                <FilePlus2 className="size-3" aria-hidden="true" />
                <span>文本</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "code", language: "typescript", code: "// 代码示例\n" })}
              >
                <Code2 className="size-3" aria-hidden="true" />
                <span>代码</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "formula", latex: "E = mc^2" })}
              >
                <Sigma className="size-3" aria-hidden="true" />
                <span>公式</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "table", headers: ["列 1", "列 2"], rows: [["", ""]] })}
              >
                <Table2 className="size-3" aria-hidden="true" />
                <span>表格</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onAddBlockToPage(activePage.id, { kind: "callout", variant: "tip", title: "提示", markdown: "在此填写补充说明…" })}
              >
                <MessageSquareQuote className="size-3" aria-hidden="true" />
                <span>提示卡片</span>
              </Button>
              <Separator orientation="vertical" className="mx-1 h-3.5" />
              <Button
                size="xs"
                variant="ghost"
                className="gap-1 text-primary hover:bg-accent hover:text-accent-foreground"
                onClick={onOpenSourcesDrawer}
              >
                <Library className="size-3" aria-hidden="true" />
                <span>从素材库加入</span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </CanvasLayout>
  );
}
