import { useEffect, useState } from "react";
import type { Block, Message, WorkspaceDocument, WorkspaceItem } from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { renderMarkdown } from "@core/render";
import { Button, Input, Textarea } from "./ui";

type ItemEditorPanelProps = {
  workspace: WorkspaceDocument;
  item: WorkspaceItem;
  onSaveTitle: (itemId: string, title: string | undefined) => void;
  onSaveCustomMarkdown: (itemId: string, title: string | undefined, markdown: string) => void;
  onSaveEditedBlocks: (itemId: string, blocks: Block[] | undefined) => void;
  onResetExclusions: (itemId: string) => void;
  onSwitchToMdx: () => void;
  onClose: () => void;
};

function messageBlocksToEditableMarkdown(message: Message): string {
  const rendered = renderMarkdown([message]);
  return rendered.replace(/^## (?:user|assistant|system|未知角色)\n\n/, "").trim();
}

export function ItemEditorPanel({
  workspace,
  item,
  onSaveTitle,
  onSaveCustomMarkdown,
  onSaveEditedBlocks,
  onResetExclusions,
  onSwitchToMdx,
  onClose
}: ItemEditorPanelProps) {
  const sourceMessage = item.kind === "message"
    ? workspace.conversations[item.conversationId]?.messages.find((m) => m.id === item.messageId)
    : undefined;

  const isDil = Boolean(sourceMessage?.interactive?.kind === "dil" && sourceMessage.interactive.code);

  const initialTitle = item.kind === "custom-markdown"
    ? (item.title || "")
    : (item.customTitle || (sourceMessage ? extractMessageTitle(sourceMessage) : ""));

  const initialMarkdown = item.kind === "custom-markdown"
    ? item.markdown
    : sourceMessage && !isDil
      ? messageBlocksToEditableMarkdown({
        ...sourceMessage,
        blocks: item.editedBlocks || sourceMessage.blocks
      })
      : "";

  const [titleDraft, setTitleDraft] = useState(initialTitle);
  const [markdownDraft, setMarkdownDraft] = useState(initialMarkdown);

  useEffect(() => {
    setTitleDraft(initialTitle);
    setMarkdownDraft(initialMarkdown);
  }, [item.id, initialTitle, initialMarkdown]);

  const handleSave = () => {
    const cleanTitle = titleDraft.trim() || undefined;
    if (item.kind === "custom-markdown") {
      onSaveCustomMarkdown(item.id, cleanTitle, markdownDraft);
      return;
    }
    onSaveTitle(item.id, cleanTitle);
    if (!isDil && sourceMessage) {
      const originalMd = messageBlocksToEditableMarkdown(sourceMessage);
      if (markdownDraft.trim() !== originalMd.trim()) {
        onSaveEditedBlocks(item.id, [{ type: "markdown", value: markdownDraft }]);
      }
    }
  };

  return (
    <div className="shrink-0 border-b border-border bg-card px-5 py-3.5 shadow-xs">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">
              {item.kind === "custom-markdown" ? "编辑自定义导语 / 笔记" : "编辑消息内容与标题"}
            </span>
            {item.kind === "message" && item.editedBlocks && (
              <span className="rounded-full bg-blue-500/12 px-2 py-0.5 text-[10.5px] font-medium text-blue-700 dark:text-blue-300">
                已覆写正文
              </span>
            )}
            {item.kind === "message" && (item.excludedSegments?.length ?? 0) > 0 && (
              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10.5px] font-medium text-destructive">
                已排除 {item.excludedSegments!.length} 个内容块
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {item.kind === "message" && item.editedBlocks && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onSaveEditedBlocks(item.id, undefined);
                  if (sourceMessage) setMarkdownDraft(messageBlocksToEditableMarkdown(sourceMessage));
                }}
              >
                恢复原文
              </Button>
            )}
            {item.kind === "message" && (item.excludedSegments?.length ?? 0) > 0 && (
              <Button variant="outline" size="sm" onClick={() => onResetExclusions(item.id)}>
                恢复裁剪块
              </Button>
            )}
            <Button variant="default" size="sm" onClick={handleSave}>
              应用更改
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              收起
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="w-16 shrink-0 text-[11.5px] text-muted-foreground" htmlFor="studio-item-title">
            显示标题
          </label>
          <Input
            id="studio-item-title"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            placeholder="自定义此条在目录与分文件导出中的标题…"
            className="flex-1"
          />
        </div>

        {isDil ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
            <span>
              该消息包含 ChatGPT 交互式 DIL 组件：可在下方预览区直接勾选剔除不需要的段落/卡片，或切换到「MDX 分栏」微调拆解后的源码。
            </span>
            <Button variant="outline" size="sm" onClick={onSwitchToMdx}>
              去 MDX 分栏查看
            </Button>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Markdown 正文</span>
              <span>支持标准 Markdown、GFM 表格与 LaTeX 公式</span>
            </div>
            <div className="h-44 overflow-hidden rounded-xl border border-input bg-background">
              <Textarea
                value={markdownDraft}
                onChange={(e) => setMarkdownDraft(e.target.value)}
                aria-label="编辑 Markdown 正文"
                className="p-3 text-xs leading-5"
                spellCheck={false}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
