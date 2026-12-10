import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ImageUp,
  Layers,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Star,
  Trash2,
  X
} from "lucide-react";
import type {
  ImageGalleryLayout,
  PageBlock,
  PageBlockKind,
  PageCalloutBlock,
  SourceConversation
} from "@core/contracts";
import { MathFormula } from "@core/math";
import { splitMarkdownIntoBlocks } from "@core/segments";
import { uploadImageAssetFile } from "../storage/studio-db";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import { Input } from "@refolio/ui/components/input";
import { Textarea } from "@refolio/ui/components/textarea";

type BlockInspectorProps = {
  sources: SourceConversation[];
  assetUrlMap: Record<string, string>;
  editingBlock?: { pageId: string; block: PageBlock };
  onClose: () => void;
  onOpenSourceInLibrary: (sourceId: string) => void;
  onUpdateBlock: (pageId: string, blockId: string, updater: (block: PageBlock) => PageBlock) => void;
  onRestoreBlock: (pageId: string, blockId: string) => void;
  onSplitMarkdownBlock: (pageId: string, blockId: string) => void;
  onSplitGalleryBlock: (pageId: string, blockId: string) => void;
  onConvertBlockToEditable: (pageId: string, blockId: string) => void;
};

const BLOCK_KIND_NAMES: Record<PageBlockKind, string> = {
  markdown: "Markdown 文本",
  code: "代码块",
  formula: "LaTeX 公式",
  table: "结构化表格",
  callout: "提示卡片",
  image: "图片",
  "image-gallery": "图片图集",
  svg: "SVG 矢量图",
  "dil-widget": "DIL 交互组件",
  mathml: "MathML 公式",
  unknown: "未适配组件"
};

function markModified<T extends PageBlock>(block: T): T {
  if (!block.origin) return block;
  if (block.origin.isModified) return block;
  return {
    ...block,
    origin: { ...block.origin, isModified: true }
  };
}

