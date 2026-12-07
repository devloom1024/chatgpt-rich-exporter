import { useMemo, useState } from "react";
import { CheckCircle2, Download, ExternalLink, Globe, Loader2 } from "lucide-react";
import type { SiteConfig, SiteThemePreset, StudioProject } from "@core/contracts";
import { countProjectStats } from "@core/project";
import { slugify } from "@site/slug";
import { Button } from "@ui/button";
import { Checkbox } from "@ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@ui/dialog";
import { Input } from "@ui/input";
import { Textarea } from "@ui/textarea";
import { isDesktopRuntime, openExternalUrl, type SitePublishStatus } from "../storage/studio-db";
import { resolveSitePreviewUrl } from "../loaders/site-publisher";

type ProjectPublishDraft = {
  id: string;
  included: boolean;
  slug: string;
  tagsText: string;
};

type PublishSiteModalProps = {
  projects: StudioProject[];
  currentProjectId: string;
  initialConfig: SiteConfig;
  publishStatus: SitePublishStatus | null;
  backendMode: string;
  onPublish: (config: SiteConfig, updatedProjects: StudioProject[], selectedProjects: StudioProject[]) => Promise<void>;
  onDownloadZip: (config: SiteConfig, updatedProjects: StudioProject[], selectedProjects: StudioProject[]) => Promise<void>;
  onClose: () => void;
};

const ACCENT_PRESETS = [
  { label: "默认极简", value: "" },
  { label: "科技蓝", value: "#2563eb" },
  { label: "翡翠绿", value: "#059669" },
  { label: "靛紫", value: "#7c3aed" },
  { label: "暖琥珀", value: "#d97706" }
];

