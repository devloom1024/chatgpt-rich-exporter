import { useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  EyeOff,
  Keyboard,
  Link2,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
  Upload
} from "lucide-react";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import { Input } from "@refolio/ui/components/input";
import { Kbd } from "@refolio/ui/components/kbd";
import {
  applyColorScheme,
  getSystemPrefersDark,
  readStoredColorScheme,
  subscribeColorSchemeStorage,
  type StudioColorScheme
} from "../lib/theme";
import type { PendingPairRequest, StudioBackendMode, StudioHealthInfo } from "../storage/studio-db";

type SettingsViewProps = {
  macDesktop: boolean;
  backendMode: StudioBackendMode;
  studioHealth: StudioHealthInfo | null;
  pendingPairs: PendingPairRequest[];
  needsRemoteToken: boolean;
  savedRemoteToken: string | null;
  projectCount: number;
  sourceCount: number;
  onApprovePair: (id: string) => void;
  onRejectPair: (id: string) => void;
  onUpdateRemoteToken: (token: string | null) => Promise<void>;
  onRefreshSnapshot: () => Promise<void>;
  onTriggerImport: () => void;
  onExportSourcesPack: () => void;
};

type SettingsSection = "appearance" | "runtime" | "pairing" | "data" | "shortcuts";

const MODE_LABELS: Record<StudioBackendMode, { title: string; desc: string }> = {
  desktop: { title: "桌面端模式 (Wails v3)", desc: "数据持久化在本地 SQLite 与内容寻址文件库中，支持 Chrome 扩展本地配对推送。" },
  local: { title: "本地服务模式 (Local HTTP)", desc: "连接本地 Go HTTP 服务，支持与 Chrome 扩展安全配对及实时同步。" },
  remote: { title: "远程服务模式 (Remote Web)", desc: "通过 Bearer Token 连接远程部署的 Refolio Studio 实例。" },
  memory: { title: "演示内存模式 (Memory)", desc: "未检测到本地/远程后端，当前修改仅保存在浏览器内存中，刷新后重置。" }
};

