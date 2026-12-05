import { useState } from "react";
import { Download, X } from "lucide-react";
import type { ExportFormat, ExportSettings, ExportSplitMode } from "@core/contracts";
import { Button } from "./ui";

type ExportModalProps = {
  bookTitle: string;
  chapterCount: number;
  lessonCount: number;
  initialSettings: ExportSettings;
  onExport: (format: ExportFormat, settings: ExportSettings) => void;
  onClose: () => void;
};

const FORMAT_CARDS: Array<{ id: ExportFormat; title: string; badge: string; desc: string }> = [
  {
    id: "html-package",
    title: "离线 HTML 课程包",
    badge: "高保真交互",
    desc: "完整保留所有交互实验、图表、公式与高清原图，双击 index.html 即可离线阅读"
  },
  {
    id: "markdown-package",
    title: "Obsidian Markdown 资源包",
    badge: "知识库推荐",
    desc: "零 JSX 纯净 .md + 外置 SVG/图片，放入 Obsidian Vault 直接阅读与双链检索"
  },
  {
    id: "mdx-package",
    title: "VS Code MDX 资源包",
    badge: "开发者文档",
    desc: "适配 VS Code MDX Preview / Astro / Next.js / Docusaurus，附带纯 JS 运行时"
  },
  {
    id: "markdown",
    title: "纯 Markdown 文本",
    badge: "轻量分享",
    desc: "不含本地图片文件的纯文本 .md（分文件模式自动打包为 ZIP）"
  },
  {
    id: "source-package",
    title: "教材无损工程源包 (-source.zip)",
    badge: "备份 / 迁移",
    desc: "仅打包本教材结构与引用的原始会话及原图，可拖入任意 Studio 继续无损编辑"
  }
];

export function ExportModal({
  bookTitle,
  chapterCount,
  lessonCount,
  initialSettings,
  onExport,
  onClose
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>("html-package");
  const [splitMode, setSplitMode] = useState<ExportSplitMode>(
    initialSettings.splitMode === "single" || initialSettings.splitMode === "per-chapter"
      ? initialSettings.splitMode
      : "per-lesson"
  );
  const [includeIndex, setIncludeIndex] = useState(initialSettings.includeIndex);

  const handleConfirm = () => {
    onExport(format, {
      ...initialSettings,
      splitMode,
      includeIndex
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">导出《{bookTitle || "未命名教材"}》</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              当前包含 {chapterCount} 章 · {lessonCount} 讲（已自动应用块级裁剪与正文改写）
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭" className="cursor-pointer rounded-lg p-1 text-muted-foreground hover:bg-secondary">
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Format cards */}
          <div className="space-y-2">
            <div className="font-semibold text-foreground">1. 选择导出格式</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FORMAT_CARDS.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setFormat(card.id)}
                  className={`cursor-pointer rounded-xl border p-3 text-left transition-all ${
                    format === card.id
                      ? "border-primary bg-secondary/70 ring-1 ring-primary/20"
                      : "border-border bg-background/60 hover:border-input hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{card.title}</span>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {card.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{card.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* File Granularity (hidden for source-package) */}
          {format !== "source-package" && (
            <div className="space-y-2">
              <div className="font-semibold text-foreground">2. 选择文件拆分粒度</div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ["per-lesson", "按「讲」分文件", "每讲独立文件，多章自动建目录（推荐）"],
                  ["per-chapter", "按「章」分文件", "每章合并为 1 个文件，适合长文阅读"],
                  ["single", "整本单文件", "全部章与讲合并为 1 个文件"]
                ] as const).map(([mode, label, desc]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSplitMode(mode)}
                    className={`cursor-pointer rounded-xl border p-2.5 text-left transition-colors ${
                      splitMode === mode
                        ? "border-primary bg-secondary/70"
                        : "border-border bg-background/60 hover:bg-secondary/40"
                    }`}
                  >
                    <div className="font-semibold text-foreground">{label}</div>
                    <div className="mt-1 text-[10.5px] leading-4 text-muted-foreground">{desc}</div>
                  </button>
                ))}
              </div>

              {splitMode !== "single" && (
                <label className="mt-2 flex cursor-pointer items-center justify-between rounded-xl border border-border bg-background/60 px-3 py-2">
                  <span className="text-foreground">生成总目录索引页（index.html / index.md）</span>
                  <input
                    type="checkbox"
                    checked={includeIndex}
                    onChange={(e) => setIncludeIndex(e.target.checked)}
                    className="accent-primary"
                  />
                </label>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button className="gap-1.5" onClick={handleConfirm}>
            <Download className="size-3.5" />
            <span>开始导出</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