export function PublishSiteModal({
  projects,
  currentProjectId,
  initialConfig,
  publishStatus,
  backendMode,
  onPublish,
  onDownloadZip,
  onClose
}: PublishSiteModalProps) {
  const [config, setConfig] = useState<SiteConfig>({ ...initialConfig });
  const [busyAction, setBusyAction] = useState<"publish" | "zip" | null>(null);
  const [localError, setLocalError] = useState("");

  const publishableProjects = useMemo(
    () => projects.map((p) => ({ project: p, stats: countProjectStats(p) })),
    [projects]
  );

  const [drafts, setDrafts] = useState<Record<string, ProjectPublishDraft>>(() => {
    const anyMarked = projects.some((p) => p.publishStatus === "published");
    const map: Record<string, ProjectPublishDraft> = {};
    for (const p of projects) {
      const hasPages = countProjectStats(p).includedPages > 0;
      const included = anyMarked
        ? p.publishStatus === "published"
        : p.id === currentProjectId && hasPages;
      map[p.id] = {
        id: p.id,
        included,
        slug: p.slug || slugify(p.title, "tutorial"),
        tagsText: (p.tags || []).join(", ")
      };
    }
    return map;
  });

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
      const nextStatus = d?.included ? "published" as const : "draft" as const;

      const changed = (
        p.publishStatus !== nextStatus
        || p.slug !== nextSlug
        || JSON.stringify(p.tags || []) !== JSON.stringify(nextTags)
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

  const selectedCount = useMemo(
    () => projects.filter((p) => drafts[p.id]?.included && countProjectStats(p).includedPages > 0).length,
    [projects, drafts]
  );

  const handleRun = async (action: "publish" | "zip") => {
    setLocalError("");
    const { updatedProjects, selectedProjects } = buildMergedProjects();
    if (selectedProjects.length === 0) {
      setLocalError("请至少勾选 1 个包含页面的教程项目");
      return;
    }
    setBusyAction(action);
    try {
      if (action === "publish") {
        await onPublish(config, updatedProjects, selectedProjects);
      } else {
        await onDownloadZip(config, updatedProjects, selectedProjects);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "静态站点编译失败");
    } finally {
      setBusyAction(null);
    }
  };

  const previewUrl = resolveSitePreviewUrl(publishStatus);
  const canHostPublish = backendMode !== "memory";

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busyAction) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe className="size-4 text-primary" aria-hidden="true" />
            <span>编译与发布静态教程站（Reader Site）</span>
          </DialogTitle>
          <DialogDescription className="text-[11px]">
            将已编排教程编译为 SEO 友好、零后端依赖的静态网站（含三栏导航、全站搜索、亮暗主题与 DIL 互动组件）
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {/* Published status bar */}
          {publishStatus?.published && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-foreground">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <div className="font-medium">
                    已发布《{publishStatus.title || config.title}》 · {publishStatus.projectCount} 个项目 / {publishStatus.pageCount} 页
                  </div>
                  {publishStatus.publishedAt && (
                    <div className="text-[11px] text-muted-foreground">
                      最近发布：{new Date(publishStatus.publishedAt).toLocaleString()}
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
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-secondary"
              >
                <span>打开读者端站点</span>
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
          )}

          {localError && (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive">
              {localError}
            </div>
          )}

          {/* 1. Site info & visual theme */}
          <section className="space-y-3">
            <div className="font-semibold text-foreground">1. 站点信息与外观风格</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="site-title-input" className="text-[11px] font-medium text-muted-foreground">站点标题</label>
                <Input
                  id="site-title-input"
                  value={config.title}
                  onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="例如：我的 AI 互动教程库"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="site-basepath-input" className="text-[11px] font-medium text-muted-foreground">
                  部署路径前缀（basePath，默认 /）
                </label>
                <Input
                  id="site-basepath-input"
                  value={config.basePath}
                  onChange={(e) => setConfig((prev) => ({ ...prev, basePath: e.target.value }))}
                  placeholder="/ 或 /docs/"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="site-desc-input" className="text-[11px] font-medium text-muted-foreground">站点简介</label>
              <Textarea
                id="site-desc-input"
                rows={2}
                value={config.description}
                onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="一句话介绍你的教程站或数字花园"
                className="min-h-0 resize-none text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="站点风格预设">
              {([
                ["minimal", "Minimal · 现代文档风", "极简高对比排版，类 VitePress / Fumadocs，适合技术与理科教程"],
                ["editorial", "Editorial · 数字花园风", "柔和纸感色调与衬线标题，适合专栏与深度阅读博客"]
              ] as Array<[SiteThemePreset, string, string]>).map(([preset, label, desc]) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={config.theme === preset}
                  onClick={() => setConfig((prev) => ({ ...prev, theme: preset }))}
                  className={`cursor-pointer rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                    config.theme === preset
                      ? "border-primary bg-secondary/70 ring-1 ring-primary/20"
                      : "border-border bg-background/60 hover:bg-secondary/40"
                  }`}
                >
                  <div className="font-semibold text-foreground">{label}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{desc}</div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/60 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">主题强调色：</span>
                {ACCENT_PRESETS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    aria-pressed={(config.accentColor || "") === item.value}
                    onClick={() => setConfig((prev) => ({ ...prev, accentColor: item.value || undefined }))}
                    className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                      (config.accentColor || "") === item.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-secondary"
                    }`}
                  >
                    {item.value && (
                      <span
                        className="mr-1 inline-block size-2 rounded-full align-middle"
                        style={{ backgroundColor: item.value }}
                        aria-hidden="true"
                      />
                    )}
                    {item.label}
                  </button>
                ))}
              </div>
              <label htmlFor="site-show-attribution" className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground">
                <Checkbox
                  id="site-show-attribution"
                  checked={Boolean(config.showSourceAttribution)}
                  onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, showSourceAttribution: Boolean(checked) }))}
                />
                <span>页底展示素材来源</span>
              </label>
            </div>
          </section>

          {/* 2. Projects included in the static site */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">2. 选择要发布的教程项目（已选 {selectedCount} 个）</span>
              <span className="text-[11px] text-muted-foreground">
                {selectedCount <= 1 ? "单项目模式：首页直接呈现教程目录" : "多项目模式：首页自动生成博客卡片与标签筛选"}
              </span>
            </div>

            <div className="space-y-2">
              {publishableProjects.map(({ project: p, stats }) => {
                const draft = drafts[p.id];
                const disabled = stats.includedPages === 0;
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      draft?.included && !disabled
                        ? "border-primary/50 bg-secondary/40"
                        : "border-border bg-background/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`pub-proj-${p.id}`} className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                        <Checkbox
                          id={`pub-proj-${p.id}`}
                          disabled={disabled}
                          checked={Boolean(draft?.included) && !disabled}
                          onCheckedChange={(checked) => {
                            setDrafts((prev) => ({
                              ...prev,
                              [p.id]: { ...prev[p.id]!, included: Boolean(checked) }
                            }));
                          }}
                        />
                        <span>{p.title || "未命名项目"}</span>
                        {p.id === currentProjectId && (
                          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">当前</span>
                        )}
                      </label>
                      <span className="text-[11px] text-muted-foreground">
                        {stats.sections} 章节 · {stats.includedPages} 页
                      </span>
                    </div>

                    {draft?.included && !disabled && (
                      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-[11px] text-muted-foreground">路径 Slug</span>
                          <Input
                            value={draft.slug}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...prev[p.id]!, slug: val }
                              }));
                            }}
                            placeholder="my-tutorial"
                            className="h-7 font-mono text-[11px]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-[11px] text-muted-foreground">标签</span>
                          <Input
                            value={draft.tagsText}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...prev[p.id]!, tagsText: val }
                              }));
                            }}
                            placeholder="物理, 互动课程（逗号分隔）"
                            className="h-7 text-[11px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <DialogFooter className="mx-0 mb-0 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-border bg-muted/40 px-5 py-3">
          <Button type="button" variant="ghost" disabled={Boolean(busyAction)} onClick={onClose}>
            取消
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              disabled={Boolean(busyAction) || selectedCount === 0}
              onClick={() => { void handleRun("zip"); }}
            >
              {busyAction === "zip" ? <Loader2 className="size-3.5 motion-safe:animate-spin" /> : <Download className="size-3.5" />}
              <span>导出静态站 ZIP</span>
            </Button>
            {canHostPublish && (
              <Button
                type="button"
                autoFocus
                className="gap-1.5"
                disabled={Boolean(busyAction) || selectedCount === 0}
                onClick={() => { void handleRun("publish"); }}
              >
                {busyAction === "publish" ? <Loader2 className="size-3.5 motion-safe:animate-spin" /> : <Globe className="size-3.5" />}
                <span>{backendMode === "remote" ? "发布到公开读者端" : "编译并发布本地预览"}</span>
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
