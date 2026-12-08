import { useEffect, useRef, useState } from "react";
import {
  FileText,
  FolderKanban,
  Plus,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import type { StudioProject } from "@core/contracts";
import { Button } from "@refolio/ui/components/button";
import { Input } from "@refolio/ui/components/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";

type ProjectsTabBarProps = {
  macDesktop: boolean;
  activeTab: "all" | string;
  totalProjectCount: number;
  openProjects: StudioProject[];
  sourceCount: number;
  onSelectAllProjects: () => void;
  onSelectProjectTab: (projectId: string) => void;
  onCloseProjectTab: (projectId: string) => void;
  onRenameProject: (projectId: string, title: string) => void;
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
  onRenameProject,
  onCreateNewProject,
  onOpenQuickInitNewProject,
  onTriggerImport
}: ProjectsTabBarProps) {
  const isAllActive = activeTab === "all";
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const activeTabRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeTabRef.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest"
    });
  }, [activeTab]);

  const commitRename = (projectId: string) => {
    if (titleDraft.trim()) {
      onRenameProject(projectId, titleDraft.trim());
    }
    setEditingTabId(null);
  };

  return (
    <header
      className={`wails-drag-bar relative z-20 flex h-10 w-full shrink-0 items-end justify-between gap-2 border-b border-sidebar-border bg-sidebar pr-3 select-none ${
        macDesktop ? "pl-9" : "pl-2.5"
      }`}
    >
      {/* Left: Pinned "全部项目" Tab + Closable Open Project Tabs + "+" */}
      <nav
        aria-label="项目标签页"
        className="studio-tabs-scroller flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* Pinned All Projects Tab */}
        <button
          type="button"
          aria-current={isAllActive ? "page" : undefined}
          onClick={onSelectAllProjects}
          className={`relative -mb-px flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border border-b-0 px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            isAllActive
              ? "border-border bg-background text-foreground"
              : "border-transparent bg-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          }`}
        >
          <FolderKanban className={`size-3.5 shrink-0 ${isAllActive ? "text-primary" : "opacity-75"}`} aria-hidden="true" />
          <span>全部项目</span>
          <span className="rounded bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground tabular-nums">
            {totalProjectCount}
          </span>
        </button>

        {/* Open Project Tabs: inactive tabs shrink gracefully, active tab stays readable */}
        {openProjects.map((proj) => {
          const isActive = activeTab === proj.id;
          const isEditing = editingTabId === proj.id;

          return (
            <div
              key={proj.id}
              ref={isActive ? activeTabRef : undefined}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseProjectTab(proj.id);
                }
              }}
              className={`group relative -mb-px flex h-8 items-center gap-1 rounded-t-lg border border-b-0 pl-2.5 pr-1 text-xs transition-colors ${
                isActive
                  ? "min-w-max max-w-64 shrink-0 border-border bg-background font-medium text-foreground"
                  : "min-w-28 max-w-44 shrink border-transparent bg-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              }`}
            >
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
                    if (e.key === "Escape") setEditingTabId(null);
                  }}
                  aria-label="项目名称"
                  className="h-6 w-36 rounded px-1.5 text-xs font-medium"
                />
              ) : (
                <button
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelectProjectTab(proj.id)}
                  onDoubleClick={() => {
                    setTitleDraft(proj.title || "");
                    setEditingTabId(proj.id);
                  }}
                  title={isActive ? `${proj.title || "未命名项目"}（双击重命名）` : (proj.title || "未命名项目")}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded py-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <FileText
                    className={`size-3.5 shrink-0 ${isActive ? "text-primary" : "opacity-65"}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{proj.title || "未命名项目"}</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseProjectTab(proj.id);
                }}
                aria-label={`关闭标签页 ${proj.title || "未命名项目"}`}
                className={`studio-hover-reveal inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring ${
                  isActive ? "opacity-70 hover:opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                }`}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {/* Quick "+" New Project Tab button */}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={onCreateNewProject}
                aria-label="新建空白项目"
                className="mb-1 flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
            }
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="bottom">新建空白项目</TooltipContent>
        </Tooltip>
      </nav>

      {/* Right actions only when Projects Hub has projects (avoids duplicating Empty State CTAs) */}
      {isAllActive && totalProjectCount > 0 && (
        <div className="mb-1 flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={onTriggerImport}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">导入</span>
          </Button>
          {sourceCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              onClick={onOpenQuickInitNewProject}
            >
              <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
              <span>从素材生成</span>
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs"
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
