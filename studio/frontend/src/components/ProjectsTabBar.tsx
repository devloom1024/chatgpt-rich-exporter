import {
  FileText,
  FolderKanban,
  Plus,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { Button } from "@ui/button";

type ProjectsTabBarProps = {
  macDesktop: boolean;
  activeTab: "all" | string;
  totalProjectCount: number;
  openProjects: StudioProject[];
  sourceCount: number;
  onSelectAllProjects: () => void;
  onSelectProjectTab: (projectId: string) => void;
  onCloseProjectTab: (projectId: string) => void;
  onCreateNewProject: () => void;
  onOpenQuickInitNewProject: () => void;
  onTriggerImport: () => void;
};

export function ProjectsTabBar({
  macDesktop,
  activeTab,
  totalProjectCount,
  openProjects,
  sourceCount,
  onSelectAllProjects,
  onSelectProjectTab,
  onCloseProjectTab,
  onCreateNewProject,
  onOpenQuickInitNewProject,
  onTriggerImport
}: ProjectsTabBarProps) {
  const isAllActive = activeTab === "all";

  return (
    <header
      className={`wails-drag-bar relative z-20 flex h-11 w-full shrink-0 items-end justify-between gap-2 border-b border-border bg-muted/45 pr-3 select-none ${
        macDesktop ? "pl-9" : "pl-2.5"
      }`}
    >
      {/* Left: Pinned "全部项目" Tab + Closable Open Project Tabs + "+" button */}
      <nav
        aria-label="项目标签页"
        className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* Pinned All Projects Tab */}
        <button
          type="button"
          aria-current={isAllActive ? "page" : undefined}
          onClick={onSelectAllProjects}
          className={`relative -mb-px flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-xl border border-b-0 px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            isAllActive
              ? "border-border bg-background text-foreground"
              : "border-transparent bg-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          }`}
        >
          <FolderKanban className="size-3.5 shrink-0" aria-hidden="true" />
          <span>全部项目</span>
          <span className="rounded-full bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
            {totalProjectCount}
          </span>
        </button>

        {/* Open Project Tabs */}
        {openProjects.map((proj) => {
          const isActive = activeTab === proj.id;
          return (
            <div
              key={proj.id}
              onMouseDown={(e) => {
                // Middle click closes tab just like browser / Apifox / VS Code
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseProjectTab(proj.id);
                }
              }}
              className={`group relative -mb-px flex h-9 max-w-48 shrink-0 items-center gap-1 rounded-t-xl border border-b-0 pl-2.5 pr-1.5 text-xs transition-colors ${
                isActive
                  ? "border-border bg-card font-medium text-foreground"
                  : "border-transparent bg-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              }`}
            >
              <button
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelectProjectTab(proj.id)}
                title={proj.title || "未命名项目"}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate rounded py-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
              >
                <FileText className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                <span className="truncate">{proj.title || "未命名项目"}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseProjectTab(proj.id);
                }}
                title={`关闭标签页 ${proj.title || "未命名项目"}`}
                aria-label={`关闭标签页 ${proj.title || "未命名项目"}`}
                className={`inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring ${
                  isActive ? "opacity-75 hover:opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                }`}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {/* Quick "+" New Project Tab button */}
        <button
          type="button"
          onClick={onCreateNewProject}
          title="新建空白项目"
          aria-label="新建空白项目"
          className="mb-1 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      </nav>

      {/* Right actions when on "全部项目" tab (in editor tabs, keep right side open for clean drag area) */}
      {isAllActive && (
        <div className="mb-1.5 flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={onTriggerImport}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">导入</span>
          </Button>
          {sourceCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 rounded-full px-3 text-xs"
              onClick={onOpenQuickInitNewProject}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>从素材库生成</span>
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
            onClick={onCreateNewProject}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>新建项目</span>
          </Button>
        </div>
      )}
    </header>
  );
}