export function SettingsView({
  macDesktop,
  backendMode,
  studioHealth,
  pendingPairs,
  needsRemoteToken,
  savedRemoteToken,
  projectCount,
  sourceCount,
  onApprovePair,
  onRejectPair,
  onUpdateRemoteToken,
  onRefreshSnapshot,
  onTriggerImport,
  onExportSourcesPack
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    pendingPairs.length > 0 || needsRemoteToken ? "pairing" : "appearance"
  );
  const [colorScheme, setColorScheme] = useState<StudioColorScheme>(readStoredColorScheme);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);
  const [tokenDraft, setTokenDraft] = useState(savedRemoteToken || "");
  const [showToken, setShowToken] = useState(false);
  const [savingToken, setSavingToken] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const unsub = subscribeColorSchemeStorage(setColorScheme);
    const mq = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
    const onMqChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq?.addEventListener("change", onMqChange);
    return () => {
      unsub();
      mq?.removeEventListener("change", onMqChange);
    };
  }, []);

  const handleSelectColorScheme = (next: StudioColorScheme) => {
    setColorScheme(next);
    applyColorScheme(next, true);
  };

  const modeInfo = MODE_LABELS[backendMode];

  const handleSubmitToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingToken(true);
    try {
      await onUpdateRemoteToken(tokenDraft.trim() || null);
    } finally {
      setSavingToken(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshSnapshot();
    } finally {
      setRefreshing(false);
    }
  };

  const navItems: Array<{
    id: SettingsSection;
    label: string;
    icon: typeof Palette;
    badge?: number;
  }> = [
    { id: "appearance", label: "外观与主题", icon: Palette },
    { id: "runtime", label: "运行环境", icon: Server },
    {
      id: "pairing",
      label: backendMode === "remote" ? "扩展与认证" : "扩展配对",
      icon: Link2,
      badge: pendingPairs.length + (needsRemoteToken ? 1 : 0)
    },
    { id: "data", label: "数据与备份", icon: Archive },
    { id: "shortcuts", label: "快捷键", icon: Keyboard }
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Top Header (unified h-10) */}
      <header className={`wails-drag-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar pr-4 ${macDesktop ? "pl-9" : "pl-4"}`}>
        <h1 className="truncate text-xs font-semibold text-foreground">连接与设置</h1>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 px-2.5 text-xs"
          disabled={refreshing || backendMode === "memory"}
          onClick={() => { void handleRefresh(); }}
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
          <span>重新同步数据</span>
        </Button>
      </header>

      {/* Desktop Two-Column Preferences Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Preferences Navigation */}
        <aside
          aria-label="设置分类"
          className="hidden w-52 shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-2.5 sm:flex"
        >
          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveSection(item.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                    isActive
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className={`size-3.5 ${isActive ? "text-primary" : ""}`} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="rounded-full bg-proofing px-1.5 py-0 text-[10px] font-semibold text-white tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Preferences Detail */}
        <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
          <div className="mx-auto max-w-2xl space-y-6 text-xs">
            {/* Compact mobile section switcher */}
            <div className="flex flex-wrap gap-1 sm:hidden">
              {navItems.map((item) => (
                <Button
                  key={item.id}
                  size="xs"
                  variant={activeSection === item.id ? "secondary" : "ghost"}
                  onClick={() => setActiveSection(item.id)}
                >
                  {item.label}
                </Button>
              ))}
            </div>

            {/* 1. Appearance & Color Scheme */}
            {activeSection === "appearance" && (
              <section aria-labelledby="settings-appearance-heading" className="space-y-5">
                <div className="border-b border-border pb-3">
                  <h2 id="settings-appearance-heading" className="text-sm font-semibold text-foreground">
                    外观与主题
                  </h2>
                  <p className="mt-1 text-muted-foreground">
                    默认自动跟随操作系统浅色 / 深色偏好，也可以在此手动锁定工作台外观。
                  </p>
                </div>

                <div className="flex flex-col gap-2.5">
                  <span className="text-xs font-medium text-foreground/80">界面色彩模式</span>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="group" aria-label="选择界面色彩模式">
                    {([
                      {
                        value: "system" as const,
                        label: "跟随系统",
                        desc: systemDark ? "当前系统为深色" : "当前系统为浅色",
                        icon: Monitor
                      },
                      {
                        value: "light" as const,
                        label: "浅色纸面",
                        desc: "始终使用浅色模式",
                        icon: Sun
                      },
                      {
                        value: "dark" as const,
                        label: "深石墨色",
                        desc: "始终使用深色模式",
                        icon: Moon
                      }
                    ]).map((opt) => {
                      const Icon = opt.icon;
                      const selected = colorScheme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleSelectColorScheme(opt.value)}
                          className={`flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                            selected
                              ? "border-primary bg-accent/60"
                              : "border-border bg-card hover:bg-muted/60"
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <Icon className={`size-4 ${selected ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />
                            {selected && <span className="size-2 rounded-full bg-primary" aria-hidden="true" />}
                          </div>
                          <div className="font-semibold text-foreground">{opt.label}</div>
                          <div className="text-[11px] text-muted-foreground">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* 2. Runtime & Storage */}
            {activeSection === "runtime" && (
              <section aria-labelledby="settings-runtime-heading" className="space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                  <div>
                    <h2 id="settings-runtime-heading" className="text-sm font-semibold text-foreground">
                      运行环境与存储状态
                    </h2>
                    <p className="mt-1 text-muted-foreground">{modeInfo.desc}</p>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    {modeInfo.title}
                  </Badge>
                </div>

                <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
                  <div className="bg-card p-3.5">
                    <dt className="text-[11px] text-muted-foreground">项目数量</dt>
                    <dd className="mt-1 text-base font-semibold text-foreground tabular-nums">{projectCount}</dd>
                  </div>
                  <div className="bg-card p-3.5">
                    <dt className="text-[11px] text-muted-foreground">素材会话</dt>
                    <dd className="mt-1 text-base font-semibold text-foreground tabular-nums">{sourceCount}</dd>
                  </div>
                  <div className="bg-card p-3.5">
                    <dt className="text-[11px] text-muted-foreground">服务版本</dt>
                    <dd className="mt-1 font-mono text-xs font-medium text-foreground">
                      {studioHealth?.version || "—"}
                    </dd>
                  </div>
                  <div className="bg-card p-3.5">
                    <dt className="text-[11px] text-muted-foreground">监听端口</dt>
                    <dd className="mt-1 font-mono text-xs font-medium text-foreground">
                      {studioHealth?.port ? `:${studioHealth.port}` : "—"}
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {/* 3. Extension Pairing & Remote Token */}
            {activeSection === "pairing" && (
              <div className="space-y-6">
                <section aria-labelledby="settings-pairing-heading" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
                    <div>
                      <h2 id="settings-pairing-heading" className="text-sm font-semibold text-foreground">
                        Chrome 扩展配对连接
                      </h2>
                      <p className="mt-1 text-muted-foreground">
                        在 Refolio Chrome 扩展中发起本地配对后，确认码会实时出现在此处供你审批。
                      </p>
                    </div>
                    {pendingPairs.length > 0 && (
                      <Badge className="border-proofing/25 bg-proofing-soft text-proofing">
                        {pendingPairs.length} 个待审批
                      </Badge>
                    )}
                  </div>

                  {pendingPairs.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-sidebar/50 px-4 py-3 text-muted-foreground">
                      <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>当前没有待审批的扩展配对请求。</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {pendingPairs.map((pair) => (
                        <div
                          key={pair.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-proofing/30 bg-proofing-soft px-4 py-3"
                        >
                          <div>
                            <div className="font-semibold text-foreground">
                              {pair.clientName}
                              <code className="ml-2 rounded bg-background px-1.5 py-0.5 font-mono text-xs ring-1 ring-border">
                                {pair.code}
                              </code>
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                              发起时间：{new Date(pair.createdAt).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button size="sm" className="h-7 px-3 text-xs" onClick={() => onApprovePair(pair.id)}>
                              允许配对
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => onRejectPair(pair.id)}>
                              拒绝
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {backendMode === "remote" && (
                  <section aria-labelledby="settings-remote-heading" className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border pb-3">
                      <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                      <div>
                        <h2 id="settings-remote-heading" className="text-sm font-semibold text-foreground">
                          远程 Studio API Token 认证
                        </h2>
                        <p className="mt-0.5 text-muted-foreground">
                          {needsRemoteToken
                            ? "当前需要有效的 Bearer Token 才能读写远程数据。"
                            : "已通过认证，可在此更新或清除当前浏览器保存的 Token。"}
                        </p>
                      </div>
                    </div>

                    <form onSubmit={(e) => { void handleSubmitToken(e); }} className="flex flex-col gap-1.5">
                      <label htmlFor="settings-remote-token" className="text-xs font-medium text-foreground/80">
                        Bearer Token
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Input
                            id="settings-remote-token"
                            type={showToken ? "text" : "password"}
                            autoComplete="current-password"
                            value={tokenDraft}
                            onChange={(e) => setTokenDraft(e.target.value)}
                            placeholder="rfl_..."
                            className="h-8 pr-9 font-mono text-xs"
                          />
                          <button
                            type="button"
                            aria-pressed={showToken}
                            aria-label={showToken ? "隐藏 Token" : "显示 Token"}
                            onClick={() => setShowToken((v) => !v)}
                            className="absolute right-1.5 top-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {showToken ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                          </button>
                        </div>
                        <Button type="submit" size="sm" disabled={savingToken} className="h-8 px-4 text-xs">
                          {savingToken ? "验证中…" : "保存并连接"}
                        </Button>
                      </div>
                    </form>
                  </section>
                )}
              </div>
            )}

            {/* 4. Data Migration & Global Backup */}
            {activeSection === "data" && (
              <section aria-labelledby="settings-data-heading" className="space-y-4">
                <div className="border-b border-border pb-3">
                  <h2 id="settings-data-heading" className="text-sm font-semibold text-foreground">
                    数据迁移与全局备份
                  </h2>
                  <p className="mt-1 leading-5 text-muted-foreground">
                    支持导入单个或多个会话源包（<code className="rounded bg-muted px-1 font-mono">-source.zip</code> / <code className="rounded bg-muted px-1 font-mono">.json</code>）以及无损项目工程包；也可以将全部素材会话打包备份以便跨设备迁移。
                  </p>
                </div>

                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="font-medium text-foreground">导入会话源包或项目工程</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">支持 .zip 源包 / 导出包 / .json 文件</div>
                    </div>
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={onTriggerImport}>
                      <Upload className="size-3.5" aria-hidden="true" />
                      <span>选择文件</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="font-medium text-foreground">导出全局素材库备份</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        当前共 {sourceCount} 个原始会话
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={sourceCount === 0}
                      onClick={onExportSourcesPack}
                    >
                      <Archive className="size-3.5" aria-hidden="true" />
                      <span>打包备份 (-source.zip)</span>
                    </Button>
                  </div>
                </div>
              </section>
            )}

            {/* 5. Keyboard Shortcuts */}
            {activeSection === "shortcuts" && (
              <section aria-labelledby="settings-shortcuts-heading" className="space-y-4">
                <div className="border-b border-border pb-3">
                  <h2 id="settings-shortcuts-heading" className="text-sm font-semibold text-foreground">
                    常用快捷键
                  </h2>
                  <p className="mt-1 text-muted-foreground">
                    在 macOS 使用 ⌘，Windows / Linux 使用 Ctrl。
                  </p>
                </div>

                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                  {([
                    [["⌘", "1"], "切换到项目工作区"],
                    [["⌘", "2"], "切换到全局素材库"],
                    [["⌘", "3"], "切换到站点与发布"],
                    [["⌘", "4"], "切换到连接与设置"],
                    [["⌘", "\\"], "编辑器中展开 / 收起左侧目录"],
                    [["Esc"], "完成当前 Markdown 块原地编辑"],
                    [["⌘", "Enter"], "保存并退出 Markdown 块编辑"]
                  ] as Array<[string[], string]>).map(([keys, desc]) => (
                    <div key={desc} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <span className="text-foreground/90">{desc}</span>
                      <span className="flex items-center gap-1">
                        {keys.map((k) => (
                          <Kbd key={k} className="border border-border bg-sidebar font-mono text-[11px]">
                            {k}
                          </Kbd>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
