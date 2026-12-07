import { useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  ImageUp,
  Layers,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Star,
  Trash2,
  X
} from "lucide-react";
import type {
  ImageGalleryLayout,
  PageBlock,
  PageCalloutBlock,
  SourceConversation,
  StudioProject
} from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { MathFormula } from "@core/math";
import { splitMarkdownIntoBlocks } from "@core/segments";
import { uploadImageAssetFile } from "../storage/studio-db";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ui/tabs";
import { Textarea } from "@ui/textarea";
import { ConfirmDialog } from "./ConfirmDialog";

type RightDrawerProps = {
  tab: "sources" | "editor";
  onChangeTab: (tab: "sources" | "editor") => void;
  onClose: () => void;
  sources: SourceConversation[];
  allProjects: StudioProject[];
  currentProject: StudioProject;
  activePageId: string | null;
  assetUrlMap: Record<string, string>;
  editingBlock?: { pageId: string; block: PageBlock };
  onExportSourcesPack: () => void;
  onQuickCreateSectionFromSource: (source: SourceConversation) => void;
  onDeleteSource: (sourceId: string) => void;
  onAddMessageToCurrentPage: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewPage: (source: SourceConversation, messageId: string) => void;
  onUpdateBlock: (pageId: string, blockId: string, updater: (block: PageBlock) => PageBlock) => void;
  onRestoreBlock: (pageId: string, blockId: string) => void;
  onSplitMarkdownBlock: (pageId: string, blockId: string) => void;
  onSplitGalleryBlock: (pageId: string, blockId: string) => void;
  onConvertBlockToEditable: (pageId: string, blockId: string) => void;
};

function markModified<T extends PageBlock>(block: T): T {
  if (!block.origin) return block;
  if (block.origin.isModified) return block;
  return {
    ...block,
    origin: { ...block.origin, isModified: true }
  };
}

