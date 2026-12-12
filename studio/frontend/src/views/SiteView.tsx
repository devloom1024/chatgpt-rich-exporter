import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileEdit,
  Loader2,
  Search
} from "lucide-react";
import type { SiteConfig, SiteThemePreset, StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { slugify } from "@site/slug";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import { Checkbox } from "@refolio/ui/components/checkbox";
import { Input } from "@refolio/ui/components/input";
import { Skeleton } from "@refolio/ui/components/skeleton";
import { Textarea } from "@refolio/ui/components/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";
import { ProjectMark } from "../components/ProjectMark";
import { cn } from "../lib/utils";
import type { StudioSnapshotStatus } from "../state/useStudioStore";
import type { SitePublishStatus, StudioBackendMode } from "../storage/studio-db";
import { resolveSitePreviewUrl } from "../loaders/site-publisher";

type ProjectPublishDraft = {
  id: string;
  included: boolean;
  slug: string;
  tagsText: string;
};

type SiteViewProps = {
  macDesktop: boolean;
  loadStatus: StudioSnapshotStatus;
  onRetryLoad: () => Promise<void>;
  projects: StudioProject[];
  initialConfig: SiteConfig;
  publishStatus: SitePublishStatus | null;
  backendMode: StudioBackendMode;
  onSaveConfig: (config: SiteConfig, updatedProjects: StudioProject[]) => Promise<void>;
  onPublish: (config: SiteConfig, updatedProjects: StudioProject[], selectedProjects: StudioProject[]) => Promise<void>;
  onDownloadZip: (config: SiteConfig, updatedProjects: StudioProject[], selectedProjects: StudioProject[]) => Promise<void>;
  onOpenProject: (projectId: string) => void;
};

const ACCENT_PRESETS = [
  { label: "装帧书布绿", value: "", previewColor: "#1e6b5a" },
  { label: "科技蓝", value: "#2563eb", previewColor: "#2563eb" },
  { label: "墨黑极简", value: "#16191d", previewColor: "#16191d" },
  { label: "靛紫", value: "#6d28d9", previewColor: "#6d28d9" },
  { label: "暖琥珀", value: "#b45309", previewColor: "#b45309" }
];

function buildInitialDrafts(projects: StudioProject[]): Record<string, ProjectPublishDraft> {
  const anyMarked = projects.some((p) => p.publishStatus === "published");
  const map: Record<string, ProjectPublishDraft> = {};
  for (const p of projects) {
    const hasPages = countProjectStats(p).includedPages > 0;
    map[p.id] = {
      id: p.id,
      included: anyMarked ? p.publishStatus === "published" : hasPages,
      slug: p.slug || slugify(p.title, "tutorial"),
      tagsText: (p.tags || []).join(", ")
    };
  }
  return map;
}

export function SiteView({ loadStatus, onRetryLoad, ...props }: SiteViewProps) {
  if (loadStatus === "ready") return <SiteEditor {...props} />;

  return (
    <div className="studio-site flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className={cn("studio-scroll-region min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-8 sm:px-7", props.macDesktop && "pt-9")}>
        <div className="mx-auto flex max-w-(--studio-page-width) flex-col gap-6">
          <h1 className="wails-drag-bar text-xl font-semibold tracking-tight sm:text-2xl">站点与发布</h1>
          {loadStatus === "loading" ? (
            <>
              <span role="status" className="sr-only">正在加载站点</span>
              <div aria-busy="true" className="studio-site-columns">
                <div aria-hidden="true" className="flex flex-col gap-6">
                  <div className="flex flex-col gap-3">
                    <Skeleton className="h-5 w-24 motion-reduce:animate-none" />
                    {[64, 48, 76].map((width) => (
                      <div key={width} className="flex items-center gap-3 border-b border-(--studio-chrome-border) py-2">
                        <Skeleton className="size-4 motion-reduce:animate-none" />
                        <Skeleton className="h-4 motion-reduce:animate-none" style={{ width: `${width}%` }} />
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-3">
                    <Skeleton className="h-5 w-20 motion-reduce:animate-none" />
                    <Skeleton className="h-8 w-full motion-reduce:animate-none" />
                    <Skeleton className="h-16 w-full motion-reduce:animate-none" />
                  </div>
                </div>
                <div aria-hidden="true" className="flex flex-col gap-3">
                  <Skeleton className="h-5 w-20 motion-reduce:animate-none" />
                  <div className="flex min-h-80 flex-col gap-3 rounded-xl border border-(--studio-chrome-border) p-4">
                    <Skeleton className="h-4 w-1/2 motion-reduce:animate-none" />
                    <Skeleton className="h-6 w-3/4 motion-reduce:animate-none" />
                    <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
                    <Skeleton className="mt-3 h-20 w-full motion-reduce:animate-none" />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <section className="flex flex-col items-center gap-3 rounded-xl border border-(--studio-chrome-border) px-4 py-12 text-center">
              <h2 role="alert" className="text-lg font-semibold tracking-tight">站点加载失败</h2>
              <Button variant="outline" onClick={() => { void onRetryLoad(); }}>重试</Button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function SiteEditor({
  macDesktop,
  projects,
  initialConfig,
  publishStatus,
  backendMode,
  onSaveConfig,
  onPublish,
  onDownloadZip,
  onOpenProject
}: Omit<SiteViewProps, "loadStatus" | "onRetryLoad">) {
  const [config, setConfig] = useState<SiteConfig>({ ...initialConfig });
  const [drafts, setDrafts] = useState<Record<string, ProjectPublishDraft>>(() => buildInitialDrafts(projects));
  const [busyAction, setBusyAction] = useState<"save" | "publish" | "zip" | null>(null);
  const [localError, setLocalError] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setConfig({ ...initialConfig });
  }, [initialConfig]);

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, ProjectPublishDraft> = {};
      const anyMarked = projects.some((p) => p.publishStatus === "published");
      for (const p of projects) {
        if (prev[p.id]) {
          next[p.id] = prev[p.id]!;
        } else {
          const hasPages = countProjectStats(p).includedPages > 0;
          next[p.id] = {
            id: p.id,
            included: anyMarked ? p.publishStatus === "published" : hasPages,
            slug: p.slug || slugify(p.title, "tutorial"),
            tagsText: (p.tags || []).join(", ")
          };
        }
      }
      return next;
    });
  }, [projects]);

  const publishableProjects = useMemo(
    () => projects.map((p) => ({ project: p, stats: countProjectStats(p) })),
    [projects]
  );

  const selectedList = useMemo(
    () => publishableProjects.filter(({ project, stats }) => drafts[project.id]?.included && stats.includedPages > 0),
    [publishableProjects, drafts]
  );

  const selectedCount = selectedList.length;

  const totalSelectedPages = useMemo(
    () => selectedList.reduce((sum, item) => sum + item.stats.includedPages, 0),
    [selectedList]
  );

  const buildMergedProjects = (): { updatedProjects: StudioProject[]; selectedProjects: StudioProject[] } => {
    const now = new Date().toISOString();
    const updatedProjects: StudioProject[] = [];
    const selectedProjects: StudioProject[] = [];

    for (const p of projects) {
      const d = drafts[p.id];
      const nextTags = d
        ? d.tagsText.split(/[,，]/).map((t) => t.trim()).filter(Boolean)
        : (p.tags || []);
      const nextSlug = d?.slug.trim() ? slugify(d.slug.trim(), "tutorial") : (p.slug || slugify(p.title, "tutorial"));
      const nextStatus = d?.included ? ("published" as const) : ("draft" as const);

      const changed = (
        p.publishStatus !== nextStatus ||
        p.slug !== nextSlug ||
        JSON.stringify(p.tags || []) !== JSON.stringify(nextTags)
      );
      const merged: StudioProject = changed
        ? {
            ...p,
            publishStatus: nextStatus,
            slug: nextSlug,
            tags: nextTags,
            updatedAt: now
          }
        : p;
      updatedProjects.push(merged);
      if (d?.included && countProjectStats(merged).includedPages > 0) {
        selectedProjects.push(merged);
      }
    }
    return { updatedProjects, selectedProjects };
  };

  const handleRun = async (action: "save" | "publish" | "zip") => {
    setLocalError("");
    setSavedNotice(false);
    const { updatedProjects, selectedProjects } = buildMergedProjects();
    if (action !== "save" && selectedProjects.length === 0) {
      setLocalError("请至少勾选 1 个包含页面的教程项目再编译或发布");
      return;
    }
    setBusyAction(action);
    try {
      if (action === "save") {
        await onSaveConfig(config, updatedProjects);
        setSavedNotice(true);
      } else if (action === "publish") {
        await onPublish(config, updatedProjects, selectedProjects);
      } else {
        await onDownloadZip(config, updatedProjects, selectedProjects);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusyAction(null);
    }
  };

  const previewUrl = resolveSitePreviewUrl(publishStatus);
  const canHostPublish = backendMode !== "memory";

  // Live preview computed styles (1:1 mirror of packages/site/src/styles.ts)
  const isEditorial = config.theme === "editorial";
  const previewAccent = config.accentColor || "#1e6b5a";
  const previewSiteTitle = config.title.trim() || "Refolio Tutorials";
  const previewSiteDesc = config.description.trim() || "精选互动教程与知识库";
  const previewBrandChar = (previewSiteTitle[0] || "R").toUpperCase();
  const singlePreviewProject = selectedCount === 1 ? selectedList[0]?.project : null;

  return (
    <div className="studio-site flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className={cn("studio-scroll-region min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-8 sm:px-7", macDesktop && "pt-9")}>
        <div className="mx-auto flex max-w-(--studio-page-width) flex-col gap-6">
          <header className="wails-drag-bar flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">站点与发布</h1>
            <div role="group" aria-label="站点操作" className="flex flex-wrap items-center gap-1">
              <Button
                variant="ghost"
                disabled={Boolean(busyAction)}
                onClick={() => { void handleRun("save"); }}
              >
                {busyAction === "save" ? "保存中…" : savedNotice ? "已保存" : "保存配置"}
              </Button>
              {canHostPublish ? (
                <>
                  <Tooltip>
                    <TooltipTrigger render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={busyAction === "zip" ? "正在导出静态站 ZIP" : "导出静态站 ZIP"}
                        disabled={Boolean(busyAction) || selectedCount === 0}
                        onClick={() => { void handleRun("zip"); }}
                      />
                    }>
                      {busyAction === "zip" ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                    </TooltipTrigger>
                    <TooltipContent side="bottom">导出静态站 ZIP</TooltipContent>
                  </Tooltip>
                  <Button
                    disabled={Boolean(busyAction) || selectedCount === 0}
                    onClick={() => { void handleRun("publish"); }}
                  >
                    {busyAction === "publish" ? "发布中…" : backendMode === "remote" ? "发布公开站点" : "发布站点"}
                  </Button>
                </>
              ) : (
                <Button
                  disabled={Boolean(busyAction) || selectedCount === 0}
                  onClick={() => { void handleRun("zip"); }}
                >
                  {busyAction === "zip" ? "导出中…" : "导出静态站 ZIP"}
                </Button>
              )}
            </div>
          </header>
          {localError && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {localError}
            </div>
          )}

          <div className="studio-site-columns">
            <div className="flex min-w-0 flex-col gap-7">
              <section aria-labelledby="site-projects-heading" className="flex flex-col gap-3">
                <header className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="site-projects-heading" className="text-base font-semibold tracking-tight">
                    发布目录
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    已选 {selectedCount} 个项目 · {totalSelectedPages} 页
                  </span>
                </header>

                {publishableProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
                    暂无可发布的项目，请先在项目库创建并添加页面内容。
                  </div>
                ) : (
                  <div className="divide-y divide-(--studio-chrome-border) border-y border-(--studio-chrome-border)">
                    {publishableProjects.map(({ project: p, stats }) => {
                      const draft = drafts[p.id];
                      const disabled = stats.includedPages === 0;
                      const checked = Boolean(draft?.included) && !disabled;

                      return (
                        <div
                          key={p.id}
                          className="py-3 text-sm"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <label
                              htmlFor={`site-pub-proj-${p.id}`}
                              className={`flex min-w-0 flex-1 items-center gap-2.5 font-medium text-foreground ${
                                disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                              }`}
                            >
                              <Checkbox
                                id={`site-pub-proj-${p.id}`}
                                disabled={disabled}
                                checked={checked}
                                onCheckedChange={(val) => {
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: { ...prev[p.id]!, included: Boolean(val) }
                                  }));
                                }}
                              />
                              <span className="truncate">{p.title || "未命名项目"}</span>
                            </label>

                            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                              <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
                                {stats.sections} 组 {stats.includedPages} 页
                              </span>
                              <Tooltip>
                                <TooltipTrigger render={
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={`编辑项目 ${p.title || "未命名项目"}`}
                                    onClick={() => onOpenProject(p.id)}
                                  />
                                }>
                                  <FileEdit aria-hidden="true" />
                                </TooltipTrigger>
                                <TooltipContent side="bottom">编辑项目</TooltipContent>
                              </Tooltip>
                            </div>
                          </div>

                          {checked && draft && (
                            <div className="mt-3 grid grid-cols-1 gap-3 pl-6 min-[480px]:grid-cols-2">
                              <div className="flex flex-col gap-1.5">
                                <label htmlFor={`site-slug-${p.id}`} className="text-xs font-medium text-muted-foreground">
                                  URL 路径 Slug
                                </label>
                                <Input
                                  id={`site-slug-${p.id}`}
                                  value={draft.slug}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...prev[p.id]!, slug: val }
                                    }));
                                  }}
                                  placeholder="my-tutorial"
                                  spellCheck={false}
                                  autoCapitalize="none"
                                  className="font-mono"
                                />
                              </div>
                              <div className="flex flex-col gap-1.5">
                                <label htmlFor={`site-tags-${p.id}`} className="text-xs font-medium text-muted-foreground">
                                  分类标签（逗号分隔）
                                </label>
                                <Input
                                  id={`site-tags-${p.id}`}
                                  value={draft.tagsText}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...prev[p.id]!, tagsText: val }
                                    }));
                                  }}
                                  placeholder="物理, 互动课程"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section aria-labelledby="site-theme-heading" className="flex flex-col gap-4">
                <h2 id="site-theme-heading" className="text-base font-semibold tracking-tight">
                  站点信息与外观
                </h2>

                <div className="flex flex-col gap-5 border-t border-(--studio-chrome-border) pt-4 text-sm">
                  <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="site-title-input" className="text-xs font-medium text-muted-foreground">
                        站点标题
                      </label>
                      <Input
                        id="site-title-input"
                        value={config.title}
                        onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                        placeholder="我的 AI 互动教程库"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="site-basepath-input" className="text-xs font-medium text-muted-foreground">
                        部署路径前缀（basePath）
                      </label>
                      <Input
                        id="site-basepath-input"
                        value={config.basePath}
                        onChange={(e) => setConfig((prev) => ({ ...prev, basePath: e.target.value }))}
                        placeholder="/"
                        spellCheck={false}
                        autoCapitalize="none"
                        className="font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="site-desc-input" className="text-xs font-medium text-muted-foreground">
                      站点简介
                    </label>
                    <Textarea
                      id="site-desc-input"
                      rows={2}
                      value={config.description}
                      onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
                      placeholder="一句话介绍你的教程站或数字花园"
                      className="min-h-0 resize-y"
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">排版风格</span>
                    <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2" role="group" aria-label="站点风格预设">
                      {([
                        ["minimal", "现代文档", "纯白背景，无衬线标题"],
                        ["editorial", "书册专栏", "暖色纸面，衬线标题"]
                      ] as Array<[SiteThemePreset, string, string]>).map(([preset, label, desc]) => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={config.theme === preset}
                          onClick={() => setConfig((prev) => ({ ...prev, theme: preset }))}
                          className={`cursor-pointer rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                            config.theme === preset
                              ? "border-primary bg-accent/60"
                              : "border-border bg-background hover:bg-muted/60"
                          }`}
                        >
                          <div className="font-semibold text-foreground">{label}</div>
                          <div className="mt-1 text-xs leading-5 text-muted-foreground">{desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">主题强调色</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ACCENT_PRESETS.map((item) => {
                        const active = (config.accentColor || "") === item.value;
                        return (
                          <button
                            key={item.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setConfig((prev) => ({ ...prev, accentColor: item.value || undefined }))}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                              active
                                ? "border-primary bg-accent text-accent-foreground"
                                : "border-border bg-background text-foreground hover:bg-muted"
                            }`}
                          >
                            <span
                              className="size-2.5 rounded-full ring-1 ring-black/10"
                              style={{ backgroundColor: item.previewColor }}
                              aria-hidden="true"
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label
                    htmlFor="site-show-attribution"
                    className="flex cursor-pointer items-center justify-between gap-2 border-t border-(--studio-chrome-border) py-3"
                  >
                    <span className="text-foreground">页底展示原始对话来源溯源</span>
                    <Checkbox
                      id="site-show-attribution"
                      checked={Boolean(config.showSourceAttribution)}
                      onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, showSourceAttribution: Boolean(checked) }))}
                    />
                  </label>
                </div>
              </section>
            </div>

            <aside aria-label="站点实时预览" className="studio-site-preview flex min-w-0 flex-col gap-3">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight">实时预览</h2>
                {publishStatus?.published ? (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline-offset-2 hover:underline"
                  >
                    打开已发布站点
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : (
                  <Badge variant="secondary">未发布</Badge>
                )}
              </header>

              <div className="overflow-hidden rounded-xl border border-(--studio-chrome-border)">
                <div className="flex min-w-0 items-center gap-2 border-b border-(--studio-chrome-border) bg-sidebar px-4 py-2 text-xs text-muted-foreground">
                  <span className="shrink-0">部署路径</span>
                  <code className="truncate">{config.basePath?.trim() || "/"}</code>
                </div>

                {/* Live Rendered Site Surface */}
                <div
                  className="min-h-80 transition-colors"
                  style={{
                    backgroundColor: isEditorial ? "#faf8f4" : "#ffffff",
                    color: isEditorial ? "#1e1b17" : "#16191d"
                  }}
                >
                  {/* Site Mini Header */}
                  <div
                    className="flex items-center justify-between gap-2 border-b px-4 py-2.5"
                    style={{ borderColor: isEditorial ? "rgba(54,46,36,0.10)" : "rgba(22,25,29,0.08)" }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold text-white"
                        style={{ backgroundColor: previewAccent }}
                      >
                        {previewBrandChar}
                      </span>
                      <span
                        className="truncate text-xs font-bold"
                        style={{
                          fontFamily: isEditorial
                            ? '"Songti SC", "Noto Serif SC", Georgia, serif'
                            : "inherit"
                        }}
                      >
                        {previewSiteTitle}
                      </span>
                    </div>
                    <div
                      className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] opacity-65"
                      style={{ borderColor: isEditorial ? "rgba(54,46,36,0.14)" : "rgba(22,25,29,0.12)" }}
                    >
                      <Search className="size-2.5" aria-hidden="true" />
                      <span>搜索</span>
                    </div>
                  </div>

                  {/* Site Mini Body */}
                  <div className="space-y-4 p-4">
                    <div>
                      <div
                        className="flex min-w-0 items-center gap-2 text-base font-bold leading-snug tracking-tight"
                        style={{
                          fontFamily: isEditorial
                            ? '"Songti SC", "Noto Serif SC", Georgia, serif'
                            : "inherit"
                        }}
                      >
                        {singlePreviewProject && <ProjectMark title={singlePreviewProject.title} logo={singlePreviewProject.logo} className="size-7 rounded-md text-xs" />}
                        <span className="min-w-0 break-anywhere">{singlePreviewProject ? (singlePreviewProject.title || "未命名项目") : previewSiteTitle}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4.5 opacity-65">
                        {singlePreviewProject?.description || previewSiteDesc}
                      </p>
                      {singlePreviewProject && (
                        <span
                          className="mt-2.5 inline-flex items-center rounded-md px-2.5 py-1 text-[10.5px] font-semibold text-white"
                          style={{ backgroundColor: previewAccent }}
                        >
                          开始阅读
                        </span>
                      )}
                    </div>

                    {/* Preview Directory or Portal Cards */}
                    {selectedCount === 0 ? (
                      <div
                        className="rounded-lg border border-dashed p-4 text-center text-[11px] opacity-60"
                        style={{ borderColor: isEditorial ? "rgba(54,46,36,0.16)" : "rgba(22,25,29,0.14)" }}
                      >
                        勾选要发布的项目后预览目录
                      </div>
                    ) : singlePreviewProject ? (
                      <div className="space-y-2.5">
                        {singlePreviewProject.sections.slice(0, 2).map((sec) => (
                          <div key={sec.id} className="space-y-1">
                            <div className="text-[11px] font-semibold opacity-80">{sec.title}</div>
                            <div
                              className="divide-y overflow-hidden rounded-lg border text-[11px]"
                              style={{
                                borderColor: isEditorial ? "rgba(54,46,36,0.10)" : "rgba(22,25,29,0.08)",
                                backgroundColor: isEditorial ? "#fdfcf9" : "#f9fafb"
                              }}
                            >
                              {sec.pages.filter((pg) => pg.included !== false).slice(0, 3).map((pg) => (
                                <div key={pg.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                                  <span className="truncate">{pg.title || "未命名页面"}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {selectedList.slice(0, 4).map(({ project: proj, stats }) => (
                          <div
                            key={proj.id}
                            className="rounded-lg border p-2.5 text-[11px]"
                            style={{
                              borderColor: isEditorial ? "rgba(54,46,36,0.10)" : "rgba(22,25,29,0.08)",
                              backgroundColor: isEditorial ? "#fdfcf9" : "#f9fafb"
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-1.5 font-semibold">
                              <ProjectMark title={proj.title} logo={proj.logo} className="size-5 rounded-sm text-[10px]" />
                              <span className="truncate">{proj.title || "未命名项目"}</span>
                            </div>
                            <div className="mt-1 text-[10px] opacity-60 tabular-nums">
                              {stats.sections} 章 {stats.includedPages} 篇
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {publishStatus?.published && (
                <div className="flex items-start gap-2.5 border-t border-(--studio-chrome-border) pt-3 text-xs">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="font-medium break-anywhere">
                      已发布《{publishStatus.title || config.title}》
                    </div>
                    <div className="text-muted-foreground tabular-nums">
                      {publishStatus.projectCount} 个项目 · {publishStatus.pageCount} 页 · {publishStatus.fileCount} 个文件
                    </div>
                    {publishStatus.publishedAt && (
                      <div className="text-muted-foreground tabular-nums">
                        更新于 {new Date(publishStatus.publishedAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
