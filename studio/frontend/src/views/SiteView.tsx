import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileEdit,
  Globe,
  Loader2,
  Save,
  Search
} from "lucide-react";
import type { SiteConfig, SiteThemePreset, StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { slugify } from "@site/slug";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import { Checkbox } from "@refolio/ui/components/checkbox";
import { Input } from "@refolio/ui/components/input";
import { Textarea } from "@refolio/ui/components/textarea";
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Top Header (unified h-10) */}
      <header className={`wails-drag-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar pr-4 ${macDesktop ? "pl-9" : "pl-4"}`}>
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-xs font-semibold text-foreground">站点与发布</h1>
          <span className="hidden rounded bg-background/80 px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground tabular-nums ring-1 ring-border sm:inline-flex">
            已选 {selectedCount} 项目 {totalSelectedPages} 页
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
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
            className="h-7 gap-1.5 px-2.5 text-xs"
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
              className="h-7 gap-1.5 px-3 text-xs"
              disabled={Boolean(busyAction) || selectedCount === 0}
              onClick={() => { void handleRun("publish"); }}
            >
              {busyAction === "publish" ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Globe className="size-3.5" aria-hidden="true" />}
              <span>{backendMode === "remote" ? "发布公开站点" : "发布站点"}</span>
            </Button>
          )}
        </div>
      </header>

      {/* Main Content: Left Config + Right Live Mini-Preview */}
      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-7">
        <div className="mx-auto max-w-6xl space-y-5">
          {localError && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {localError}
            </div>
          )}

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left 7 cols: Publishable Catalog + Site Config */}
            <div className="space-y-6 lg:col-span-7">
              {/* 1. Publishable Projects */}
              <section aria-labelledby="site-projects-heading" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="site-projects-heading" className="text-xs font-semibold text-foreground">
                    公开目录与项目编排
                  </h2>
                  <span className="text-[11px] text-muted-foreground">
                    {selectedCount <= 1 ? "单项目模式：首页直接呈现书目目录" : "多项目模式：首页生成门户卡片与标签筛选"}
                  </span>
                </div>

                {publishableProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-sidebar/50 px-6 py-10 text-center text-xs text-muted-foreground">
                    暂无可发布的项目，请先在项目库创建并添加页面内容。
                  </div>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border bg-card">
                    {publishableProjects.map(({ project: p, stats }) => {
                      const draft = drafts[p.id];
                      const disabled = stats.includedPages === 0;
                      const checked = Boolean(draft?.included) && !disabled;

                      return (
                        <div
                          key={p.id}
                          className={`p-3.5 text-xs transition-colors ${checked ? "bg-background" : "bg-sidebar/30"}`}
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

                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {stats.sections} 组 {stats.includedPages} 页
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                className="gap-1 text-muted-foreground hover:text-foreground"
                                onClick={() => onOpenProject(p.id)}
                              >
                                <FileEdit className="size-3" aria-hidden="true" />
                                <span>编辑</span>
                              </Button>
                            </div>
                          </div>

                          {checked && draft && (
                            <div className="mt-3 grid grid-cols-1 gap-3 pl-6 sm:grid-cols-2">
                              <div className="flex flex-col gap-1.5">
                                <label htmlFor={`site-slug-${p.id}`} className="text-[11.5px] font-medium text-foreground/75">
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
                              <div className="flex flex-col gap-1.5">
                                <label htmlFor={`site-tags-${p.id}`} className="text-[11.5px] font-medium text-foreground/75">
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

              {/* 2. Site Identity & Visual Theme */}
              <section aria-labelledby="site-theme-heading" className="space-y-3">
                <h2 id="site-theme-heading" className="text-xs font-semibold text-foreground">
                  站点信息与外观风格
                </h2>

                <div className="space-y-4 rounded-xl border border-border bg-card p-4 text-xs">
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="site-title-input" className="text-xs font-medium text-foreground/80">
                        站点标题
                      </label>
                      <Input
                        id="site-title-input"
                        value={config.title}
                        onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                        placeholder="我的 AI 互动教程库"
                        className="h-8 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="site-basepath-input" className="text-xs font-medium text-foreground/80">
                        部署路径前缀（basePath）
                      </label>
                      <Input
                        id="site-basepath-input"
                        value={config.basePath}
                        onChange={(e) => setConfig((prev) => ({ ...prev, basePath: e.target.value }))}
                        placeholder="/"
                        spellCheck={false}
                        autoCapitalize="none"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="site-desc-input" className="text-xs font-medium text-foreground/80">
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

                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-foreground/80">排版风格</span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="站点风格预设">
                      {([
                        ["minimal", "Minimal 现代文档", "清脆纸白与无衬线排版，适合技术教程与理科手册"],
                        ["editorial", "Editorial 书册专栏", "微暖纸感与衬线标题，适合深度专栏与数字花园"]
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
                          <div className="mt-1 text-[11px] leading-4 text-muted-foreground">{desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-foreground/80">主题强调色</span>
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
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-sidebar/50 px-3 py-2.5"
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

            {/* Right 5 cols: Sticky Live Mini-Preview & Publish Status */}
            <aside aria-label="站点实时预览" className="space-y-3 lg:sticky lg:top-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-foreground">实时外观预览</h2>
                {publishStatus?.published ? (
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary underline-offset-2 hover:underline"
                  >
                    <span>打开已发布站点</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : (
                  <Badge variant="secondary" className="text-[10px]">未发布</Badge>
                )}
              </div>

              {/* Mini Browser Window */}
              <div className="overflow-hidden rounded-xl border border-border shadow-sm">
                {/* Browser Chrome */}
                <div className="flex items-center justify-between gap-2 border-b border-border bg-sidebar px-3 py-2 text-[10.5px] text-muted-foreground">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="size-2 rounded-full bg-border" />
                    <span className="size-2 rounded-full bg-border" />
                    <span className="size-2 rounded-full bg-border" />
                  </div>
                  <div className="truncate rounded bg-background px-2.5 py-0.5 font-mono text-[10px] ring-1 ring-border">
                    {config.basePath?.trim() || "/"}
                  </div>
                  <span className="text-[10px]">{isEditorial ? "Editorial" : "Minimal"}</span>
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
                        className="text-base font-bold leading-snug tracking-tight"
                        style={{
                          fontFamily: isEditorial
                            ? '"Songti SC", "Noto Serif SC", Georgia, serif'
                            : "inherit"
                        }}
                      >
                        {singlePreviewProject ? (singlePreviewProject.title || "未命名项目") : previewSiteTitle}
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
                        勾选左侧项目后在此预览目录结构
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
                                  <span className="shrink-0 text-[10px] opacity-50">2 分钟</span>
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
                            <div className="line-clamp-1 font-semibold">{proj.title || "未命名项目"}</div>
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

              {/* Publish Status Card */}
              <div className="rounded-xl border border-border bg-sidebar/60 px-3.5 py-3 text-xs">
                {publishStatus?.published ? (
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-medium text-foreground">
                        已发布《{publishStatus.title || config.title}》
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        {publishStatus.projectCount} 项目 {publishStatus.pageCount} 页，输出 {publishStatus.fileCount} 个静态文件
                      </div>
                      {publishStatus.publishedAt && (
                        <div className="mt-0.5 text-[10.5px] text-muted-foreground tabular-nums">
                          更新于 {new Date(publishStatus.publishedAt).toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] leading-5 text-muted-foreground">
                    编译后将生成零后端依赖的静态 HTML 站点，内置三栏导航、离线全文搜索、亮暗主题和 DIL 互动组件。
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
