import { useMemo, useState } from "react";
import {
  Clock,
  Download,
  FileText,
  FolderKanban,
  Globe,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <h1 className="sr-only">全部项目</h1>

      {/* Main Content */}
      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Search & Filter Toolbar */}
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

              <div className="flex items-center gap-1 rounded-full border border-border bg-muted/60 p-0.5 text-xs" role="group" aria-label="按发布状态筛选">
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
                    className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      statusFilter === key
                        ? "bg-card text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Empty States */}
          {projects.length === 0 ? (
            <section className="mx-auto my-12 max-w-lg rounded-3xl border border-dashed border-border bg-card/70 px-8 py-14 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-background text-foreground shadow-xs">
                <FolderKanban className="size-6 stroke-[1.6]" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-foreground">欢迎使用 Refolio Studio</h2>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                将零散的 AI 对话沉淀在<strong>全局素材库</strong>（当前 {sourceCount} 个会话），再按主题编排为结构化的教程项目，一键导出离线交互 HTML、Obsidian Markdown 或发布静态站点。
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {sourceCount > 0 ? (
                  <>
                    <Button className="gap-1.5" onClick={onOpenQuickInitNewProject}>
                      <Sparkles className="size-3.5" aria-hidden="true" />
                      <span>从素材库生成第一个项目</span>
                    </Button>
                    <Button variant="outline" className="gap-1.5" onClick={onCreateNewProject}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>新建空白项目</span>
                    </Button>
                    <Button variant="ghost" className="gap-1.5" onClick={onOpenSources}>
                      <span>浏览素材库 ({sourceCount})</span>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button className="gap-1.5" onClick={onTriggerImport}>
                      <Upload className="size-3.5" aria-hidden="true" />
                      <span>导入会话源包 (-source.zip)</span>
                    </Button>
                    <Button variant="outline" className="gap-1.5" onClick={onCreateNewProject}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>新建空白项目</span>
                    </Button>
                  </>
                )}
              </div>
            </section>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-14 text-center text-xs text-muted-foreground">
              没有符合筛选条件的项目
            </div>
          ) : (
            <div className="studio-project-grid">
              {filteredProjects.map((proj) => {
                const st = countProjectStats(proj);
                const isPublished = proj.publishStatus === "published";
                const isEditing = editingId === proj.id;

                return (
                  <article
                    key={proj.id}
                    className="studio-project-card group relative flex flex-col justify-between rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-input hover:bg-card"
                  >
                    {/* Top: Title & Status */}
                    <div className="space-y-2.5">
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
                            className="min-w-0 flex-1 cursor-pointer rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <h2 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground group-hover:text-primary">
                              {proj.title || "未命名项目"}
                            </h2>
                          </button>
                        )}

                        <Badge
                          className={`shrink-0 px-2 py-0.5 text-[10px] ${
                            isPublished
                              ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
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
                      </div>

                      {proj.description?.trim() && (
                        <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {proj.description}
                        </p>
                      )}

                      {/* Stats & Tags */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 rounded-md bg-secondary/70 px-2 py-0.5">
                          <FileText className="size-3" aria-hidden="true" />
                          {st.sections} 分组 · {st.pages} 页面
                        </span>
                        {openSet.has(proj.id) && (
                          <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            已打开
                          </span>
                        )}
                        {proj.slug && (
                          <span className="truncate rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[10px]">
                            /{proj.slug}
                          </span>
                        )}
                      </div>

                      {proj.tags && proj.tags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {proj.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] text-muted-foreground"
                            >
                              #{tag}
                            </span>
                          ))}
                          {proj.tags.length > 3 && (
                            <span className="text-[10px] text-muted-foreground">+{proj.tags.length - 3}</span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Footer: Updated time + Actions */}
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                        title={proj.updatedAt ? new Date(proj.updatedAt).toLocaleString() : undefined}
                      >
                        <Clock className="size-3" aria-hidden="true" />
                        {formatRelativeDate(proj.updatedAt)}
                      </span>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(proj.id);
                            setTitleDraft(proj.title);
                          }}
                          title="重命名项目"
                          aria-label={`重命名项目 ${proj.title}`}
                          className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-secondary hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={st.includedPages === 0}
                          onClick={() => onExportProject(proj.id)}
                          title={st.includedPages === 0 ? "暂无可导出页面" : "导出此项目"}
                          aria-label={`导出项目 ${proj.title}`}
                          className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-secondary hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(proj)}
                          title="删除项目"
                          aria-label={`删除项目 ${proj.title}`}
                          className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg p-1 text-muted-foreground opacity-70 transition-opacity hover:bg-destructive/10 hover:text-destructive hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="ml-1 h-7 rounded-full px-2.5 text-[11px]"
                          onClick={() => onOpenProject(proj.id)}
                        >
                          打开编辑
                        </Button>
                      </div>
                    </div>
                  </article>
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
