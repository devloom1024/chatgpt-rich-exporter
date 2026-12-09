import { useMemo, useState } from "react";
import { Download, FileText, FolderKanban, LayoutGrid, List, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { Button } from "@refolio/ui/components/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
} from "@refolio/ui/components/dropdown-menu";
import { Input } from "@refolio/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@refolio/ui/components/native-select";
import { ToggleGroup, ToggleGroupItem } from "@refolio/ui/components/toggle-group";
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
type ViewMode = "grid" | "list";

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
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [pendingDelete, setPendingDelete] = useState<StudioProject | null>(null);
  const isGrid = viewMode === "grid";

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    return projects.filter((project) => {
      const status = project.publishStatus === "published" ? "published" : "draft";
      if (statusFilter !== "all" && statusFilter !== status) return false;
      return !query || [project.title, project.description, project.slug, ...(project.tags || [])]
        .some((value) => value?.toLowerCase().includes(query));
    });
  }, [projects, search, statusFilter]);

  return (
    <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto bg-background px-4 py-6 sm:px-7">
      <div className="mx-auto flex max-w-(--studio-page-width) flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">全部项目</h1>
          <Button onClick={onCreateNewProject}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            新建项目
          </Button>
        </header>

        {projects.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-[1_1_20rem] flex-wrap items-center gap-2">
              <search className="relative min-w-0 max-w-xs flex-[1_1_12rem]">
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
            </div>
            <ToggleGroup
              spacing={0}
              variant="outline"
              value={[viewMode]}
              aria-label="切换视图布局"
              onValueChange={([value]) => {
                if (value === "grid" || value === "list") setViewMode(value);
              }}
            >
              <ToggleGroupItem value="grid" aria-label="网格视图" title="网格视图">
                <LayoutGrid aria-hidden="true" />
              </ToggleGroupItem>
              <ToggleGroupItem value="list" aria-label="列表视图" title="列表视图">
                <List aria-hidden="true" />
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}

        {projects.length === 0 ? (
          <section className="flex flex-col items-center gap-3 rounded-xl border border-(--studio-chrome-border) px-4 py-14 text-center">
            <FolderKanban className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight">还没有项目</h2>
            <p className="text-sm text-muted-foreground">新建空白项目，或从素材库生成目录与页面。</p>
          </section>
        ) : filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-sm text-muted-foreground">
            <p role="status">没有匹配的项目</p>
            <Button variant="outline" size="sm" onClick={() => { setSearch(""); setStatusFilter("all"); }}>清除筛选</Button>
          </div>
        ) : (
          <div className={isGrid ? "studio-project-grid" : "divide-y divide-(--studio-chrome-border) border-y border-(--studio-chrome-border)"}>
            {filteredProjects.map((project) => {
              const title = project.title || "未命名项目";
              const { pages } = countProjectStats(project);
              const updated = formatRelativeDate(project.updatedAt);
              return (
                <article
                  key={project.id}
                  className={cn(
                    "relative min-w-0 transition-colors focus-within:ring-2 focus-within:ring-ring/50",
                    isGrid
                      ? "flex min-h-32 flex-col gap-3 rounded-xl border border-(--studio-chrome-border) bg-card p-4 hover:border-input hover:bg-muted/30"
                      : "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-2.5 hover:bg-muted/50"
                  )}
                >
                  <div className={cn("flex min-w-0 items-center gap-2.5", isGrid ? "pe-7" : "flex-[1_1_11rem]")}>
                    <ProjectMark title={title} logo={project.logo} className={isGrid ? "size-9" : "size-7 rounded-md text-xs"} />
                    <h2 className={cn("min-w-0 font-semibold", isGrid ? "text-base" : "text-sm")}>
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="line-clamp-2 cursor-pointer text-left break-anywhere outline-none after:absolute after:inset-0 after:content-['']"
                      >
                        {title}
                      </button>
                    </h2>
                  </div>
                  {isGrid && project.description?.trim() && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>
                  )}
                  <div className={cn(
                    "flex min-w-0 items-center gap-3 text-xs text-muted-foreground tabular-nums",
                    isGrid ? "mt-auto justify-between" : "shrink-0"
                  )}>
                    <span>{pages} 页{updated && " · " + updated}</span>
                    <span>{project.publishStatus === "published" ? "已发布" : "草稿"}</span>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={"更多操作 " + title}
                        className={cn("z-10", isGrid ? "absolute top-3 end-3" : "relative ms-auto")}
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