export function RightDrawer({
  tab,
  onChangeTab,
  onClose,
  sources,
  allProjects,
  currentProject,
  activePageId,
  assetUrlMap,
  editingBlock,
  onExportSourcesPack,
  onQuickCreateSectionFromSource,
  onDeleteSource,
  onAddMessageToCurrentPage,
  onAddMessageAsNewPage,
  onUpdateBlock,
  onRestoreBlock,
  onSplitMarkdownBlock,
  onSplitGalleryBlock,
  onConvertBlockToEditable
}: RightDrawerProps) {
  const [search, setSearch] = useState("");
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteSource, setPendingDeleteSource] = useState<{ id: string; refProjects: number } | null>(null);
  const [showSvgSource, setShowSvgSource] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const galleryUploadRef = useRef<HTMLInputElement | null>(null);

  const citedInCurrentProject = useMemo(() => {
    const set = new Set<string>();
    for (const sec of currentProject.sections) {
      for (const p of sec.pages) {
        for (const b of p.blocks) {
          if (b.origin) set.add(`${b.origin.conversationId}::${b.origin.messageId}`);
        }
      }
    }
    return set;
  }, [currentProject]);

  const referenceCountBySource = useMemo(() => {
    const map = new Map<string, number>();
    for (const proj of allProjects) {
      const seenInProj = new Set<string>();
      for (const sec of proj.sections) {
        for (const p of sec.pages) {
          for (const blk of p.blocks) {
            if (blk.origin?.conversationId) seenInProj.add(blk.origin.conversationId);
          }
        }
      }
      for (const srcId of seenInProj) map.set(srcId, (map.get(srcId) || 0) + 1);
    }
    return map;
  }, [allProjects]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter((s) =>
      (s.document.title || "").toLowerCase().includes(q)
      || s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
    );
  }, [sources, search]);

  const toggleExpand = (id: string) => {
    setExpandedSourceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const editingOriginSourceExists = useMemo(() => {
    const origin = editingBlock?.block.origin;
    if (!origin) return false;
    const src = sources.find((s) => s.id === origin.conversationId);
    return Boolean(src?.document.messages.some((m) => m.id === origin.messageId));
  }, [editingBlock, sources]);

  const handleReplaceImage = async (file: File, pageId: string, blockId: string) => {
    setUploadingImage(true);
    try {
      const uploaded = await uploadImageAssetFile(file);
      onUpdateBlock(pageId, blockId, (blk) => {
        if (blk.kind !== "image") return blk;
        return markModified({
          ...blk,
          src: uploaded.src,
          ...(uploaded.assetHash ? { assetHash: uploaded.assetHash } : {})
        });
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAppendGalleryImages = async (files: FileList, pageId: string, blockId: string) => {
    setUploadingImage(true);
    try {
      const added: Array<{ src: string; assetHash?: string; alt: string }> = [];
      for (const file of Array.from(files)) {
        const uploaded = await uploadImageAssetFile(file);
        added.push({
          src: uploaded.src,
          ...(uploaded.assetHash ? { assetHash: uploaded.assetHash } : {}),
          alt: file.name.replace(/\.[^.]+$/, "")
        });
      }
      if (!added.length) return;
      onUpdateBlock(pageId, blockId, (blk) => {
        if (blk.kind !== "image-gallery") return blk;
        return markModified({
          ...blk,
          images: [...blk.images, ...added]
        });
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const block = editingBlock?.block;
  const pageId = editingBlock?.pageId;

  return (
    <aside className="flex h-full w-92 shrink-0 flex-col border-l border-border bg-card/80">
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === "sources" || next === "editor") onChangeTab(next);
        }}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        {/* Drawer header tabs */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
          <TabsList className="h-7 rounded-full p-0.5">
            <TabsTrigger value="sources" className="rounded-full px-3 py-1 text-xs">
              全局素材库 ({sources.length})
            </TabsTrigger>
            <TabsTrigger value="editor" className="rounded-full px-3 py-1 text-xs">
              块编辑器
            </TabsTrigger>
          </TabsList>
          <button
            type="button"
            onClick={onClose}
            title="收起右侧抽屉"
            aria-label="收起右侧抽屉"
            className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tab A: Global Source Library */}
        <TabsContent value="sources" className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-border p-3">
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索素材会话或消息标题…"
                  className="w-full pl-8"
                />
              </div>
              {sources.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 shrink-0 px-0 text-muted-foreground hover:text-foreground"
                  onClick={onExportSourcesPack}
                  title="备份导出全局素材库 (-source.zip)"
                  aria-label="备份导出全局素材库"
                >
                  <Archive className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {filteredSources.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
                {sources.length === 0
                  ? "素材库为空。导入的会话会以只读归档形式存于此处，随时可拆解加入任意项目。"
                  : "没有匹配的素材会话"}
              </div>
            ) : (
              filteredSources.map((src) => {
                const expanded = Boolean(expandedSourceIds[src.id]);
                const refProjects = referenceCountBySource.get(src.id) || 0;
                const selectedSet = src.selectedMessageIds?.length ? new Set(src.selectedMessageIds) : null;

                return (
                  <div key={src.id} className="rounded-2xl border border-border bg-background/80">
                    <div className="flex items-start justify-between gap-2 p-2.5">
                      <button
                        type="button"
                        onClick={() => toggleExpand(src.id)}
                        aria-expanded={expanded}
                        title={expanded ? "收起消息列表" : "点击展开挑选消息"}
                        className="min-w-0 flex-1 cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-muted-foreground">
                            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                          </span>
                          <span className="truncate text-xs font-semibold text-foreground">
                            {src.document.title || src.id}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5 text-[10.5px] text-muted-foreground">
                          <span>{src.document.messages.length} 条消息</span>
                          {selectedSet && <span>· 已选 {selectedSet.size}</span>}
                          {refProjects > 0 && <span>· 关联 {refProjects} 个项目</span>}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onQuickCreateSectionFromSource(src)}
                          title="将此会话一键转为当前项目新分组"
                          aria-label="转为新分组"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <Sparkles className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          title="删除此素材"
                          aria-label="删除此素材"
                          onClick={() => {
                            if (refProjects > 0) {
                              setPendingDeleteSource({ id: src.id, refProjects });
                              return;
                            }
                            onDeleteSource(src.id);
                          }}
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="space-y-1 border-t border-border/70 p-2">
                        {src.document.messages.map((msg, idx) => {
                          const isCited = citedInCurrentProject.has(`${src.id}::${msg.id}`);
                          const isPicked = selectedSet ? selectedSet.has(msg.id) : false;
                          const title = extractMessageTitle(msg).slice(0, 48);

                          return (
                            <div
                              key={msg.id}
                              className="rounded-xl border border-transparent bg-card/80 p-2 text-xs hover:border-border"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                                  <span className="font-mono">#{idx + 1}</span>
                                  <span className={msg.role === "assistant" ? "font-medium text-foreground" : ""}>
                                    {msg.role === "user" ? "你" : "ChatGPT"}
                                  </span>
                                  {isPicked && <Badge className="px-1.5 py-0 text-[9.5px]">原勾选</Badge>}
                                  {isCited && (
                                    <Badge className="border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                      已加入
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <div className="mt-1 line-clamp-2 text-[11.5px] text-foreground">{title}</div>
                              <div className="mt-1.5 flex items-center gap-1.5">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                                  disabled={!activePageId}
                                  onClick={() => onAddMessageToCurrentPage(src, msg.id)}
                                  title={activePageId ? "将此消息拆解为原子块并追加到当前页" : "请先在左侧选择或新建页面"}
                                >
                                  <Plus className="size-3" />
                                  <span>加入本页</span>
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                                  onClick={() => onAddMessageAsNewPage(src, msg.id)}
                                >
                                  <FilePlus2 className="size-3" />
                                  <span>独立建页</span>
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </TabsContent>

        {/* Tab B: Atomic Block Editor */}
        <TabsContent value="editor" className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
          {!block || !pageId ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-muted-foreground">
              <p>点击或双击画布中任意内容块即可编辑</p>
              <p className="mt-1 text-[11px]">支持按块精准改写 Markdown、代码、公式、表格、提示卡片与媒体属性</p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col space-y-3">
              {/* Origin provenance bar */}
              {block.origin && (
                <div className="rounded-xl border border-border bg-background/80 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">来源溯源</span>
                    {block.origin.isModified && editingOriginSourceExists && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => onRestoreBlock(pageId, block.id)}
                      >
                        <RotateCcw className="size-3" />
                        <span>恢复原文</span>
                      </Button>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    会话：{sources.find((s) => s.id === block.origin!.conversationId)?.document.title
                      || block.origin.sourceTitle
                      || block.origin.conversationId}
                  </div>
                  {!editingOriginSourceExists && (
                    <div className="text-[10.5px] text-muted-foreground">
                      原始会话已从素材库移除，本块内容已独立保存不受影响。
                    </div>
                  )}
                </div>
              )}

              {/* 1. Markdown Block Editor */}
              {block.kind === "markdown" && (
                <div className="flex min-h-0 flex-1 flex-col space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="md-title-input">
                      块小标题（可选）
                    </label>
                    <Input
                      id="md-title-input"
                      value={block.title || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "markdown" ? markModified({ ...b, title: e.target.value || undefined }) : b
                      )}
                      placeholder="例如：本节导语 / 核心总结"
                      className="w-full"
                    />
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground">Markdown 正文（实时同步）</span>
                      {splitMarkdownIntoBlocks(block.markdown).length > 1 && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 gap-1 px-2 text-[11px]"
                          onClick={() => onSplitMarkdownBlock(pageId, block.id)}
                          title="按段落拆分为多个独立内容块"
                        >
                          <Scissors className="size-3" />
                          <span>拆分为多块</span>
                        </Button>
                      )}
                    </div>
                    <div className="min-h-60 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                      <Textarea
                        value={block.markdown}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "markdown" ? markModified({ ...b, markdown: e.target.value }) : b
                        )}
                        aria-label="编辑 Markdown 内容"
                        spellCheck={false}
                        className="p-3 text-xs leading-5"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 2. Code Block Editor */}
              {block.kind === "code" && (
                <div className="flex min-h-0 flex-1 flex-col space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground" htmlFor="code-lang-input">
                        语言标识
                      </label>
                      <Input
                        id="code-lang-input"
                        value={block.language || ""}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "code" ? markModified({ ...b, language: e.target.value || undefined }) : b
                        )}
                        placeholder="如 typescript / python"
                        className="w-full"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground" htmlFor="code-file-input">
                        文件名 / 标题（可选）
                      </label>
                      <Input
                        id="code-file-input"
                        value={block.filename || ""}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "code" ? markModified({ ...b, filename: e.target.value || undefined }) : b
                        )}
                        placeholder="如 main.ts"
                        className="w-full"
                      />
                    </div>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">代码源码</span>
                    <div className="min-h-60 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                      <Textarea
                        value={block.code}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "code" ? markModified({ ...b, code: e.target.value }) : b
                        )}
                        aria-label="编辑代码块源码"
                        spellCheck={false}
                        className="p-3 font-mono text-xs leading-5"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Formula Block Editor */}
              {block.kind === "formula" && (
                <div className="flex min-h-0 flex-1 flex-col space-y-3">
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">LaTeX 公式表达式</span>
                    <div className="h-36 overflow-hidden rounded-xl border border-input bg-background">
                      <Textarea
                        value={block.latex}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "formula" ? markModified({ ...b, latex: e.target.value }) : b
                        )}
                        aria-label="编辑 LaTeX 公式"
                        spellCheck={false}
                        placeholder="例如：\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}"
                        className="p-3 font-mono text-xs leading-5"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">KaTeX 实时预览</span>
                    <div className="min-h-20 overflow-x-auto rounded-xl border border-border bg-background/80 p-3">
                      {block.latex.trim() ? (
                        <MathFormula value={block.latex} display="block" />
                      ) : (
                        <p className="text-center text-xs text-muted-foreground">输入 LaTeX 公式以查看预览</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Structured Table Editor */}
              {block.kind === "table" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      表格数据 ({block.rows.length} 行 × {block.headers.length} 列)
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                          if (b.kind !== "table") return b;
                          return markModified({
                            ...b,
                            headers: [...b.headers, `列 ${b.headers.length + 1}`],
                            rows: b.rows.map((r) => [...r, ""])
                          });
                        })}
                      >
                        + 列
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                          if (b.kind !== "table") return b;
                          return markModified({
                            ...b,
                            rows: [...b.rows, b.headers.map(() => "")]
                          });
                        })}
                      >
                        + 行
                      </Button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-border bg-background p-2">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          {block.headers.map((header, colIdx) => (
                            <th key={colIdx} className="p-1">
                              <div className="flex items-center gap-1">
                                <Input
                                  value={header}
                                  aria-label={`第 ${colIdx + 1} 列表头`}
                                  onChange={(e) => onUpdateBlock(pageId, block.id, (b) => {
                                    if (b.kind !== "table") return b;
                                    const nextHeaders = [...b.headers];
                                    nextHeaders[colIdx] = e.target.value;
                                    return markModified({ ...b, headers: nextHeaders });
                                  })}
                                  className="h-7 min-w-20 px-2 text-xs font-semibold"
                                />
                                {block.headers.length > 1 && (
                                  <button
                                    type="button"
                                    title="删除此列"
                                    aria-label={`删除第 ${colIdx + 1} 列`}
                                    onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                      if (b.kind !== "table") return b;
                                      return markModified({
                                        ...b,
                                        headers: b.headers.filter((_, i) => i !== colIdx),
                                        rows: b.rows.map((r) => r.filter((_, i) => i !== colIdx))
                                      });
                                    })}
                                    className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-0.5 text-muted-foreground hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                                  >
                                    <X className="size-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </th>
                          ))}
                          <th className="w-6" />
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, rowIdx) => (
                          <tr key={rowIdx}>
                            {block.headers.map((_, colIdx) => (
                              <td key={colIdx} className="p-1">
                                <Input
                                  value={row[colIdx] || ""}
                                  aria-label={`第 ${rowIdx + 1} 行第 ${colIdx + 1} 列`}
                                  onChange={(e) => onUpdateBlock(pageId, block.id, (b) => {
                                    if (b.kind !== "table") return b;
                                    const nextRows = b.rows.map((r, rIdx) => {
                                      if (rIdx !== rowIdx) return r;
                                      const copy = [...r];
                                      copy[colIdx] = e.target.value;
                                      return copy;
                                    });
                                    return markModified({ ...b, rows: nextRows });
                                  })}
                                  className="h-7 min-w-20 px-2 text-xs"
                                />
                              </td>
                            ))}
                            <td className="p-1 text-center">
                              <button
                                type="button"
                                title="删除此行"
                                aria-label={`删除第 ${rowIdx + 1} 行`}
                                onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                  if (b.kind !== "table") return b;
                                  return markModified({ ...b, rows: b.rows.filter((_, i) => i !== rowIdx) });
                                })}
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <Trash2 className="size-3" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 5. Callout Block Editor */}
              {block.kind === "callout" && (
                <div className="flex min-h-0 flex-1 flex-col space-y-3">
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">卡片类型</span>
                    <div className="grid grid-cols-4 gap-1">
                      {([
                        ["note", "笔记"],
                        ["tip", "提示"],
                        ["info", "说明"],
                        ["warning", "注意"]
                      ] as Array<[NonNullable<PageCalloutBlock["variant"]>, string]>).map(([variant, label]) => (
                        <button
                          key={variant}
                          type="button"
                          aria-pressed={(block.variant || "note") === variant}
                          onClick={() => onUpdateBlock(pageId, block.id, (b) =>
                            b.kind === "callout" ? markModified({ ...b, variant }) : b
                          )}
                          className={`cursor-pointer rounded-lg border py-1 text-[11px] font-medium transition-colors ${
                            (block.variant || "note") === variant
                              ? "border-primary bg-secondary text-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="callout-title-input">
                      卡片标题（可选）
                    </label>
                    <Input
                      id="callout-title-input"
                      value={block.title || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "callout" ? markModified({ ...b, title: e.target.value || undefined }) : b
                      )}
                      placeholder="例如：核心结论 / 思考题"
                      className="w-full"
                    />
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">卡片正文（Markdown）</span>
                    <div className="min-h-52 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                      <Textarea
                        value={block.markdown}
                        onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                          b.kind === "callout" ? markModified({ ...b, markdown: e.target.value }) : b
                        )}
                        aria-label="编辑提示卡片正文"
                        spellCheck={false}
                        className="p-3 text-xs leading-5"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 6. Image Block Editor */}
              {block.kind === "image" && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="img-alt-input">
                      替代文本（Alt）
                    </label>
                    <Input
                      id="img-alt-input"
                      value={block.alt}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "image" ? markModified({ ...b, alt: e.target.value }) : b
                      )}
                      placeholder="图片描述"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="img-caption-input">
                      图注（可选）
                    </label>
                    <Input
                      id="img-caption-input"
                      value={block.caption || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "image" ? markModified({ ...b, caption: e.target.value || undefined }) : b
                      )}
                      placeholder="显示在图片下方的说明文字"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">替换图片文件</span>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleReplaceImage(file, pageId, block.id);
                        e.target.value = "";
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={uploadingImage}
                      className="w-full gap-1.5"
                      onClick={() => imageInputRef.current?.click()}
                    >
                      <ImageUp className="size-3.5" />
                      <span>{uploadingImage ? "上传中…" : "选择本地图片替换"}</span>
                    </Button>
                  </div>
                </div>
              )}

              {/* 6.5 Image Gallery Block Editor */}
              {block.kind === "image-gallery" && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">图集排版方式</span>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        ["bento", "Bento 拼图"],
                        ["grid", "双列宫格"],
                        ["stack", "纵向排列"]
                      ] as Array<[ImageGalleryLayout, string]>).map(([layoutKey, label]) => (
                        <button
                          key={layoutKey}
                          type="button"
                          aria-pressed={block.layout === layoutKey}
                          onClick={() => onUpdateBlock(pageId, block.id, (b) =>
                            b.kind === "image-gallery" ? markModified({ ...b, layout: layoutKey }) : b
                          )}
                          className={`cursor-pointer rounded-lg border py-1.5 text-[11px] font-medium transition-colors ${
                            block.layout === layoutKey
                              ? "border-primary bg-secondary text-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="gallery-caption-input">
                      图集总说明（可选）
                    </label>
                    <Input
                      id="gallery-caption-input"
                      value={block.caption || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "image-gallery" ? markModified({ ...b, caption: e.target.value || undefined }) : b
                      )}
                      placeholder="显示在图集下方的统一说明"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        图集图片 ({block.images.length} 张 · 第 1 张为主图)
                      </span>
                      <input
                        ref={galleryUploadRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length) void handleAppendGalleryImages(e.target.files, pageId, block.id);
                          e.target.value = "";
                        }}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={uploadingImage}
                        className="h-6 gap-1 px-2 text-[10.5px]"
                        onClick={() => galleryUploadRef.current?.click()}
                      >
                        <ImageUp className="size-3" />
                        <span>{uploadingImage ? "上传中…" : "+ 添加图片"}</span>
                      </Button>
                    </div>

                    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                      {block.images.map((img, idx) => {
                        const thumbUrl = assetUrlMap[img.src]
                          || assetUrlMap[img.src.replace(/^\.\.?\//, "")]
                          || (img.assetHash ? assetUrlMap[img.assetHash] : undefined)
                          || img.src;
                        return (
                          <div
                            key={`${img.src}-${idx}`}
                            className="flex items-center gap-2 rounded-xl border border-border bg-background/80 p-1.5"
                          >
                            <div className="relative h-11 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                              <img src={thumbUrl} alt={img.alt} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                              {idx === 0 && (
                                <span className="absolute left-0.5 top-0.5 rounded bg-black/70 px-1 py-0 text-[9px] font-medium text-white">
                                  主图
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <Input
                                value={img.alt}
                                onChange={(e) => onUpdateBlock(pageId, block.id, (b) => {
                                  if (b.kind !== "image-gallery") return b;
                                  const nextImgs = b.images.map((item, i) => (i === idx ? { ...item, alt: e.target.value } : item));
                                  return markModified({ ...b, images: nextImgs });
                                })}
                                placeholder={`图片 ${idx + 1} 描述`}
                                className="h-6 w-full px-1.5 text-[11px]"
                              />
                              <div className="flex items-center gap-0.5">
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    title="设为第 1 张主图"
                                    onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                      if (b.kind !== "image-gallery") return b;
                                      const copy = [...b.images];
                                      const [picked] = copy.splice(idx, 1);
                                      if (!picked) return b;
                                      copy.unshift(picked);
                                      return markModified({ ...b, images: copy });
                                    })}
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                                  >
                                    <Star className="size-2.5" />
                                    <span>主图</span>
                                  </button>
                                )}
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    title="上移"
                                    onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                      if (b.kind !== "image-gallery") return b;
                                      const copy = [...b.images];
                                      const [m] = copy.splice(idx, 1);
                                      copy.splice(idx - 1, 0, m!);
                                      return markModified({ ...b, images: copy });
                                    })}
                                    className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                  >
                                    <ArrowUp className="size-3" />
                                  </button>
                                )}
                                {idx < block.images.length - 1 && (
                                  <button
                                    type="button"
                                    title="下移"
                                    onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                      if (b.kind !== "image-gallery") return b;
                                      const copy = [...b.images];
                                      const [m] = copy.splice(idx, 1);
                                      copy.splice(idx + 1, 0, m!);
                                      return markModified({ ...b, images: copy });
                                    })}
                                    className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                  >
                                    <ArrowDown className="size-3" />
                                  </button>
                                )}
                                {block.images.length > 1 && (
                                  <button
                                    type="button"
                                    title="从图集中删除此图"
                                    onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                      if (b.kind !== "image-gallery") return b;
                                      return markModified({ ...b, images: b.images.filter((_, i) => i !== idx) });
                                    })}
                                    className="ml-auto cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                  >
                                    <Trash2 className="size-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {block.images.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full gap-1.5 text-xs"
                      onClick={() => onSplitGalleryBlock(pageId, block.id)}
                    >
                      <Scissors className="size-3.5" />
                      <span>拆分为 {block.images.length} 个独立图片块</span>
                    </Button>
                  )}
                </div>
              )}

              {/* 7. SVG Block Editor */}
              {block.kind === "svg" && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="svg-title-input">
                      图形标题（可选）
                    </label>
                    <Input
                      id="svg-title-input"
                      value={block.title || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "svg" ? markModified({ ...b, title: e.target.value || undefined }) : b
                      )}
                      placeholder="例如：架构示意图"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="svg-caption-input">
                      图注说明（可选）
                    </label>
                    <Input
                      id="svg-caption-input"
                      value={block.caption || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "svg" ? markModified({ ...b, caption: e.target.value || undefined }) : b
                      )}
                      placeholder="显示在图形下方的说明"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      aria-expanded={showSvgSource}
                      onClick={() => setShowSvgSource((v) => !v)}
                      className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showSvgSource ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                      <span>高级：编辑 SVG XML 源码</span>
                    </button>
                    {showSvgSource && (
                      <div className="h-56 overflow-hidden rounded-xl border border-input bg-background">
                        <Textarea
                          value={block.markup}
                          onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                            b.kind === "svg" ? markModified({ ...b, markup: e.target.value }) : b
                          )}
                          aria-label="编辑 SVG 源码"
                          spellCheck={false}
                          className="p-3 font-mono text-[11px] leading-4"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 8. DIL Interactive Widget (v1: keep interactive widget intact) */}
              {block.kind === "dil-widget" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-5 text-muted-foreground">
                    此内容块为独立的 ChatGPT 交互式 DIL 组件。为保证交互逻辑完整性，当前版本不支持修改组件内部控件代码；你可以调整它的标题、说明、排序，或将其隐藏/删除。
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="widget-title-input">
                      组件标题（可选）
                    </label>
                    <Input
                      id="widget-title-input"
                      value={block.title || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "dil-widget" ? markModified({ ...b, title: e.target.value || undefined }) : b
                      )}
                      placeholder="组件标题"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="widget-caption-input">
                      下方说明文字（可选）
                    </label>
                    <Input
                      id="widget-caption-input"
                      value={block.caption || ""}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "dil-widget" ? markModified({ ...b, caption: e.target.value || undefined }) : b
                      )}
                      placeholder="补充操作指引或说明"
                      className="w-full"
                    />
                  </div>
                  <div className="pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full gap-1.5 text-xs"
                      onClick={() => onConvertBlockToEditable(pageId, block.id)}
                    >
                      <Layers className="size-3.5" />
                      <span>转为静态可编辑块（移除交互）</span>
                    </Button>
                  </div>
                </div>
              )}

              {/* 9. MathML Block */}
              {block.kind === "mathml" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-5 text-muted-foreground">
                    此公式来自原始 DOM MathML 标记，不建议直接手改 XML。如需修改，可将其转换为 LaTeX 公式块后重写。
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-1.5"
                    onClick={() => onConvertBlockToEditable(pageId, block.id)}
                  >
                    <span>转换为 LaTeX 公式块</span>
                  </Button>
                </div>
              )}

              {/* 10. Unknown Component Block */}
              {block.kind === "unknown" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-5 text-muted-foreground">
                    未适配组件（<code className="font-mono">{block.component}</code>）。你可以隐藏或删除它，或转为普通 Markdown 块手动补写内容。
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-1.5"
                    onClick={() => onConvertBlockToEditable(pageId, block.id)}
                  >
                    <span>转换为 Markdown 块</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={pendingDeleteSource !== null}
        title="确认删除原始素材？"
        message={pendingDeleteSource
          ? `此会话曾被导入到 ${pendingDeleteSource.refProjects} 个项目中。删除原始素材不会破坏项目里已拆解的内容，但将无法再「恢复原文」。确定删除吗？`
          : ""}
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        onCancel={() => setPendingDeleteSource(null)}
        onConfirm={() => {
          if (pendingDeleteSource) onDeleteSource(pendingDeleteSource.id);
          setPendingDeleteSource(null);
        }}
      />
    </aside>
  );
}
