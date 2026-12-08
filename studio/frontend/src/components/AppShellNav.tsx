import {
  BookOpen,
  FolderKanban,
  Globe,
  Library,
  Settings,
  Upload
} from "lucide-react";
import { Kbd } from "@ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/tooltip";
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
      className="flex h-full w-14 shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar text-sidebar-foreground select-none"
    >
      {/* Top 40px bar: aligns with every view's h-10 header */}
      <div className="wails-drag-bar flex h-10 w-full shrink-0 items-center justify-center">
        {!macDesktop && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => onNavigate({ view: "projects" })}
                  aria-label="回到全部项目"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground shadow-xs transition-[opacity,transform] hover:opacity-90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <BookOpen className="size-3.5 stroke-[2]" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right">
              <span>Refolio Studio（{BACKEND_TITLE_LABELS[backendMode]}）</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Primary Domain Navigation */}
      <nav aria-label="主视图" className="flex flex-1 flex-col items-center gap-1 py-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-current={inProjectsDomain ? "page" : undefined}
                onClick={onActivateProjectsDomain}
                className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition-colors active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  inProjectsDomain
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              />
            }
          >
            {inProjectsDomain && (
              <span
                className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
                aria-hidden="true"
              />
            )}
            <FolderKanban className="size-[17px] stroke-[1.75]" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-3 tracking-[0.01em]">项目</span>
          </TooltipTrigger>
          <TooltipContent side="right">
            <span>项目工作区 ({projectCount})</span>
            <Kbd>⌘1</Kbd>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-current={route.view === "sources" ? "page" : undefined}
                onClick={() => onNavigate({ view: "sources" })}
                className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition-colors active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  route.view === "sources"
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              />
            }
          >
            {route.view === "sources" && (
              <span
                className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
                aria-hidden="true"
              />
            )}
            <Library className="size-[17px] stroke-[1.75]" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-3 tracking-[0.01em]">素材</span>
            {sourceCount > 0 && (
              <span
                className="absolute right-0.5 top-0.5 rounded-full bg-background/90 px-1 text-[9px] font-semibold leading-3.5 text-muted-foreground tabular-nums ring-1 ring-border"
                aria-hidden="true"
              >
                {sourceCount > 99 ? "99+" : sourceCount}
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent side="right">
            <span>全局素材库 ({sourceCount})</span>
            <Kbd>⌘2</Kbd>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-current={route.view === "site" ? "page" : undefined}
                onClick={() => onNavigate({ view: "site" })}
                className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition-colors active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  route.view === "site"
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              />
            }
          >
            {route.view === "site" && (
              <span
                className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
                aria-hidden="true"
              />
            )}
            <Globe className="size-[17px] stroke-[1.75]" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-3 tracking-[0.01em]">站点</span>
            {sitePublished && (
              <span
                className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary ring-2 ring-sidebar"
                aria-hidden="true"
              />
            )}
          </TooltipTrigger>
          <TooltipContent side="right">
            <span>站点与发布</span>
            <Kbd>⌘3</Kbd>
          </TooltipContent>
        </Tooltip>
      </nav>

      {/* Bottom Global Utilities */}
      <div className="flex flex-col items-center gap-1 py-2.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={onTriggerImport}
                className="flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              />
            }
          >
            <Upload className="size-[17px] stroke-[1.75]" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-3 tracking-[0.01em]">导入</span>
          </TooltipTrigger>
          <TooltipContent side="right">
            <span>导入会话或项目包 (.zip / .json)</span>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-current={route.view === "settings" ? "page" : undefined}
                onClick={() => onNavigate({ view: "settings" })}
                className={`relative flex w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition-colors active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  route.view === "settings"
                    ? "bg-accent text-primary"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              />
            }
          >
            {route.view === "settings" && (
              <span
                className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-primary"
                aria-hidden="true"
              />
            )}
            <Settings className="size-[17px] stroke-[1.75]" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-3 tracking-[0.01em]">设置</span>
            {settingsAlertCount > 0 && (
              <span
                className="absolute right-0.5 top-0.5 flex min-w-3.5 items-center justify-center rounded-full bg-proofing px-1 text-[9px] font-bold leading-3.5 text-white tabular-nums"
                aria-hidden="true"
              >
                {settingsAlertCount}
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent side="right">
            <span>连接与设置</span>
            <Kbd>⌘4</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
    </aside>
  );
}
