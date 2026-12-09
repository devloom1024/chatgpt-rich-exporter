import { useCallback, useEffect, useId, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { Button } from "@refolio/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@refolio/ui/components/dropdown-menu";
import { Input } from "@refolio/ui/components/input";
import { Kbd } from "@refolio/ui/components/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";
import { cn } from "../lib/utils";

type OutlineSidebarProps = {
  open: boolean;
  onToggle: () => void;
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

const WIDTH_STORAGE_KEY = "refolio-studio-outline-width";
const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 210;
const MAX_WIDTH = 360;

function loadStoredWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= MAX_WIDTH) return raw;
  } catch {
    // Ignore storage restriction
  }
  return DEFAULT_WIDTH;
}

export function OutlineSidebar({
  open,
  onToggle,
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
  const outlineId = useId();
  const toggleLabel = open ? "收起目录" : "展开目录";
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadStoredWidth);
  const [resizing, setResizing] = useState(false);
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

  const startResize = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startW = sidebarWidth;
    setResizing(true);

    const onMove = (moveEvent: MouseEvent) => {
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(startW + (moveEvent.clientX - startX))));
      setSidebarWidth(next);
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [sidebarWidth]);

  useEffect(() => {
    if (resizing) return;
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage restriction
    }
  }, [resizing, sidebarWidth]);

  const totalPages = project.sections.reduce((n, s) => n + s.pages.length, 0);

  return (
    <div
      style={{ width: open ? sidebarWidth : 0 }}
      className="relative z-1 h-full max-w-[40%] shrink-0"
    >
      <div className={cn("absolute top-1.5 z-10", open ? "left-full -translate-x-1/2" : "left-2")}>
        <Tooltip>
          <TooltipTrigger render={
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full border-(--studio-chrome-border) bg-background text-muted-foreground shadow-xs aria-expanded:bg-background aria-expanded:hover:bg-muted focus-visible:border-ring"
              aria-label={toggleLabel}
              aria-expanded={open}
              aria-controls={outlineId}
              onClick={onToggle}
            />
          }>
            {open ? <ChevronLeft aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <span>{toggleLabel}</span>
            <Kbd>⌘\</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      <aside
        id={outlineId}
        hidden={!open}
        aria-label="项目目录大纲"
        className={cn("relative h-full flex-col border-r border-(--studio-chrome-border) bg-sidebar/50 text-sidebar-foreground", open && "flex")}
      >
        {/* Clean Outline Header */}
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-(--studio-chrome-border) ps-3 pe-5">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="text-xs font-semibold text-foreground">目录</span>
            <span className="whitespace-nowrap text-[11px] text-muted-foreground tabular-nums max-sm:hidden">
              {project.sections.length} 组 {totalPages} 页
            </span>
          </div>
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => onAddSection(`分组 ${project.sections.length + 1}`)}
                    aria-label="新建分组"
                    className="flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  />
                }
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">新建分组</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    disabled={sourceCount === 0}
                    onClick={onOpenQuickInit}
                    aria-label="从素材库生成目录"
                    className="flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-35"
                  />
                }
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {sourceCount === 0 ? "请先导入会话到素材库" : "从素材库生成分组与页面"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Section -> Page Outline Tree */}
        <div className="studio-scroll-region min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2 py-2.5">
          {project.sections.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-background/70 px-3.5 py-7 text-center">
              <p className="text-xs font-medium text-foreground">暂无章节目录</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                新建分组开始撰写，或直接从素材库生成骨架
              </p>
              <div className="mt-3 flex flex-col gap-1.5">
                <Button size="sm" variant="secondary" className="h-7 gap-1.5 text-xs" onClick={() => onAddSection("分组 1")}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>新建分组</span>
                </Button>
                {sourceCount > 0 && (
                  <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={onOpenQuickInit}>
                    <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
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
                  className={`rounded-lg transition-colors ${
                    isSectionDrop ? "bg-accent/60 ring-1 ring-primary/40" : ""
                  }`}
                >
                  {/* Section row: 100% full width title; actions float over right edge on hover/focus */}
                  <div className="group relative flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-sidebar-accent">
                    <button
                      type="button"
                      onClick={() => onToggleSectionCollapsed(section.id)}
                      aria-expanded={!section.collapsed}
                      className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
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
                        title={section.title}
                        className="min-w-0 flex-1 cursor-pointer truncate pr-1 text-left text-xs font-semibold text-foreground/90"
                      >
                        {section.title}
                      </button>
                    )}

                    {/* Floating right overlay: zero layout width when idle! */}
                    {editingSectionId !== section.id && (
                      <div className="studio-hover-reveal pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-r-md bg-gradient-to-l from-sidebar via-sidebar/95 to-transparent pl-4 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={() => onAddPage(section.id)}
                          title="新建页面"
                          aria-label={`在 ${section.title} 新建页面`}
                          className="inline-flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <Plus className="size-3" aria-hidden="true" />
                        </button>

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                aria-label={`更多分组操作 ${section.title}`}
                                className="inline-flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                              />
                            }
                          >
                            <MoreHorizontal className="size-3.5" aria-hidden="true" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" sideOffset={4} className="w-40 text-xs">
                            <DropdownMenuItem
                              onClick={() => {
                                setEditingSectionId(section.id);
                                setSectionDraft(section.title);
                              }}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              <span>重命名分组</span>
                            </DropdownMenuItem>
                            {secIdx > 0 && (
                              <DropdownMenuItem onClick={() => onReorderSection(secIdx, secIdx - 1)}>
                                <ArrowUp className="size-3.5" aria-hidden="true" />
                                <span>分组上移</span>
                              </DropdownMenuItem>
                            )}
                            {secIdx < project.sections.length - 1 && (
                              <DropdownMenuItem onClick={() => onReorderSection(secIdx, secIdx + 1)}>
                                <ArrowDown className="size-3.5" aria-hidden="true" />
                                <span>分组下移</span>
                              </DropdownMenuItem>
                            )}
                            {project.sections.length > 1 && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => onDeleteSection(section.id)}
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                  <span>删除分组</span>
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </div>

                  {/* Pages inside section with quiet vertical guide line */}
                  {!section.collapsed && (
                    <div className="mt-0.5 ml-3.5 space-y-0.5 border-l border-sidebar-border pl-2">
                      {section.pages.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => onAddPage(section.id)}
                          className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                        >
                          + 添加页面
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
                              className={`group relative flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
                                isDropBefore ? "border-t-2 border-t-primary" : ""
                              } ${
                                isActive
                                  ? "bg-accent font-medium text-accent-foreground"
                                  : "text-foreground/80 hover:bg-sidebar-accent hover:text-foreground"
                              } ${!included ? "opacity-45 line-through" : ""}`}
                            >
                              <span
                                className="shrink-0 text-muted-foreground/55 group-hover:hidden"
                                aria-hidden="true"
                              >
                                <FileText className={`size-3 ${isActive ? "text-primary" : ""}`} />
                              </span>
                              <span
                                className="hidden shrink-0 cursor-grab select-none text-muted-foreground/70 group-hover:inline-flex active:cursor-grabbing"
                                aria-hidden="true"
                              >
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
                                  className="min-w-0 flex-1 cursor-pointer truncate py-0.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
                                  title={page.title}
                                >
                                  {page.title || "未命名页面"}
                                </button>
                              )}

                              {editingPageId !== page.id && (
                                <div
                                  className={`studio-hover-reveal pointer-events-none absolute inset-y-0 right-1 flex items-center rounded-r-md pl-4 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 ${
                                    isActive
                                      ? "bg-gradient-to-l from-accent via-accent/95 to-transparent"
                                      : "bg-gradient-to-l from-sidebar via-sidebar/95 to-transparent"
                                  }`}
                                >
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={
                                        <button
                                          type="button"
                                          onClick={(e) => e.stopPropagation()}
                                          aria-label={`更多页面操作 ${page.title}`}
                                          className="inline-flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                                        />
                                      }
                                    >
                                      <MoreHorizontal className="size-3.5" aria-hidden="true" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" sideOffset={4} className="w-40 text-xs">
                                      <DropdownMenuItem
                                        onClick={() => {
                                          setEditingPageId(page.id);
                                          setPageDraft(page.title);
                                        }}
                                      >
                                        <Pencil className="size-3.5" aria-hidden="true" />
                                        <span>重命名页面</span>
                                      </DropdownMenuItem>
                                      {pageIdx > 0 && (
                                        <DropdownMenuItem onClick={() => onMergePageIntoPrev(page.id)}>
                                          <ArrowUpToLine className="size-3.5" aria-hidden="true" />
                                          <span>合并到上一页</span>
                                        </DropdownMenuItem>
                                      )}
                                      <DropdownMenuItem onClick={() => onTogglePageIncluded(page.id)}>
                                        {included ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                                        <span>{included ? "导出时跳过" : "恢复导出"}</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onClick={() => onDeletePage(page.id)}
                                      >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        <span>删除页面</span>
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              )}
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

        {/* Resizable right edge handle (double-click to reset) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整目录栏宽度"
          onMouseDown={startResize}
          onDoubleClick={() => setSidebarWidth(DEFAULT_WIDTH)}
          className={`absolute top-11 -right-1 bottom-0 z-10 w-2 cursor-col-resize transition-colors ${
            resizing ? "bg-primary/35" : "hover:bg-primary/20"
          }`}
        />
      </aside>
    </div>
  );
}
