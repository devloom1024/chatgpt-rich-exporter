import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderKanban,
  GripVertical,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { Button, Input } from "./ui";

type OutlineSidebarProps = {
  project: StudioProject;
  projects: StudioProject[];
  activePageId: string | null;
  sourceCount: number;
  onSelectProject: (target: StudioProject) => void;
  onCreateNewProject: () => void;
  onRenameProject: (title: string) => void;
  onDeleteProject: (projectId: string) => void;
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
  projects,
  activePageId,
  sourceCount,
  onSelectProject,
  onCreateNewProject,
  onRenameProject,
  onDeleteProject,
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
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [editingProjectTitle, setEditingProjectTitle] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState("");
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState("");
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState("");
  const [dragPageId, setDragPageId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ sectionId: string; index?: number } | null>(null);

  const commitProjectTitle = () => {
    const trimmed = projectTitleDraft.trim();
    if (trimmed) onRenameProject(trimmed);
    setEditingProjectTitle(false);
  };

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
    <aside className="flex h-full w-68 shrink-0 flex-col border-r border-border bg-card/70">
      {/* Unified Project Switcher + Inline Title */}
      <div className="relative shrink-0 border-b border-border px-3 py-2.5">
        {editingProjectTitle ? (
          <Input
            autoFocus
            value={projectTitleDraft}
            onChange={(e) => setProjectTitleDraft(e.target.value)}
            onBlur={commitProjectTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitProjectTitle();
              if (e.key === "Escape") setEditingProjectTitle(false);
            }}
            aria-label="项目名称"
            className="h-7 w-full px-2 text-xs font-semibold"
          />
        ) : (
          <button
            type="button"
            onClick={() => setProjectMenuOpen((v) => !v)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setProjectMenuOpen(false);
              setProjectTitleDraft(project.title);
              setEditingProjectTitle(true);
            }}
            title="点击切换或管理项目，双击重命名"
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-secondary/80"
          >
            <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
              {project.title}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        )}

        {/* Compact meta + icon-only section actions */}
        <div className="mt-1.5 flex items-center justify-between px-1.5">
          <span className="text-[11px] text-muted-foreground">
            {project.sections.length} 分组 · {totalPages} 页面
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onAddSection(`分组 ${project.sections.length + 1}`)}
              title="新建分组"
              aria-label="新建分组"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={sourceCount === 0}
              onClick={onOpenQuickInit}
              title={sourceCount === 0 ? "请先导入会话到素材库" : "从素材库快速生成分组与页面"}
              aria-label="从素材库快速生成"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Sparkles className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Project library dropdown */}
        {projectMenuOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setProjectMenuOpen(false)} />
            <div className="absolute left-2.5 right-2.5 top-11 z-40 rounded-2xl border border-border bg-card p-2 shadow-lg">
              <div className="mb-1.5 flex items-center justify-between px-1.5 py-0.5">
                <span className="text-[11px] font-semibold text-muted-foreground">项目列表 ({projects.length})</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setProjectTitleDraft(project.title);
                      setEditingProjectTitle(true);
                    }}
                    title="重命名当前项目"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      onCreateNewProject();
                    }}
                    title="新建空白项目"
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-primary px-2 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                  >
                    <Plus className="size-3" />
                    <span>新建</span>
                  </button>
                </div>
              </div>
              <div className="max-h-60 space-y-0.5 overflow-y-auto">
                {projects.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-muted-foreground">暂无已保存项目</p>
                ) : (
                  projects.map((p) => {
                    const st = countProjectStats(p);
                    const current = p.id === project.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          onSelectProject(p);
                          setProjectMenuOpen(false);
                        }}
                        className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs ${
                          current ? "bg-secondary font-medium text-foreground" : "hover:bg-secondary/60"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{p.title}</div>
                          <div className="text-[10px] text-muted-foreground">{st.sections} 分组 · {st.pages} 页面</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setProjectMenuOpen(false);
                            onDeleteProject(p.id);
                          }}
                          title="删除项目"
                          aria-label={`删除项目 ${p.title}`}
                          className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Section -> Page Outline Tree */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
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
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label={section.collapsed ? "展开分组" : "折叠分组"}
                  >
                    {section.collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  </button>

                  {editingSectionId === section.id ? (
                    <Input
                      autoFocus
                      value={sectionDraft}
                      onChange={(e) => setSectionDraft(e.target.value)}
                      onBlur={() => commitSection(section.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitSection(section.id);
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

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onAddPage(section.id)}
                      title="在此分组新建页面"
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <Plus className="size-3" />
                    </button>
                    {secIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => onReorderSection(secIdx, secIdx - 1)}
                        title="分组上移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <ArrowUp className="size-3" />
                      </button>
                    )}
                    {secIdx < project.sections.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onReorderSection(secIdx, secIdx + 1)}
                        title="分组下移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <ArrowDown className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSectionId(section.id);
                        setSectionDraft(section.title);
                      }}
                      title="重命名分组"
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <Pencil className="size-3" />
                    </button>
                    {project.sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSection(section.id)}
                        title="删除此分组（组内页面将移到首个分组）"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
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
                            onClick={() => onSelectPage(page.id)}
                            className={`group relative flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                              isDropBefore ? "border-t-2 border-t-primary" : ""
                            } ${
                              isActive
                                ? "bg-secondary font-medium text-foreground shadow-[inset_2px_0_0_0_var(--color-primary)]"
                                : "text-foreground/85 hover:bg-secondary/60"
                            } ${!included ? "opacity-45 line-through" : ""}`}
                          >
                            <span className="cursor-grab select-none text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing">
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
                                  if (e.key === "Enter") commitPage(page.id);
                                  if (e.key === "Escape") setEditingPageId(null);
                                }}
                                className="h-6 flex-1 px-1.5 text-xs"
                              />
                            ) : (
                              <span
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPageId(page.id);
                                  setPageDraft(page.title);
                                }}
                                className="min-w-0 flex-1 truncate"
                                title={page.title}
                              >
                                {page.title}
                              </span>
                            )}

                            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                              {pageIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMergePageIntoPrev(page.id);
                                  }}
                                  title="合并到上一页"
                                  className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                                >
                                  <ArrowUpToLine className="size-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onTogglePageIncluded(page.id);
                                }}
                                title={included ? "导出时跳过此页" : "恢复导出此页"}
                                className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                              >
                                {included ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeletePage(page.id);
                                }}
                                title="删除此页"
                                className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <X className="size-3" />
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
