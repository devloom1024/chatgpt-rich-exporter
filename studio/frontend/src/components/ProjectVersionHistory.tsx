import { useEffect, useMemo, useState } from "react";
import type { StudioProject } from "@core/contracts";
import { collectAssetsForProject, pageBlockToContentBlocks } from "@core/project";
import { ContentDocumentView } from "@refolio/core/content";
import { Button } from "@refolio/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@refolio/ui/components/dialog";
import { Input } from "@refolio/ui/components/input";
import { buildAssetUrlMap, hydrateContentBlocksWithAssets } from "../loaders/importer";
import { getProjectVersion, listProjectVersions, type ProjectVersion, type ProjectVersionSummary } from "../storage/studio-db";
import { ConfirmDialog } from "./ConfirmDialog";

type ProjectVersionHistoryProps = {
  projectId: string;
  onClose: () => void;
  onSave: (label: string) => Promise<ProjectVersion>;
  onRestore: (number: number) => Promise<ProjectVersion>;
  onExport: (project: StudioProject, versionNo: number) => Promise<void>;
};

export function ProjectVersionHistory({ projectId, onClose, onSave, onRestore, onExport }: ProjectVersionHistoryProps) {
  const [versions, setVersions] = useState<ProjectVersionSummary[] | null>(null);
  const [selected, setSelected] = useState<ProjectVersion | null>(null);
  const [selectedPage, setSelectedPage] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    let active = true;
    listProjectVersions(projectId).then(async (list) => {
      if (!active) return;
      const entry = list[0] ? await getProjectVersion(projectId, list[0].versionNo) : null;
      if (!active) return;
      setVersions(list);
      setSelected(entry);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "无法读取版本历史");
    });
    return () => { active = false; };
  }, [projectId]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "版本操作失败");
    } finally {
      setBusy(false);
    }
  };

  const pages = useMemo(() => selected?.project.sections.flatMap((section) => section.pages) ?? [], [selected]);
  const page = pages.find((item) => item.id === selectedPage) ?? pages[0];
  const assets = useMemo(() => selected ? buildAssetUrlMap(collectAssetsForProject(selected.project, {})) : {}, [selected]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>版本历史</DialogTitle>
          <DialogDescription>预览已保存的项目。恢复旧版会生成一个新版本。</DialogDescription>
        </DialogHeader>

        <form className="flex items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          void run(async () => {
            const version = await onSave(label.trim());
            setSelected(version);
            setLabel("");
            setVersions(await listProjectVersions(projectId));
          });
        }}>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground">
            版本说明（选填）
            <Input value={label} maxLength={120} onChange={(event) => setLabel(event.target.value)} />
          </label>
          <Button disabled={busy || !versions} type="submit">保存当前版本</Button>
        </form>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {versions === null && !error && <p role="status" className="text-sm text-muted-foreground">正在读取版本…</p>}

        {versions && (
          <div className="grid min-h-0 grid-cols-1 gap-3 md:grid-cols-[12rem_minmax(0,1fr)]">
            <nav aria-label="项目版本" className="flex max-h-56 flex-col gap-1 overflow-y-auto md:max-h-[55vh]">
              {versions.map((version) => (
                <Button
                  key={version.versionNo}
                  type="button"
                  variant={selected?.versionNo === version.versionNo ? "secondary" : "ghost"}
                  aria-pressed={selected?.versionNo === version.versionNo}
                  disabled={busy}
                  className="h-auto min-w-0 flex-col items-start gap-0.5 px-2.5 py-2 text-left"
                  onClick={() => void run(async () => {
                    setSelected(await getProjectVersion(projectId, version.versionNo));
                    setSelectedPage("");
                  })}
                >
                  <span className="max-w-full truncate">v{version.versionNo}{version.label ? ` · ${version.label}` : ""}</span>
                  <span className="text-xs font-normal text-muted-foreground">{new Date(version.createdAt).toLocaleString()}</span>
                </Button>
              ))}
            </nav>
            {selected && (
              <section className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3" aria-label="版本预览">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words text-sm font-semibold">v{selected.versionNo} · {selected.project.title}</h3>
                  <div className="flex flex-wrap gap-1">
                    <Button type="button" size="sm" variant="outline" disabled={busy}
                      onClick={() => void run(() => onExport(selected.project, selected.versionNo))}>导出项目包</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy}
                      onClick={() => setConfirm(true)}>恢复此版本</Button>
                  </div>
                </div>
                {page ? (
                  <>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      预览页面
                      <select className="min-w-0 rounded-md border border-input bg-background px-2 py-1 text-foreground"
                        value={page.id} onChange={(event) => setSelectedPage(event.target.value)}>
                        {selected.project.sections.map((section) => (
                          <optgroup key={section.id} label={section.title}>
                            {section.pages.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <div className="studio-block-preview max-h-[42vh] overflow-y-auto rounded-md bg-background px-3 py-2">
                      <ContentDocumentView blocks={hydrateContentBlocksWithAssets(page.blocks.flatMap(pageBlockToContentBlocks), assets)} />
                    </div>
                  </>
                ) : <p className="py-4 text-sm text-muted-foreground">这个版本还没有页面。</p>}
              </section>
            )}
          </div>
        )}
      </DialogContent>
      {selected && <ConfirmDialog open={confirm} title={`恢复到 v${selected.versionNo}？`}
        message="恢复前的修改会存入版本历史，恢复结果会保存为新版本。"
        confirmLabel="恢复" onCancel={() => setConfirm(false)} onConfirm={() => {
          setConfirm(false);
          void run(async () => {
            const restored = await onRestore(selected.versionNo);
            setSelected(restored);
            setSelectedPage("");
            setVersions(await listProjectVersions(projectId));
          });
        }} />}
    </Dialog>
  );
}