export function BlockInspector({
  sources,
  assetUrlMap,
  editingBlock,
  onClose,
  onOpenSourceInLibrary,
  onUpdateBlock,
  onRestoreBlock,
  onSplitMarkdownBlock,
  onSplitGalleryBlock,
  onConvertBlockToEditable
}: BlockInspectorProps) {
  const [showSvgSource, setShowSvgSource] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const galleryUploadRef = useRef<HTMLInputElement | null>(null);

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
    <aside
      aria-label="内容块属性检查器"
      className="flex h-full min-w-0 flex-col bg-background"
    >
      {/* Inspector Header */}
      <div className="studio-scroll-header flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-foreground">
            {block ? BLOCK_KIND_NAMES[block.kind] : "块属性"}
          </span>
          {block?.origin?.isModified && (
            <Badge className="border-proofing/25 bg-proofing-soft px-1.5 py-0 text-[10px] text-proofing">
              已改写
            </Badge>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收起属性检查器"
          aria-label="收起属性检查器"
          className="inline-flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Inspector Body */}
      <div className="studio-scroll-region flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5">
        {!block || !pageId ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 text-center text-xs text-muted-foreground">
            <p className="font-medium text-foreground/80">未选中内容块</p>
            <p className="mt-1 text-[11px] leading-5">点击画布中的内容块以查看属性、修改结构或恢复来源原文</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col space-y-3">
            {/* Compact Origin provenance chip bar */}
            {block.origin && (
              <div className="space-y-1.5 rounded-lg border border-border bg-background px-2.5 py-2 text-xs">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-muted-foreground">
                    来源：
                    <span className="font-medium text-foreground">
                      {sources.find((s) => s.id === block.origin!.conversationId)?.document.title
                        || block.origin.sourceTitle
                        || block.origin.conversationId}
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {editingOriginSourceExists && (
                      <button
                        type="button"
                        onClick={() => onOpenSourceInLibrary(block.origin!.conversationId)}
                        className="cursor-pointer font-medium text-primary underline-offset-2 hover:underline"
                      >
                        原件
                      </button>
                    )}
                    {block.origin.isModified && editingOriginSourceExists && (
                      <Button
                        variant="outline"
                        size="xs"
                        className="h-5.5 gap-1 px-1.5 text-[10.5px]"
                        onClick={() => onRestoreBlock(pageId, block.id)}
                      >
                        <RotateCcw className="size-2.5" aria-hidden="true" />
                        <span>恢复</span>
                      </Button>
                    )}
                  </div>
                </div>
                {!editingOriginSourceExists && (
                  <div className="text-[10.5px] text-muted-foreground">
                    原始会话已移除，本块内容已独立保存。
                  </div>
                )}
              </div>
            )}

            {/* 1. Markdown Block Editor */}
            {block.kind === "markdown" && (
              <div className="flex min-h-0 flex-1 flex-col space-y-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="md-title-input">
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
                    <label className="text-[11px] font-medium text-muted-foreground" htmlFor="md-body-textarea">
                      Markdown 正文（实时同步）
                    </label>
                    {splitMarkdownIntoBlocks(block.markdown).length > 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => onSplitMarkdownBlock(pageId, block.id)}
                        title="按段落拆分为多个独立内容块"
                      >
                        <Scissors className="size-3" aria-hidden="true" />
                        <span>拆分为多块</span>
                      </Button>
                    )}
                  </div>
                  <div className="min-h-60 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                    <Textarea
                      id="md-body-textarea"
                      value={block.markdown}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "markdown" ? markModified({ ...b, markdown: e.target.value }) : b
                      )}
                      spellCheck={false}
                      className="h-full min-h-60 w-full resize-none border-0 bg-transparent p-3 text-xs leading-5 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 2. Code Block Editor */}
            {block.kind === "code" && (
              <div className="flex min-h-0 flex-1 flex-col space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="code-lang-input">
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
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="code-file-input">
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
                  <label className="text-[11px] font-medium text-muted-foreground" htmlFor="code-src-textarea">
                    代码源码
                  </label>
                  <div className="min-h-60 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                    <Textarea
                      id="code-src-textarea"
                      value={block.code}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "code" ? markModified({ ...b, code: e.target.value }) : b
                      )}
                      spellCheck={false}
                      className="h-full min-h-60 w-full resize-none border-0 bg-transparent p-3 font-mono text-xs leading-5 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 3. Formula Block Editor */}
            {block.kind === "formula" && (
              <div className="flex min-h-0 flex-1 flex-col space-y-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="formula-latex-textarea">
                    LaTeX 公式表达式
                  </label>
                  <div className="h-36 overflow-hidden rounded-xl border border-input bg-background">
                    <Textarea
                      id="formula-latex-textarea"
                      value={block.latex}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "formula" ? markModified({ ...b, latex: e.target.value }) : b
                      )}
                      spellCheck={false}
                      placeholder="例如：\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}"
                      className="h-full w-full resize-none border-0 bg-transparent p-3 font-mono text-xs leading-5 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] font-medium text-foreground/75">KaTeX 实时预览</span>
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
                          <th key={colIdx} scope="col" className="p-1">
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
                        <th scope="col" className="w-6"><span className="sr-only">操作</span></th>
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
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] font-medium text-foreground/75">卡片类型</span>
                  <div className="grid grid-cols-4 gap-1" role="group" aria-label="卡片类型">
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
                        className={`cursor-pointer rounded-md border py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          (block.variant || "note") === variant
                            ? "border-primary bg-accent text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="callout-title-input">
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
                  <label className="text-[11px] font-medium text-muted-foreground" htmlFor="callout-body-textarea">
                    卡片正文（Markdown）
                  </label>
                  <div className="min-h-52 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                    <Textarea
                      id="callout-body-textarea"
                      value={block.markdown}
                      onChange={(e) => onUpdateBlock(pageId, block.id, (b) =>
                        b.kind === "callout" ? markModified({ ...b, markdown: e.target.value }) : b
                      )}
                      spellCheck={false}
                      className="h-full min-h-52 w-full resize-none border-0 bg-transparent p-3 text-xs leading-5 shadow-none focus-visible:ring-0"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 6. Image Block Editor */}
            {block.kind === "image" && (
              <div className="space-y-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="img-alt-input">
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
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="img-caption-input">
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
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] font-medium text-foreground/75">替换图片文件</span>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    aria-label="选择本地图片替换"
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
                    <ImageUp className="size-3.5" aria-hidden="true" />
                    <span>{uploadingImage ? "上传中…" : "选择本地图片替换"}</span>
                  </Button>
                </div>
              </div>
            )}

            {/* 6.5 Image Gallery Block Editor */}
            {block.kind === "image-gallery" && (
              <div className="space-y-3">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] font-medium text-foreground/75">图集排版方式</span>
                  <div className="grid grid-cols-3 gap-1" role="group" aria-label="图集排版方式">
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
                        className={`cursor-pointer rounded-md border py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          block.layout === layoutKey
                            ? "border-primary bg-accent text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="gallery-caption-input">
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
                      className="sr-only"
                      aria-label="添加图集图片"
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
                      <ImageUp className="size-3" aria-hidden="true" />
                      <span>{uploadingImage ? "上传中…" : "+ 添加图片"}</span>
                    </Button>
                  </div>

                  <div className="studio-scroll-region max-h-72 space-y-1.5 overflow-y-auto px-0.5">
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
                              aria-label={`图集第 ${idx + 1} 张图片描述`}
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
                                  <Star className="size-2.5" aria-hidden="true" />
                                  <span>主图</span>
                                </button>
                              )}
                              {idx > 0 && (
                                <button
                                  type="button"
                                  title="上移"
                                  aria-label={`上移第 ${idx + 1} 张图片`}
                                  onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                    if (b.kind !== "image-gallery") return b;
                                    const copy = [...b.images];
                                    const [m] = copy.splice(idx, 1);
                                    copy.splice(idx - 1, 0, m!);
                                    return markModified({ ...b, images: copy });
                                  })}
                                  className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <ArrowUp className="size-3" aria-hidden="true" />
                                </button>
                              )}
                              {idx < block.images.length - 1 && (
                                <button
                                  type="button"
                                  title="下移"
                                  aria-label={`下移第 ${idx + 1} 张图片`}
                                  onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                    if (b.kind !== "image-gallery") return b;
                                    const copy = [...b.images];
                                    const [m] = copy.splice(idx, 1);
                                    copy.splice(idx + 1, 0, m!);
                                    return markModified({ ...b, images: copy });
                                  })}
                                  className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <ArrowDown className="size-3" aria-hidden="true" />
                                </button>
                              )}
                              {block.images.length > 1 && (
                                <button
                                  type="button"
                                  title="从图集中删除此图"
                                  aria-label={`删除第 ${idx + 1} 张图片`}
                                  onClick={() => onUpdateBlock(pageId, block.id, (b) => {
                                    if (b.kind !== "image-gallery") return b;
                                    return markModified({ ...b, images: b.images.filter((_, i) => i !== idx) });
                                  })}
                                  className="ml-auto cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="size-3" aria-hidden="true" />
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
                    <Scissors className="size-3.5" aria-hidden="true" />
                    <span>拆分为 {block.images.length} 个独立图片块</span>
                  </Button>
                )}
              </div>
            )}

            {/* 7. SVG Block Editor */}
            {block.kind === "svg" && (
              <div className="space-y-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="svg-title-input">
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
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="svg-caption-input">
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
                    className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    {showSvgSource ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}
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
                        className="h-full w-full resize-none border-0 bg-transparent p-3 font-mono text-[11px] leading-4 shadow-none focus-visible:ring-0"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 8. DIL Interactive Widget */}
            {block.kind === "dil-widget" && (
              <div className="space-y-3">
                <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-5 text-muted-foreground">
                  此内容块为独立的 ChatGPT 交互式 DIL 组件。为保证交互逻辑完整性，当前版本不支持修改组件内部控件代码；你可以调整它的标题、说明、排序，或将其隐藏/删除。
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="widget-title-input">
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
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11.5px] font-medium text-foreground/75" htmlFor="widget-caption-input">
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
                    <Layers className="size-3.5" aria-hidden="true" />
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
                  className="w-full gap-1.5 text-xs"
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
                  className="w-full gap-1.5 text-xs"
                  onClick={() => onConvertBlockToEditable(pageId, block.id)}
                >
                  <span>转换为 Markdown 块</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
