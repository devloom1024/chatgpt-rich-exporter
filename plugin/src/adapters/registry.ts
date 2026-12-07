import type { PageResult } from "@core/contracts";
import { chatgptBrowserAdapter } from "./chatgpt";
import type { BrowserCaptureAdapter } from "./types";

export type ResolvedBrowserAdapter = {
  adapter: BrowserCaptureAdapter;
  page: PageResult;
};

export class BrowserAdapterRegistry {
  private adapters: BrowserCaptureAdapter[];

  constructor(initialAdapters: BrowserCaptureAdapter[] = []) {
    this.adapters = [...initialAdapters];
  }

  register(adapter: BrowserCaptureAdapter): void {
    const idx = this.adapters.findIndex((item) => item.id === adapter.id);
    if (idx >= 0) {
      this.adapters[idx] = adapter;
    } else {
      this.adapters.push(adapter);
    }
  }

  unregister(adapterId: string): void {
    this.adapters = this.adapters.filter((item) => item.id !== adapterId);
  }

  list(): readonly BrowserCaptureAdapter[] {
    return this.adapters;
  }

  resolve(url: string): ResolvedBrowserAdapter | undefined {
    for (const adapter of this.adapters) {
      const page = adapter.match(url);
      if (page.supported) {
        return { adapter, page };
      }
    }
    return undefined;
  }

  match(url: string): PageResult {
    const resolved = this.resolve(url);
    if (resolved) return resolved.page;
    return {
      supported: false,
      pageType: "unsupported",
      errorCode: "UNSUPPORTED_PAGE",
      message: this.getUnsupportedMessage()
    };
  }

  getUnsupportedMessage(): string {
    const hosts = Array.from(new Set(this.adapters.flatMap((a) => a.supportedHosts)));
    if (hosts.length === 1 && hosts[0] === "chatgpt.com") {
      return "请打开 chatgpt.com 的对话页面";
    }
    if (hosts.length > 0) {
      return `请打开受支持的采集页面（${hosts.join(" / ")}）`;
    }
    return "当前页面暂不支持采集";
  }

  clearAllCaches(): void {
    for (const adapter of this.adapters) {
      adapter.clearCache();
    }
  }
}

export const defaultBrowserAdapterRegistry = new BrowserAdapterRegistry([
  chatgptBrowserAdapter
]);

export function resolveBrowserAdapter(url: string): ResolvedBrowserAdapter | undefined {
  return defaultBrowserAdapterRegistry.resolve(url);
}

export function matchSupportedUrl(url: string): PageResult {
  return defaultBrowserAdapterRegistry.match(url);
}

export function listBrowserAdapters(): readonly BrowserCaptureAdapter[] {
  return defaultBrowserAdapterRegistry.list();
}

export function clearAllAdapterCaches(): void {
  defaultBrowserAdapterRegistry.clearAllCaches();
}
