import { useMemo, useState } from "react";
import {
  Clock,
  Download,
  FileText,
  FolderKanban,
  Globe,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@refolio/ui/components/dropdown-menu";
import { Input } from "@refolio/ui/components/input";
import { ConfirmDialog } from "../components/ConfirmDialog";

type ProjectsViewProps = {
  projects: StudioProject[];
  openProjectIds: string[];
  sourceCount: number;
  onOpenProject: (projectId: string) => void;
  onCreateNewProject: () => void;
  onOpenQuickInitNewProject: () => void;
  onRenameProject: (projectId: string, title: string) => void;
  onDeleteProject: (projectId: string) => void;
  onExportProject: (projectId: string) => void;
  onTriggerImport: () => void;
  onOpenSources: () => void;
};

type StatusFilter = "all" | "published" | "draft";
type ViewMode = "grid" | "list";

function formatRelativeDate(iso?: string): string {
  if (!iso) return "刚刚";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 60) return "刚刚更新";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ProjectsView({
  projects,
  openProjectIds,
  sourceCount,
  onOpenProject,
  onCreateNewProject,
  onOpenQuickInitNewProject,
  onRenameProject,
  onDeleteProject,
  onExportProject,
  onTriggerImport,
  onOpenSources
}: ProjectsViewProps) {
  const openSet = useMemo(() => new Set(openProjectIds), [openProjectIds]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [pendingDelete, setPendingDelete] = useState<StudioProject | null>(null);

  const counts = useMemo(() => {
    let published = 0;
    let draft = 0;
    for (const p of projects) {
      if (p.publishStatus === "published") published += 1;
      else draft += 1;
    }
    return { all: projects.length, published, draft };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter === "published" && p.publishStatus !== "published") return false;
      if (statusFilter === "draft" && p.publishStatus === "published") return false;
      if (!q) return true;
      const inTitle = (p.title || "").toLowerCase().includes(q);
      const inDesc = (p.description || "").toLowerCase().includes(q);
      const inSlug = (p.slug || "").toLowerCase().includes(q);
      const inTags = (p.tags || []).some((t) => t.toLowerCase().includes(q));
      return inTitle || inDesc || inSlug || inTags;
    });
  }, [projects, search, statusFilter]);

  const commitRename = (projectId: string) => {
    if (titleDraft.trim()) {
      onRenameProject(projectId, titleDraft.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <h1 className="sr-only">全部项目</h1>

      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Search, Status Filter & View Mode Toggle */}
          {projects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <search className="relative min-w-56 max-w-sm flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索项目标题、Slug 或标签…"
                  aria-label="搜索项目"
                  className="h-8 w-full pl-8 text-xs"
                />
              </search>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5 rounded-md bg-sidebar p-0.5 text-xs ring-1 ring-border" role="group" aria-label="按发布状态筛选">
                  {([
                    ["all", `全部 (${counts.all})`],
                    ["published", `已发布 (${counts.published})`],
                    ["draft", `草稿 (${counts.draft})`]
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={statusFilter === key}
                      onClick={() => setStatusFilter(key)}
                      className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        statusFilter === key
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-0.5 rounded-md bg-sidebar p-0.5 ring-1 ring-border" role="group" aria-label="切换视图布局">
                  <button
                    type="button"
                    aria-pressed={viewMode === "grid"}
                    aria-label="网格视图"
                    onClick={() => setViewMode("grid")}
                    className={`flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      viewMode === "grid" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <LayoutGrid className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === "list"}
                    aria-label="列表视图"
                    onClick={() => setViewMode("list")}
                    className={`flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      viewMode === "list" ? "bg-background text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <List className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Empty State: Calm Editorial Invitation */}
          {projects.length === 0 ? (
            <section className="mx-auto my-14 max-w-lg text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-sidebar text-primary">
                <FolderKanban className="size-5 stroke-[1.7]" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-lg font-bold tracking-tight text-foreground">
                欢迎使用 Refolio Studio
              </h2>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                将零散的 AI 对话沉淀在 <strong className="font-medium text-foreground">全局素材库</strong>（当前 <span className="tabular-nums">{sourceCount}</span> 个会话），再编排为结构化的教程项目，一键导出离线交互 HTML、Obsidian Markdown 或发布静态站点。
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {sourceCount > 0 ? (
                  <>
                    <Button size="sm" className="gap-1.5" onClick={onOpenQuickInitNewProject}>
                      <Sparkles className="size-3.5" aria-hidden="true" />
                      <span>从素材库生成第一个项目</span>
                    </Button>
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={onCreateNewProject}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>新建空白项目</span>
                    </Button>
                    <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={onOpenSources}>
                      <span>浏览素材库 ({sourceCount})</span>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" className="gap-1.5" onClick={onTriggerImport}>
                      <Upload className="size-3.5" aria-hidden="true" />
                      <span>导入会话源包 (-source.zip)</span>
                    </Button>
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={onCreateNewProject}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>新建空白项目</span>
                    </Button>
                  </>
                )}
              </div>
              <p className="mt-6 text-[11px] text-muted-foreground/80">
                也可以直接把 <code className="rounded bg-muted px-1 py-0.5 font-mono">-source.zip</code> 或 <code className="rounded bg-muted px-1 py-0.5 font-mono">.json</code> 拖入窗口任意位置
              </p>
            </section>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-sidebar/40 px-6 py-12 text-center text-xs text-muted-foreground">
              没有符合筛选条件的项目
            </div>
          ) : viewMode === "grid" ? (
            /* Grid View: Editorial Folio Cards with Outline Preview */
            <div className="studio-project-grid">
              {filteredProjects.map((proj) => {
                const st = countProjectStats(proj);
                const isPublished = proj.publishStatus === "published";
                const isEditing = editingId === proj.id;
                const isOpen = openSet.has(proj.id);
                const previewTitles = proj.sections
                  .flatMap((s) => s.pages.map((pg) => pg.title || "未命名页面"))
                  .slice(0, 3);

                return (
                  <article
                    key={proj.id}
                    className="group relative flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"
                  >
                    <div className="space-y-3">
                      {/* Header row: Title + Status + More menu */}
                      <div className="flex items-start justify-between gap-2">
                        {isEditing ? (
                          <Input
                            autoFocus
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            onBlur={() => commitRename(proj.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                commitRename(proj.id);
                              }
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            aria-label="重命名项目"
                            className="h-7 flex-1 px-2 text-sm font-semibold"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id)}
                            className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <h2 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground transition-colors group-hover:text-primary">
                              {proj.title || "未命名项目"}
                            </h2>
                          </button>
                        )}

                        <div className="flex shrink-0 items-center gap-1">
                          <Badge
                            className={`px-1.5 py-0 text-[10px] ${
                              isPublished
                                ? "border-primary/25 bg-accent text-accent-foreground"
                                : "border-border bg-muted text-muted-foreground"
                            }`}
                          >
                            {isPublished ? (
                              <span className="inline-flex items-center gap-1">
                                <Globe className="size-2.5" aria-hidden="true" />
                                已发布
                              </span>
                            ) : "草稿"}
                          </Badge>

                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label={`更多操作 ${proj.title || "未命名项目"}`}
                                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                                />
                              }
                            >
                              <MoreHorizontal className="size-3.5" aria-hidden="true" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" sideOffset={4} className="w-36 text-xs">
                              <DropdownMenuItem onClick={() => onOpenProject(proj.id)}>
                                <FileText className="size-3.5" aria-hidden="true" />
                                <span>打开编辑</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingId(proj.id);
                                  setTitleDraft(proj.title || "");
                                }}
                              >
                                <Pencil className="size-3.5" aria-hidden="true" />
                                <span>重命名</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={st.includedPages === 0}
                                onClick={() => onExportProject(proj.id)}
                              >
                                <Download className="size-3.5" aria-hidden="true" />
                                <span>导出项目</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setPendingDelete(proj)}
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                <span>删除项目</span>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>

                      {proj.description?.trim() && (
                        <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {proj.description}
                        </p>
                      )}

                      {/* Mini Document Outline Preview */}
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id)}
                        className="block w-full cursor-pointer rounded-lg border border-border/70 bg-sidebar/55 px-3 py-2 text-left transition-colors hover:border-border hover:bg-sidebar"
                      >
                        {previewTitles.length > 0 ? (
                          <ul className="space-y-1 text-[11px] text-muted-foreground">
                            {previewTitles.map((title, idx) => (
                              <li key={idx} className="flex items-center gap-1.5 truncate">
                                <span className="h-1 w-1 shrink-0 rounded-full bg-primary/50" aria-hidden="true" />
                                <span className="truncate">{title}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="py-1 text-[11px] text-muted-foreground/75">空白项目，点击开始编排</div>
                        )}
                      </button>
                    </div>

                    {/* Footer Meta */}
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground tabular-nums">
                      <div className="flex items-center gap-2">
                        <span>{st.sections} 组 {st.pages} 页</span>
                        {isOpen && (
                          <span className="inline-flex items-center gap-1 text-primary">
                            <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                            <span>已打开</span>
                          </span>
                        )}
                      </div>
                      <span
                        className="inline-flex items-center gap-1"
                        title={proj.updatedAt ? new Date(proj.updatedAt).toLocaleString() : undefined}
                      >
                        <Clock className="size-3 opacity-70" aria-hidden="true" />
                        <span>{formatRelativeDate(proj.updatedAt)}</span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* List View: High-density desktop table */
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {filteredProjects.map((proj) => {
                const st = countProjectStats(proj);
                const isPublished = proj.publishStatus === "published";
                const isEditing = editingId === proj.id;
                const isOpen = openSet.has(proj.id);

                return (
                  <div
                    key={proj.id}
                    className="group flex items-center justify-between gap-4 px-4 py-2.5 text-xs transition-colors hover:bg-sidebar/60"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <FileText className={`size-4 shrink-0 ${isOpen ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />
                      {isEditing ? (
                        <Input
                          autoFocus
                          value={titleDraft}
                          onChange={(e) => setTitleDraft(e.target.value)}
                          onBlur={() => commitRename(proj.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              e.preventDefault();
                              commitRename(proj.id);
                            }
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          aria-label="重命名项目"
                          className="h-6.5 max-w-xs px-2 text-xs font-medium"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj.id)}
                          className="min-w-0 truncate font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          {proj.title || "未命名项目"}
                        </button>
                      )}
                      <Badge
                        className={`shrink-0 px-1.5 py-0 text-[10px] ${
                          isPublished
                            ? "border-primary/25 bg-accent text-accent-foreground"
                            : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {isPublished ? "已发布" : "草稿"}
                      </Badge>
                    </div>

                    <div className="flex shrink-0 items-center gap-4 text-[11px] text-muted-foreground tabular-nums">
                      <span className="hidden sm:inline">{st.sections} 组 {st.pages} 页</span>
                      <span className="hidden md:inline">{formatRelativeDate(proj.updatedAt)}</span>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <button
                              type="button"
                              aria-label={`更多操作 ${proj.title || "未命名项目"}`}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            />
                          }
                        >
                          <MoreHorizontal className="size-3.5" aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" sideOffset={4} className="w-36 text-xs">
                          <DropdownMenuItem onClick={() => onOpenProject(proj.id)}>
                            <FileText className="size-3.5" aria-hidden="true" />
                            <span>打开编辑</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setEditingId(proj.id);
                              setTitleDraft(proj.title || "");
                            }}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            <span>重命名</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={st.includedPages === 0}
                            onClick={() => onExportProject(proj.id)}
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            <span>导出项目</span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setPendingDelete(proj)}
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            <span>删除项目</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="确认删除项目？"
        message={pendingDelete
          ? `确定删除项目《${pendingDelete.title || "未命名项目"}》吗？此操作无法撤销，但全局素材库中的原始会话不受影响。`
          : ""}
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteProject(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
