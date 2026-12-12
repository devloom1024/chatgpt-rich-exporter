import { useEffect, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import type { SiteConfig, SourceConversation, StudioProject } from "@core/contracts";
import type { SiteBuildResult } from "@site/types";
import { Button } from "@refolio/ui/components/button";
import { Skeleton } from "@refolio/ui/components/skeleton";
import { usePaneContainerWidth } from "../lib/pane-width";
import { compileStaticSite } from "../loaders/site-publisher";
import { makeSitePreviewDocument } from "../loaders/site-preview";

const HOME = "index.html";

export function SiteDraftPreview({ config, projects, sources }: {
  config: SiteConfig;
  projects: StudioProject[];
  sources: Record<string, SourceConversation>;
}) {
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [reading, setReading] = useState(false);
  const [position, setPosition] = useState({ path: HOME, hash: "" });
  const [compiled, setCompiled] = useState<SiteBuildResult | null>(null);
  const [buildError, setBuildError] = useState("");
  const [preview, setPreview] = useState("");
  const [previewError, setPreviewError] = useState("");
  const iframe = useRef<HTMLIFrameElement>(null);
  const { ref, width } = usePaneContainerWidth();

  useEffect(() => {
    if (!projects.length) {
      setCompiled(null);
      setBuildError("");
      return;
    }

    const timer = setTimeout(() => {
      try {
        setCompiled(compileStaticSite(config, projects, sources));
        setBuildError("");
      } catch (error) {
        setCompiled(null);
        setBuildError(error instanceof Error ? error.message : "无法生成站点草稿");
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [config, projects, sources]);

  const firstPage = compiled?.manifest.projects[0]?.firstPagePath;
  const knownPath = compiled?.files.some((file) => file.path === position.path && file.path.endsWith(".html"));
  const path = knownPath ? position.path : reading && firstPage ? firstPage : HOME;
  const hash = knownPath ? position.hash : "";
  const cssWidth = device === "phone" ? 390 : 1240;
  const scale = width ? Math.min(1, width / cssWidth) : 1;

  useEffect(() => {
    if (!compiled) {
      setPreview("");
      return;
    }
    const abort = new AbortController();
    const urls: string[] = [];
    setPreviewError("");
    void makeSitePreviewDocument(compiled, path, hash, abort.signal, (blob) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return url;
    }).then((html) => {
      if (!abort.signal.aborted) setPreview(html);
    }).catch((error: unknown) => {
      if (!abort.signal.aborted) {
        setPreview("");
        setPreviewError(error instanceof Error ? error.message : "无法显示站点草稿");
      }
    });
    return () => {
      abort.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [compiled, path, hash]);

  useEffect(() => {
    const navigate = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== "null"
        || event.data?.type !== "refolio-site-preview") return;
      const { path, hash } = event.data;
      if (typeof path !== "string" || typeof hash !== "string"
        || !compiled?.files.some((file) => file.path === path && file.path.endsWith(".html"))) return;
      setReading(path !== HOME && !path.endsWith("/index.html") && path !== "404.html");
      setPosition({ path, hash });
    };
    window.addEventListener("message", navigate);
    return () => window.removeEventListener("message", navigate);
  }, [compiled]);

  return (
    <aside aria-label="站点草稿预览" className="flex h-full min-h-0 min-w-0 flex-col gap-3 px-3 pb-3 pt-3 sm:px-5 sm:pb-5">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">草稿预览</h2>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="预览页面" className="flex rounded-lg bg-muted/65 p-0.5">
            <Button variant={!reading ? "outline" : "ghost"} size="sm" aria-pressed={!reading}
              onClick={() => { setReading(false); setPosition({ path: HOME, hash: "" }); }}>首页</Button>
            <Button variant={reading ? "outline" : "ghost"} size="sm" aria-pressed={reading} disabled={!projects.length || !firstPage}
              onClick={() => { if (firstPage) { setReading(true); setPosition({ path: firstPage, hash: "" }); } }}>正文</Button>
          </div>
          <div role="group" aria-label="预览设备" className="flex rounded-lg bg-muted/65 p-0.5">
            <Button variant={device === "desktop" ? "outline" : "ghost"} size="sm" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>
              <Monitor data-icon="inline-start" aria-hidden="true" />桌面
            </Button>
            <Button variant={device === "phone" ? "outline" : "ghost"} size="sm" aria-pressed={device === "phone"} onClick={() => setDevice("phone")}>
              <Smartphone data-icon="inline-start" aria-hidden="true" />手机
            </Button>
          </div>
        </div>
      </header>
      <div ref={ref} className="relative flex min-h-40 min-w-0 flex-1 justify-center overflow-hidden rounded-xl border border-(--studio-chrome-border) bg-muted/35">
        {!projects.length ? (
          <p className="m-auto p-4 text-center text-sm text-muted-foreground">从发布目录选择项目，即可预览生成的站点。</p>
        ) : buildError || previewError ? (
          <p className="m-auto p-4 text-center text-sm text-destructive" role="alert">{buildError || previewError}</p>
        ) : preview ? (
          <div className="relative h-full max-w-full overflow-hidden" style={{ width: cssWidth * scale }}>
            <iframe ref={iframe} title="站点草稿" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={preview}
              className="absolute inset-s-0 top-0 border-0 origin-top-left bg-background"
              style={{ width: cssWidth, height: `${100 / scale}%`, transform: `scale(${scale})` }} />
          </div>
        ) : (
          <div className="m-auto flex w-full max-w-sm flex-col gap-4 p-6" role="status">
            <span className="sr-only">正在生成站点草稿</span>
            <Skeleton className="h-7 w-2/3 motion-reduce:animate-none" />
            <Skeleton className="h-16 w-full motion-reduce:animate-none" />
          </div>
        )}
      </div>
    </aside>
  );
}
