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
  ProjectSection,
  SourceConversation,
  StudioProject
} from "@core/contracts";
import {
  pageBlockToPreviewMessage,
  type NewPageBlockDraft
} from "@core/project";
import { ConversationPreview } from "@runtime/ConversationPreview";
import { hydrateDocumentWithAssets } from "../loaders/importer";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@ui/dropdown-menu";
import { Separator } from "@ui/separator";
import { Textarea } from "@ui/textarea";

type PageCanvasProps = {
  project: StudioProject;
  activeSection?: ProjectSection;
  activePage?: ProjectPage;
  activeBlockId: string | null;
  sidebarOpen: boolean;
  hideHiddenBlocks: boolean;
  sources: Record<string, SourceConversation>;
  assetUrlMap: Record<string, string>;
  onToggleHideHidden: () => void;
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

export function PageCanvas({
  project,
  activeSection,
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
  const [inlineEditBlockId, setInlineEditBlockId] = useState<string | null>(null);
  const sourceList = useMemo(() => Object.values(sources), [sources]);

  useEffect(() => {
    setInlineEditBlockId(null);
  }, [activePage?.id]);

  // Empty project onboarding canvas
  const totalPages = project.sections.reduce((n, s) => n + s.pages.length, 0);
  if (totalPages === 0) {
    return (
      <section className="studio-pane-container flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-background px-6 py-16 text-center">
        <div className="max-w-md space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-sidebar text-primary">
            <FolderKanban className="size-5 stroke-[1.7]" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            开始编排《{project.title || "未命名项目"}》
          </h2>
          <p className="text-xs leading-6 text-muted-foreground">
            全局素材库当前沉淀了 <strong className="font-medium text-foreground tabular-nums">{sourceList.length}</strong> 个会话。你可以一键拆解生成教程骨架，或从空白分组开始撰写。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {sourceList.length > 0 ? (
              <>
                <Button size="sm" className="gap-1.5" onClick={onOpenQuickInit}>
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>从素材库生成目录</span>
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onAddFirstSection}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>新建空白页面</span>
                </Button>
                <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={onOpenSourcesDrawer}>
                  <Library className="size-3.5" aria-hidden="true" />
                  <span>浏览素材 ({sourceList.length})</span>
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" className="gap-1.5" onClick={onTriggerImport}>
                  <Upload className="size-3.5" aria-hidden="true" />
                  <span>导入会话源包</span>
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onAddFirstSection}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>新建空白页面</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (!activePage || !activeSection) {
    return (
      <section className="studio-pane-container flex min-h-0 flex-1 items-center justify-center bg-background text-xs text-muted-foreground">
        在左侧目录选择一个页面开始编辑
      </section>
    );
  }

  const hiddenCount = activePage.blocks.filter((b) => b.included === false).length;
  const visibleBlocks = hideHiddenBlocks
    ? activePage.blocks.filter((b) => b.included !== false)
    : activePage.blocks;

  return (
    <section
      aria-label="单页编辑画布"
      className="studio-pane-container flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* Borderless Archival Paper Canvas */}
      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto">
        <div className="studio-canvas-sheet mx-auto max-w-[780px]">
          {/* Document Folio Header: inline H1 title + quiet meta row (no boxed top chrome bar!) */}
          <header className="mb-7 pl-0 sm:pl-9">
            <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
              {activeSection.title}
            </div>
            <input
              type="text"
              value={activePage.title}
              onChange={(e) => onRenamePage(activePage.id, e.target.value)}
              placeholder="输入页面标题…"
              aria-label="当前页标题"
              className="w-full border-0 bg-transparent p-0 text-[26px] font-bold leading-tight tracking-[-0.02em] text-foreground outline-none placeholder:text-muted-foreground/45 focus-visible:ring-0"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-[11.5px] text-muted-foreground">
              <div className="flex items-center gap-3 tabular-nums">
                <span>{activePage.blocks.length} 个内容块</span>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={onToggleHideHidden}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {hideHiddenBlocks ? <Eye className="size-3" aria-hidden="true" /> : <EyeOff className="size-3" aria-hidden="true" />}
                    <span>{hideHiddenBlocks ? `显示 ${hiddenCount} 个跳过块` : `隐藏 ${hiddenCount} 个跳过块`}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onAddBlockToPage(activePage.id, {
                  kind: "markdown",
                  markdown: "在此输入正文内容…"
                })}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <FilePlus2 className="size-3.5" aria-hidden="true" />
                <span>添加文本</span>
              </button>
            </div>
          </header>

          {/* Block Flow */}
          {activePage.blocks.length === 0 ? (
            <div className="ml-0 rounded-xl border border-dashed border-border bg-sidebar/45 px-6 py-12 text-center sm:ml-9">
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
              {visibleBlocks.map((block: PageBlock) => {
                const realIdx = activePage.blocks.findIndex((b) => b.id === block.id);
                const prevBlock = realIdx > 0 ? activePage.blocks[realIdx - 1] : undefined;
                const canMergeWithPrev = block.kind === "markdown" && prevBlock?.kind === "markdown";
                const isSelected = activeBlockId === block.id;
                const isInlineEditing = inlineEditBlockId === block.id && block.kind === "markdown";
                const isHidden = block.included === false;
                const kindLabel = BLOCK_KIND_LABELS[block.kind];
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
                                  setInlineEditBlockId(null);
                                  onEditBlock(activePage.id, block.id);
                                }
                              }}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              <span>{block.kind === "markdown" ? "原地编辑" : "在右侧编辑属性"}</span>
                            </DropdownMenuItem>
                            {block.kind === "markdown" && (
                              <DropdownMenuItem
                                onClick={() => {
                                  setInlineEditBlockId(null);
                                  onEditBlock(activePage.id, block.id);
                                }}
                              >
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
                      className={`relative min-w-0 flex-1 rounded-lg px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        isInlineEditing
                          ? "px-0 py-1 sm:ml-9"
                          : isSelected
                            ? "bg-accent/45 shadow-[inset_2px_0_0_0_var(--primary)]"
                            : isHidden
                              ? "border border-dashed border-border bg-muted/35"
                              : "hover:bg-muted/40"
                      }`}
                    >
                      {/* Whisper-quiet status chips ONLY when selected / modified / hidden */}
                      {!isInlineEditing && (isSelected || origin?.isModified || isHidden) && (
                        <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px]">
                          <div className="flex items-center gap-1.5">
                            {isSelected && (
                              <span className="font-medium text-primary">
                                {kindLabel}
                                {block.kind === "code" && block.language ? ` ${block.language}` : ""}
                                {block.kind === "image-gallery" ? ` (${block.images.length})` : ""}
                              </span>
                            )}
                            {origin?.isModified && (
                              <Badge className="border-proofing/25 bg-proofing-soft px-1.5 py-0 text-[10px] text-proofing">
                                已改写
                              </Badge>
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
                                setInlineEditBlockId(null);
                                onEditBlock(activePage.id, block.id);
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
                          onOpenDrawer={() => {
                            setInlineEditBlockId(null);
                            onEditBlock(activePage.id, block.id);
                          }}
                        />
                      ) : (
                        <div className={`studio-block-preview ${isHidden ? "opacity-45 grayscale" : ""}`}>
                          {singleBlockDoc ? (
                            <ConversationPreview doc={singleBlockDoc} compact />
                          ) : (
                            <div className="py-1 text-xs text-muted-foreground">空白内容块</div>
                          )}
                          {block.kind === "dil-widget" && block.caption?.trim() && (
                            <p className="mt-2 text-center text-xs text-muted-foreground">{block.caption}</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Slim inline append strip directly beneath last block */}
              <div className="mt-6 flex flex-wrap items-center gap-1 border-t border-border/70 pt-3 text-xs text-muted-foreground opacity-80 transition-opacity hover:opacity-100 focus-within:opacity-100 sm:ml-9">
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
      </div>
    </section>
  );
}
