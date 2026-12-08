import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileEdit,
  Globe,
  Loader2,
  Save
} from "lucide-react";
import type { SiteConfig, SiteThemePreset, StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { slugify } from "@site/slug";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Checkbox } from "@ui/checkbox";
import { Input } from "@ui/input";
import { Textarea } from "@ui/textarea";
import { isDesktopRuntime, openExternalUrl, type SitePublishStatus, type StudioBackendMode } from "../storage/studio-db";
import { resolveSitePreviewUrl } from "../loaders/site-publisher";

type ProjectPublishDraft = {
  id: string;
  included: boolean;
  slug: string;
  tagsText: string;
};

type SiteViewProps = {
  macDesktop: boolean;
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
  { label: "默认极简", value: "" },
  { label: "科技蓝", value: "#2563eb" },
  { label: "翡翠绿", value: "#059669" },
  { label: "靛紫", value: "#7c3aed" },
  { label: "暖琥珀", value: "#d97706" }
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

export function SiteView({
  macDesktop,
  projects,
  initialConfig,
  publishStatus,
  backendMode,
  onSaveConfig,
  onPublish,
  onDownloadZip,
  onOpenProject
}: SiteViewProps) {
  const [config, setConfig] = useState<SiteConfig>({ ...initialConfig });
  const [drafts, setDrafts] = useState<Record<string, ProjectPublishDraft>>(() => buildInitialDrafts(projects));
  const [busyAction, setBusyAction] = useState<"save" | "publish" | "zip" | null>(null);
  const [localError, setLocalError] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  // Sync incoming initialConfig when loaded asynchronously
  useEffect(() => {
    setConfig({ ...initialConfig });
  }, [initialConfig]);

  // Keep drafts synced when projects are added/removed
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

  const selectedCount = useMemo(
    () => projects.filter((p) => drafts[p.id]?.included && countProjectStats(p).includedPages > 0).length,
    [projects, drafts]
  );

  const totalSelectedPages = useMemo(
    () =>
      projects.reduce((sum, p) => {
        if (!drafts[p.id]?.included) return sum;
        return sum + countProjectStats(p).includedPages;
      }, 0),
    [projects, drafts]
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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Header (unified h-10 matching Left Rail & ProjectsTabBar) */}
      <header className={`wails-drag-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar pr-4 ${macDesktop ? "pl-9" : "pl-5"}`}>
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-sm font-semibold text-foreground">站点与发布</h1>
          <span className="hidden rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
            已选 {selectedCount} 个项目 · {totalSelectedPages} 页
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
            disabled={Boolean(busyAction)}
            onClick={() => { void handleRun("save"); }}
          >
            {busyAction === "save" ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Save className="size-3.5" aria-hidden="true" />}
            <span>{savedNotice ? "已保存" : "保存配置"}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
            disabled={Boolean(busyAction) || selectedCount === 0}
            onClick={() => { void handleRun("zip"); }}
          >
            {busyAction === "zip" ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
            <span>导出静态站 ZIP</span>
          </Button>
          {canHostPublish && (
            <Button
              type="button"
              size="sm"
              className="h-7 gap-1.5 rounded-full px-3 text-xs"
              disabled={Boolean(busyAction) || selectedCount === 0}
              onClick={() => { void handleRun("publish"); }}
            >
              {busyAction === "publish" ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Globe className="size-3.5" aria-hidden="true" />}
              <span>{backendMode === "remote" ? "发布到公开读者端" : "编译并发布预览"}</span>
            </Button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl space-y-6">
          {/* Published Status Hero Banner */}
          {publishStatus?.published ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-4 text-xs text-foreground">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <div className="text-sm font-semibold">
                    已发布《{publishStatus.title || config.title}》 · {publishStatus.projectCount} 个项目 / {publishStatus.pageCount} 页
                  </div>
                  {publishStatus.publishedAt && (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      最近编译发布于 {new Date(publishStatus.publishedAt).toLocaleString()} · 共输出 {publishStatus.fileCount} 个静态文件
                    </div>
                  )}
                </div>
              </div>
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (isDesktopRuntime()) {
                    e.preventDefault();
                    void openExternalUrl(previewUrl);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span>打开读者端站点</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 text-xs">
              <div>
                <div className="text-sm font-semibold text-foreground">静态教程站尚未发布</div>
                <p className="mt-0.5 text-muted-foreground">
                  勾选下方要公开的教程项目并设置主题，即可一键编译为零后端依赖的静态博客/文档站（含三栏导航、全站搜索、亮暗主题与 DIL 互动组件）。
                </p>
              </div>
              <Badge className="border-border bg-muted text-muted-foreground">未发布</Badge>
            </div>
          )}

          {localError && (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
              {localError}
            </div>
          )}

          {/* Two-Column Console Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left 7 cols: Publishable Projects Catalog */}
            <section aria-labelledby="site-projects-heading" className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="site-projects-heading" className="text-sm font-semibold text-foreground">
                  公开目录与项目编排
                </h2>
                <span className="text-[11px] text-muted-foreground">
                  {selectedCount <= 1 ? "单项目模式：首页直接呈现教程目录" : "多项目模式：首页自动生成博客卡片与标签筛选"}
                </span>
              </div>

              {publishableProjects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center text-xs text-muted-foreground">
                  暂无可发布的项目，请先在项目库中创建并添加页面内容。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {publishableProjects.map(({ project: p, stats }) => {
                    const draft = drafts[p.id];
                    const disabled = stats.includedPages === 0;
                    const checked = Boolean(draft?.included) && !disabled;

                    return (
                      <div
                        key={p.id}
                        className={`rounded-2xl border p-4 text-xs transition-colors ${
                          checked
                            ? "border-primary/45 bg-card shadow-2xs"
                            : "border-border bg-card/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <label
                            htmlFor={`site-pub-proj-${p.id}`}
                            className={`flex min-w-0 flex-1 items-center gap-2.5 font-semibold text-foreground ${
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

                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[11px] text-muted-foreground">
                              {stats.sections} 分组 · {stats.includedPages} 页
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 gap-1 rounded-full px-2 text-[11px] text-muted-foreground hover:text-foreground"
                              onClick={() => onOpenProject(p.id)}
                            >
                              <FileEdit className="size-3" aria-hidden="true" />
                              <span>编辑</span>
                            </Button>
                          </div>
                        </div>

                        {checked && draft && (
                          <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-border/70 pt-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <label htmlFor={`site-slug-${p.id}`} className="text-[11px] font-medium text-muted-foreground">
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
                                className="h-7 font-mono text-[11px]"
                              />
                            </div>
                            <div className="space-y-1">
                              <label htmlFor={`site-tags-${p.id}`} className="text-[11px] font-medium text-muted-foreground">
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
                                className="h-7 text-[11px]"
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

            {/* Right 5 cols: Site Info & Visual Theme */}
            <section aria-labelledby="site-theme-heading" className="space-y-3 lg:col-span-5">
              <h2 id="site-theme-heading" className="text-sm font-semibold text-foreground">
                站点信息与外观风格
              </h2>

              <div className="space-y-4 rounded-2xl border border-border bg-card p-5 text-xs shadow-2xs">
                <div className="space-y-1.5">
                  <label htmlFor="site-title-input" className="text-[11px] font-medium text-muted-foreground">
                    站点标题
                  </label>
                  <Input
                    id="site-title-input"
                    value={config.title}
                    onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="例如：我的 AI 互动教程库"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="site-desc-input" className="text-[11px] font-medium text-muted-foreground">
                    站点简介
                  </label>
                  <Textarea
                    id="site-desc-input"
                    rows={2}
                    value={config.description}
                    onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="一句话介绍你的教程站或数字花园"
                    className="min-h-0 resize-y text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="site-basepath-input" className="text-[11px] font-medium text-muted-foreground">
                    部署路径前缀（basePath，默认 /）
                  </label>
                  <Input
                    id="site-basepath-input"
                    value={config.basePath}
                    onChange={(e) => setConfig((prev) => ({ ...prev, basePath: e.target.value }))}
                    placeholder="/ 或 /docs/"
                    spellCheck={false}
                    autoCapitalize="none"
                    className="h-8 font-mono text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-muted-foreground">视觉风格预设</span>
                  <div className="grid grid-cols-1 gap-2" role="group" aria-label="站点风格预设">
                    {([
                      ["minimal", "Minimal · 现代文档风", "极简高对比排版，类 VitePress / Fumadocs，适合技术与理科教程"],
                      ["editorial", "Editorial · 数字花园风", "柔和纸感色调与衬线标题，适合专栏与深度阅读博客"]
                    ] as Array<[SiteThemePreset, string, string]>).map(([preset, label, desc]) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={config.theme === preset}
                        onClick={() => setConfig((prev) => ({ ...prev, theme: preset }))}
                        className={`cursor-pointer rounded-xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          config.theme === preset
                            ? "border-primary bg-secondary/70 ring-1 ring-primary/15"
                            : "border-border bg-background/60 hover:bg-secondary/40"
                        }`}
                      >
                        <div className="font-semibold text-foreground">{label}</div>
                        <div className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-muted-foreground">主题强调色</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ACCENT_PRESETS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        aria-pressed={(config.accentColor || "") === item.value}
                        onClick={() => setConfig((prev) => ({ ...prev, accentColor: item.value || undefined }))}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          (config.accentColor || "") === item.value
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:bg-secondary"
                        }`}
                      >
                        {item.value && (
                          <span
                            className="mr-1.5 inline-block size-2 rounded-full align-middle"
                            style={{ backgroundColor: item.value }}
                            aria-hidden="true"
                          />
                        )}
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label
                  htmlFor="site-show-attribution"
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2.5"
                >
                  <span className="text-foreground">页底展示素材来源溯源</span>
                  <Checkbox
                    id="site-show-attribution"
                    checked={Boolean(config.showSourceAttribution)}
                    onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, showSourceAttribution: Boolean(checked) }))}
                  />
                </label>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
