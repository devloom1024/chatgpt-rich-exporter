import { useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  EyeOff,
  Keyboard,
  Link2,
  RefreshCw,
  Server,
  ShieldCheck,
  Upload
} from "lucide-react";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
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

const MODE_LABELS: Record<StudioBackendMode, { title: string; desc: string }> = {
  desktop: { title: "桌面端模式 (Wails v3)", desc: "数据持久化在本地 SQLite 与内容寻址文件库中，支持 Chrome 扩展本地配对推送。" },
  local: { title: "本地服务模式 (Local HTTP)", desc: "连接本地 Go HTTP 服务，支持与 Chrome 扩展安全配对及实时同步。" },
  remote: { title: "远程服务模式 (Remote Web)", desc: "通过 Bearer Token 连接远程部署的 Refolio Studio 实例。" },
  memory: { title: "浏览器内存模式 (Memory)", desc: "未检测到本地/远程后端，当前修改仅保存在浏览器内存中，刷新后重置。" }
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
  const [tokenDraft, setTokenDraft] = useState(savedRemoteToken || "");
  const [showToken, setShowToken] = useState(false);
  const [savingToken, setSavingToken] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Header (unified h-10 matching Left Rail & ProjectsTabBar) */}
      <header className={`wails-drag-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar pr-4 ${macDesktop ? "pl-9" : "pl-5"}`}>
        <h1 className="truncate text-sm font-semibold text-foreground">连接与设置</h1>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 rounded-full px-3 text-xs"
          disabled={refreshing || backendMode === "memory"}
          onClick={() => { void handleRefresh(); }}
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
          <span>重新同步数据</span>
        </Button>
      </header>

      {/* Main Content */}
      <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-5 text-xs">
          {/* 1. Runtime & Backend Instance */}
          <section aria-labelledby="settings-runtime-heading" className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-foreground">
                  <Server className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="settings-runtime-heading" className="text-sm font-semibold text-foreground">
                    运行环境与存储状态
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{modeInfo.desc}</p>
                </div>
              </div>
              <Badge className="shrink-0 border-border bg-secondary text-foreground">
                {modeInfo.title}
              </Badge>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-border/80 bg-background/70 p-3.5 sm:grid-cols-4">
              <div>
                <dt className="text-[10.5px] text-muted-foreground">项目数量</dt>
                <dd className="mt-0.5 text-sm font-semibold text-foreground">{projectCount}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] text-muted-foreground">素材会话</dt>
                <dd className="mt-0.5 text-sm font-semibold text-foreground">{sourceCount}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] text-muted-foreground">服务版本</dt>
                <dd className="mt-0.5 font-mono text-xs font-medium text-foreground">
                  {studioHealth?.version || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] text-muted-foreground">监听端口</dt>
                <dd className="mt-0.5 font-mono text-xs font-medium text-foreground">
                  {studioHealth?.port ? `:${studioHealth.port}` : "—"}
                </dd>
              </div>
            </dl>
          </section>

          {/* 2. Chrome Extension Pairing */}
          <section aria-labelledby="settings-pairing-heading" className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-foreground">
                  <Link2 className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="settings-pairing-heading" className="text-sm font-semibold text-foreground">
                    Chrome 扩展配对连接
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    在 Refolio Chrome 扩展中发起本地配对后，确认码会实时出现在此处供你审批。
                  </p>
                </div>
              </div>
              {pendingPairs.length > 0 && (
                <Badge className="border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  {pendingPairs.length} 个待审批
                </Badge>
              )}
            </div>

            <div className="mt-4">
              {pendingPairs.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-background/50 px-4 py-3 text-muted-foreground">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>当前没有待审批的扩展配对请求。</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {pendingPairs.map((pair) => (
                    <div
                      key={pair.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3"
                    >
                      <div>
                        <div className="font-semibold text-foreground">
                          {pair.clientName}
                          <code className="ml-2 rounded bg-background px-1.5 py-0.5 font-mono text-xs">
                            {pair.code}
                          </code>
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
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
            </div>
          </section>

          {/* 3. Remote Studio API Token */}
          {backendMode === "remote" && (
            <section aria-labelledby="settings-remote-heading" className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-foreground">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="settings-remote-heading" className="text-sm font-semibold text-foreground">
                    远程 Studio API Token 认证
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {needsRemoteToken
                      ? "当前需要有效的 Bearer Token 才能读写远程数据。"
                      : "已通过认证，可在此更新或清除当前浏览器保存的 Token。"}
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => { void handleSubmitToken(e); }} className="mt-4 space-y-3">
                <div className="space-y-1.5">
                  <label htmlFor="settings-remote-token" className="text-[11px] font-medium text-muted-foreground">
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
                </div>
              </form>
            </section>
          )}

          {/* 4. Data Import & Global Backup */}
          <section aria-labelledby="settings-data-heading" className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <h2 id="settings-data-heading" className="text-sm font-semibold text-foreground">
              数据迁移与全局备份
            </h2>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              支持导入单个或多个会话源包（<code className="rounded bg-muted px-1 font-mono">-source.zip</code> / <code className="rounded bg-muted px-1 font-mono">.json</code>）以及无损项目工程包；也可以将全部素材会话打包备份以便跨设备迁移。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" className="gap-1.5" onClick={onTriggerImport}>
                <Upload className="size-3.5" aria-hidden="true" />
                <span>导入文件 (.zip / .json)</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={sourceCount === 0}
                onClick={onExportSourcesPack}
              >
                <Archive className="size-3.5" aria-hidden="true" />
                <span>备份全局素材库 ({sourceCount})</span>
              </Button>
            </div>
          </section>

          {/* 5. Keyboard Shortcuts */}
          <section aria-labelledby="settings-shortcuts-heading" className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
            <div className="flex items-center gap-2">
              <Keyboard className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 id="settings-shortcuts-heading" className="text-sm font-semibold text-foreground">
                常用快捷键
              </h2>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([
                ["⌘ / Ctrl + 1", "切换到项目库"],
                ["⌘ / Ctrl + 2", "切换到全局素材库"],
                ["⌘ / Ctrl + 3", "切换到站点与发布"],
                ["⌘ / Ctrl + 4", "切换到连接与设置"],
                ["⌘ / Ctrl + \\", "编辑器中展开 / 收起左侧大纲"],
                ["Esc / ⌘Enter", "完成当前 Markdown 块原地编辑"]
              ] as const).map(([keys, desc]) => (
                <div
                  key={keys}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 px-3 py-2"
                >
                  <span className="text-muted-foreground">{desc}</span>
                  <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-foreground">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
