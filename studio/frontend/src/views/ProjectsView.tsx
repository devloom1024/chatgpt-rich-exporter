import { useMemo, useState } from "react";
import { Download, FileText, FolderKanban, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
} from "@refolio/ui/components/dropdown-menu";
import { Input } from "@refolio/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@refolio/ui/components/native-select";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ProjectMark } from "../components/ProjectMark";
import { cn } from "../lib/utils";

type ProjectsViewProps = {
  projects: StudioProject[];
  onOpenProject: (projectId: string) => void;
  onCreateNewProject: () => void;
  onEditProjectDetails: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onExportProject: (projectId: string) => void;
};

type StatusFilter = "all" | "published" | "draft";

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "刚刚更新";
  if (minutes < 60) return minutes + " 分钟前";
  if (minutes < 1440) return Math.floor(minutes / 60) + " 小时前";
  return date.toLocaleDateString();
}

export function ProjectsView({ projects, onOpenProject, onCreateNewProject, onEditProjectDetails, onDeleteProject, onExportProject }: ProjectsViewProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [pendingDelete, setPendingDelete] = useState<StudioProject | null>(null);

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    return projects.filter((project) => {
      const status = project.publishStatus === "published" ? "published" : "draft";
      if (statusFilter !== "all" && statusFilter !== status) return false;
      return !query || [project.title, project.description, project.slug, ...(project.tags || [])]
        .some((value) => value?.toLowerCase().includes(query));
    });
  }, [projects, search, statusFilter]);

  const createProjectButton = (
    <Button type="button" onClick={onCreateNewProject}>
      <Plus data-icon="inline-start" aria-hidden="true" />
      新建项目
    </Button>
  );

  return (
    <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto bg-background px-4 py-6 sm:px-7">
      <div className="@container mx-auto flex max-w-(--studio-page-width) flex-col gap-4">
        <header className="flex flex-col gap-4">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">全部项目</h1>

          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <search className="relative min-w-0 basis-full @lg:max-w-xs @lg:flex-[1_1_12rem]">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索项目"
                  aria-label="搜索项目"
                  className="w-full pl-9"
                />
              </search>
              <NativeSelect
                aria-label="按发布状态筛选"
                value={statusFilter}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "all" || value === "published" || value === "draft") setStatusFilter(value);
                }}
              >
                <NativeSelectOption value="all">全部状态</NativeSelectOption>
                <NativeSelectOption value="published">已发布</NativeSelectOption>
                <NativeSelectOption value="draft">草稿</NativeSelectOption>
              </NativeSelect>
              <div className="ms-auto">{createProjectButton}</div>
            </div>
          )}
        </header>

        {projects.length === 0 ? (
          <section className="flex flex-col items-center gap-3 rounded-xl border border-(--studio-chrome-border) px-4 py-14 text-center">
            <FolderKanban className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight">还没有项目</h2>
            <p className="text-sm text-muted-foreground">新建空白项目，或从素材库生成目录与页面。</p>
            <div className="mt-1">{createProjectButton}</div>
          </section>
        ) : filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-sm text-muted-foreground">
            <p role="status">没有匹配的项目</p>
            <Button variant="outline" size="sm" onClick={() => { setSearch(""); setStatusFilter("all"); }}>清除筛选</Button>
          </div>
        ) : (
          <div className="studio-project-grid">
            {filteredProjects.map((project) => {
              const title = project.title || "未命名项目";
              const updated = formatRelativeDate(project.updatedAt);
              const isPublished = project.publishStatus === "published";
              return (
                <article
                  key={project.id}
                  className="relative flex min-h-26 min-w-0 flex-col gap-2.5 rounded-xl border border-(--studio-chrome-border) bg-card p-4 transition-colors hover:border-input hover:bg-muted/30 motion-reduce:transition-none"
                >
                  <div className="flex min-w-0 items-center gap-2.5 pe-8">
                    <ProjectMark title={title} logo={project.logo} className="size-9" />
                    <h2 className="min-w-0 text-base font-semibold">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="line-clamp-2 cursor-pointer break-anywhere text-start outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-foreground"
                      >
                        {title}
                      </button>
                    </h2>
                  </div>
                  {project.description?.trim() && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>
                  )}
                  <div className="mt-auto flex min-w-0 items-center gap-3">
                    {updated && <time dateTime={project.updatedAt} className="text-xs text-muted-foreground tabular-nums">{updated}</time>}
                    <Badge variant="secondary" className={cn("ms-auto", isPublished && "studio-project-status-published")}>
                      {isPublished ? "已发布" : "草稿"}
                    </Badge>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={"更多操作 " + title}
                        className="absolute end-3 top-3 z-10 cursor-pointer text-muted-foreground focus-visible:ring-foreground motion-reduce:transition-none"
                      />
                    }>
                      <MoreHorizontal aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={4}>
                      <DropdownMenuItem onClick={() => onOpenProject(project.id)}>
                        <FileText aria-hidden="true" />打开编辑
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onEditProjectDetails(project.id)}>
                        <Pencil aria-hidden="true" />项目资料
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onExportProject(project.id)}>
                        <Download aria-hidden="true" />导出项目
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setPendingDelete(project)}>
                        <Trash2 aria-hidden="true" />删除项目
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="确认删除项目？"
        message={pendingDelete ? "确定删除项目《" + (pendingDelete.title || "未命名项目") + "》吗？此操作无法撤销，素材库中的原始会话会保留。" : ""}
        confirmLabel="确认删除"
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
