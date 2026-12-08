import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { Button } from "@ui/button";
import { Input } from "@ui/input";

type OutlineSidebarProps = {
  project: StudioProject;
  activePageId: string | null;
  sourceCount: number;
  onSelectPage: (pageId: string) => void;
  onAddSection: (title: string) => void;
  onRenameSection: (sectionId: string, title: string) => void;
  onToggleSectionCollapsed: (sectionId: string) => void;
  onReorderSection: (fromIndex: number, toIndex: number) => void;
  onDeleteSection: (sectionId: string) => void;
  onAddPage: (sectionId: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onTogglePageIncluded: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (pageId: string, targetSectionId: string, targetIndex?: number) => void;
  onMergePageIntoPrev: (pageId: string) => void;
  onOpenQuickInit: () => void;
};

export function OutlineSidebar({
  project,
  activePageId,
  sourceCount,
  onSelectPage,
  onAddSection,
  onRenameSection,
  onToggleSectionCollapsed,
  onReorderSection,
  onDeleteSection,
  onAddPage,
  onRenamePage,
  onTogglePageIncluded,
  onDeletePage,
  onMovePage,
  onMergePageIntoPrev,
  onOpenQuickInit
}: OutlineSidebarProps) {
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState("");
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState("");
  const [dragPageId, setDragPageId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ sectionId: string; index?: number } | null>(null);

  const commitSection = (sectionId: string) => {
    if (sectionDraft.trim()) onRenameSection(sectionId, sectionDraft.trim());
    setEditingSectionId(null);
  };

  const commitPage = (pageId: string) => {
    if (pageDraft.trim()) onRenamePage(pageId, pageDraft.trim());
    setEditingPageId(null);
  };

  const totalPages = project.sections.reduce((n, s) => n + s.pages.length, 0);

  return (
    <aside aria-label="项目目录大纲" className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-card/65">
      {/* Clean Outline Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground">目录大纲</div>
          <div className="text-[11px] text-muted-foreground">
            {project.sections.length} 分组 · {totalPages} 页面
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onAddSection(`分组 ${project.sections.length + 1}`)}
            title="新建分组"
            aria-label="新建分组"
            className="flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={sourceCount === 0}
            onClick={onOpenQuickInit}
            title={sourceCount === 0 ? "请先导入会话到素材库" : "从素材库快速生成分组与页面"}
            aria-label="从素材库快速生成"
            className="flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Section -> Page Outline Tree */}
      <div className="studio-scroll-region min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {project.sections.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-background/60 px-4 py-8 text-center">
            <p className="text-xs font-medium text-foreground">空白项目目录</p>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              手动新建分组，或从素材库快速生成初始页面骨架
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => onAddSection("分组 1")}>
                <Plus className="size-3.5" />
                <span>新建分组 1</span>
              </Button>
              {sourceCount > 0 && (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onOpenQuickInit}>
                  <Sparkles className="size-3.5" />
                  <span>从素材库生成</span>
                </Button>
              )}
            </div>
          </div>
        ) : (
          project.sections.map((section, secIdx) => {
            const isSectionDrop = dropTarget?.sectionId === section.id && dropTarget.index === undefined;
            return (
              <div
                key={section.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragPageId) setDropTarget({ sectionId: section.id });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragPageId;
                  if (id) onMovePage(id, section.id, section.pages.length);
                  setDragPageId(null);
                  setDropTarget(null);
                }}
                className={`rounded-xl transition-colors ${
                  isSectionDrop ? "bg-primary/5 ring-1 ring-primary/40" : ""
                }`}
              >
                {/* Section row */}
                <div className="group flex items-center gap-1 rounded-lg px-1.5 py-1.5 hover:bg-secondary/70">
                  <button
                    type="button"
                    onClick={() => onToggleSectionCollapsed(section.id)}
                    aria-expanded={!section.collapsed}
                    className="flex min-h-6 min-w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    aria-label={section.collapsed ? `展开分组 ${section.title}` : `折叠分组 ${section.title}`}
                  >
                    {section.collapsed ? <ChevronRight className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                  </button>

                  {editingSectionId === section.id ? (
                    <Input
                      autoFocus
                      value={sectionDraft}
                      onChange={(e) => setSectionDraft(e.target.value)}
                      onBlur={() => commitSection(section.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          e.preventDefault();
                          commitSection(section.id);
                        }
                        if (e.key === "Escape") setEditingSectionId(null);
                      }}
                      className="h-6 flex-1 px-1.5 text-xs font-semibold"
                    />
                  ) : (
                    <button
                      type="button"
                      onDoubleClick={() => {
                        setEditingSectionId(section.id);
                        setSectionDraft(section.title);
                      }}
                      onClick={() => onToggleSectionCollapsed(section.id)}
                      title="双击重命名分组"
                      className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs font-semibold text-foreground"
                    >
                      {section.title}
                    </button>
                  )}

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => onAddPage(section.id)}
                      title="在此分组新建页面"
                      aria-label={`在 ${section.title} 新建页面`}
                      className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <Plus className="size-3" aria-hidden="true" />
                    </button>
                    {secIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => onReorderSection(secIdx, secIdx - 1)}
                        title="分组上移"
                        aria-label={`上移分组 ${section.title}`}
                        className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <ArrowUp className="size-3" aria-hidden="true" />
                      </button>
                    )}
                    {secIdx < project.sections.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onReorderSection(secIdx, secIdx + 1)}
                        title="分组下移"
                        aria-label={`下移分组 ${section.title}`}
                        className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <ArrowDown className="size-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSectionId(section.id);
                        setSectionDraft(section.title);
                      }}
                      title="重命名分组"
                      aria-label={`重命名分组 ${section.title}`}
                      className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <Pencil className="size-3" aria-hidden="true" />
                    </button>
                    {project.sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSection(section.id)}
                        title="删除此分组（组内页面将移到首个分组）"
                        aria-label={`删除分组 ${section.title}`}
                        className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Pages inside section */}
                {!section.collapsed && (
                  <div className="mt-0.5 space-y-0.5 pl-3">
                    {section.pages.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onAddPage(section.id)}
                        className="w-full cursor-pointer rounded-lg border border-dashed border-border/80 px-2.5 py-1.5 text-left text-[11px] text-muted-foreground hover:border-input hover:text-foreground"
                      >
                        + 添加第一个页面…
                      </button>
                    ) : (
                      section.pages.map((page, pageIdx) => {
                        const isActive = activePageId === page.id;
                        const included = page.included !== false;
                        const isDropBefore = dropTarget?.sectionId === section.id && dropTarget.index === pageIdx;

                        return (
                          <div
                            key={page.id}
                            draggable
                            onDragStart={(e) => {
                              setDragPageId(page.id);
                              e.dataTransfer.setData("text/plain", page.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDragPageId(null);
                              setDropTarget(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (dragPageId && dragPageId !== page.id) {
                                setDropTarget({ sectionId: section.id, index: pageIdx });
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const id = e.dataTransfer.getData("text/plain") || dragPageId;
                              if (id && id !== page.id) onMovePage(id, section.id, pageIdx);
                              setDragPageId(null);
                              setDropTarget(null);
                            }}
                            className={`group relative flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors ${
                              isDropBefore ? "border-t-2 border-t-primary" : ""
                            } ${
                              isActive
                                ? "bg-secondary font-medium text-foreground shadow-[inset_2px_0_0_0_var(--color-primary)]"
                                : "text-foreground/85 hover:bg-secondary/60"
                            } ${!included ? "opacity-45 line-through" : ""}`}
                          >
                            <span className="cursor-grab select-none text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 active:cursor-grabbing" aria-hidden="true">
                              <GripVertical className="size-3" />
                            </span>

                            {editingPageId === page.id ? (
                              <Input
                                autoFocus
                                value={pageDraft}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setPageDraft(e.target.value)}
                                onBlur={() => commitPage(page.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                    e.preventDefault();
                                    commitPage(page.id);
                                  }
                                  if (e.key === "Escape") setEditingPageId(null);
                                }}
                                aria-label="页面名称"
                                className="h-6 flex-1 px-1.5 text-xs"
                              />
                            ) : (
                              <button
                                type="button"
                                aria-current={isActive ? "page" : undefined}
                                onClick={() => onSelectPage(page.id)}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPageId(page.id);
                                  setPageDraft(page.title);
                                }}
                                className="min-w-0 flex-1 cursor-pointer truncate rounded py-0.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
                                title={page.title}
                              >
                                {page.title}
                              </button>
                            )}

                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              {pageIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMergePageIntoPrev(page.id);
                                  }}
                                  title="合并到上一页"
                                  aria-label={`合并 ${page.title} 到上一页`}
                                  className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                                >
                                  <ArrowUpToLine className="size-3" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onTogglePageIncluded(page.id);
                                }}
                                title={included ? "导出时跳过此页" : "恢复导出此页"}
                                aria-label={included ? `导出时跳过 ${page.title}` : `恢复导出 ${page.title}`}
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                {included ? <Eye className="size-3" aria-hidden="true" /> : <EyeOff className="size-3" aria-hidden="true" />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeletePage(page.id);
                                }}
                                title="删除此页"
                                aria-label={`删除页面 ${page.title}`}
                                className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <X className="size-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
