import {
  BookOpen,
  FolderKanban,
  Globe,
  Library,
  Settings,
  Upload
} from "lucide-react";
import type { StudioRoute } from "../router";
import type { StudioBackendMode } from "../storage/studio-db";

type AppShellNavProps = {
  route: StudioRoute;
  macDesktop: boolean;
  backendMode: StudioBackendMode;
  projectCount: number;
  sourceCount: number;
  sitePublished: boolean;
  pendingPairCount: number;
  needsRemoteToken: boolean;
  onActivateProjectsDomain: () => void;
  onNavigate: (next: StudioRoute) => void;
  onTriggerImport: () => void;
};

const BACKEND_TITLE_LABELS: Record<StudioBackendMode, string> = {
  desktop: "桌面版",
  local: "本地服务",
  remote: "远程服务",
  memory: "演示模式"
};

export function AppShellNav({
  route,
  macDesktop,
  backendMode,
  projectCount,
  sourceCount,
  sitePublished,
  pendingPairCount,
  needsRemoteToken,
  onActivateProjectsDomain,
  onNavigate,
  onTriggerImport
}: AppShellNavProps) {
  const settingsAlertCount = pendingPairCount + (needsRemoteToken ? 1 : 0);
  const inProjectsDomain = route.view === "projects" || route.view === "editor";

  return (
    <aside
      aria-label="主功能导航"
      className="flex h-full w-14 shrink-0 flex-col items-center border-r border-border bg-card/90 select-none"
    >
      {/* Top 44px bar: matches every view's h-11 header border across the entire app */}
      <div className="wails-drag-bar flex h-11 w-full shrink-0 items-center justify-center border-b border-border/70">
        {!macDesktop && (
          <button
            type="button"
            onClick={() => onNavigate({ view: "projects" })}
            title={`Refolio Studio (${BACKEND_TITLE_LABELS[backendMode]}) · 回到全部项目`}
            aria-label="回到全部项目"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Primary Domain Navigation (constant width, never expands/collapses) */}
      <nav aria-label="主视图" className="flex flex-1 flex-col items-center gap-1.5 py-2.5">
        <button
          type="button"
          aria-current={inProjectsDomain ? "page" : undefined}
          onClick={onActivateProjectsDomain}
          title={`项目工作区 (${projectCount}) · ⌘1`}
          className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            inProjectsDomain
              ? "bg-secondary text-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          }`}
        >
          {inProjectsDomain && (
            <span
              className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
              aria-hidden="true"
            />
          )}
          <FolderKanban className="size-4" aria-hidden="true" />
          <span className="text-[10px] font-medium leading-3">项目</span>
        </button>

        <button
          type="button"
          aria-current={route.view === "sources" ? "page" : undefined}
          onClick={() => onNavigate({ view: "sources" })}
          title={`全局素材库 (${sourceCount}) · ⌘2`}
          className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            route.view === "sources"
              ? "bg-secondary text-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          }`}
        >
          {route.view === "sources" && (
            <span
              className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
              aria-hidden="true"
            />
          )}
          <Library className="size-4" aria-hidden="true" />
          <span className="text-[10px] font-medium leading-3">素材</span>
          {sourceCount > 0 && (
            <span
              className="absolute right-1 top-1 rounded-full bg-muted px-1 text-[9px] font-semibold leading-3.5 text-muted-foreground"
              aria-hidden="true"
            >
              {sourceCount > 99 ? "99+" : sourceCount}
            </span>
          )}
        </button>

        <button
          type="button"
          aria-current={route.view === "site" ? "page" : undefined}
          onClick={() => onNavigate({ view: "site" })}
          title="站点与发布 · ⌘3"
          className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            route.view === "site"
              ? "bg-secondary text-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          }`}
        >
          {route.view === "site" && (
            <span
              className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
              aria-hidden="true"
            />
          )}
          <Globe className="size-4" aria-hidden="true" />
          <span className="text-[10px] font-medium leading-3">站点</span>
          {sitePublished && (
            <span
              className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
          )}
        </button>
      </nav>

      {/* Bottom Global Utilities */}
      <div className="flex flex-col items-center gap-1.5 border-t border-border/70 py-2.5">
        <button
          type="button"
          onClick={onTriggerImport}
          title="导入会话或项目包 (.zip / .json)"
          className="flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Upload className="size-4" aria-hidden="true" />
          <span className="text-[10px] font-medium leading-3">导入</span>
        </button>

        <button
          type="button"
          aria-current={route.view === "settings" ? "page" : undefined}
          onClick={() => onNavigate({ view: "settings" })}
          title="连接与设置 · ⌘4"
          className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            route.view === "settings"
              ? "bg-secondary text-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
          }`}
        >
          {route.view === "settings" && (
            <span
              className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
              aria-hidden="true"
            />
          )}
          <Settings className="size-4" aria-hidden="true" />
          <span className="text-[10px] font-medium leading-3">设置</span>
          {settingsAlertCount > 0 && (
            <span
              className="absolute right-1 top-1 flex min-w-3.5 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold leading-3.5 text-white"
              aria-hidden="true"
            >
              {settingsAlertCount}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
