import { useMemo, useState } from "react";
import type {
  ConversationDocument,
  Message,
  WorkspaceDocument,
  WorkspaceItem
} from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import type { SavedWorkspaceSummary } from "../storage/workspace-db";
import { Badge, Button, Input, Select } from "./ui";

type OutlineSidebarProps = {
  workspace: WorkspaceDocument;
  savedProjects: SavedWorkspaceSummary[];
  saveState: "idle" | "saving" | "saved";
  selectedItemId: string | null;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onSelectItem: (itemId: string) => void;
  onEditItem: (itemId: string) => void;
  onToggleItem: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  onMoveItem: (itemId: string, targetChapterId: string, targetIndex?: number) => void;
  onAddChapter: (title: string) => void;
  onRenameChapter: (chapterId: string, title: string) => void;
  onDeleteChapter: (chapterId: string) => void;
  onReorderChapter: (fromIndex: number, toIndex: number) => void;
  onAddCustomNote: (chapterId: string) => void;
  onAddMessageFromSource: (conversationId: string, messageId: string, chapterId?: string) => void;
  onRemoveConversationSource: (conversationId: string) => void;
  onTriggerImport: () => void;
};

const SOURCE_BADGE_COLORS = [
  "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/20",
  "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/20",
  "bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/20",
  "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/20"
];

function resolveItemSummary(workspace: WorkspaceDocument, item: WorkspaceItem): {
  title: string;
  roleLabel: string;
  isAssistant: boolean;
  isCustomNote: boolean;
  hasInteractive: boolean;
  excludedCount: number;
  isEdited: boolean;
  sourceConvTitle?: string;
  sourceConvId?: string;
} {
  if (item.kind === "custom-markdown") {
    const firstLine = item.markdown.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").trim() || "自定义笔记";
    return {
      title: item.title?.trim() || firstLine.slice(0, 42),
      roleLabel: "笔记",
      isAssistant: false,
      isCustomNote: true,
      hasInteractive: false,
      excludedCount: 0,
      isEdited: false
    };
  }

  const conv = workspace.conversations[item.conversationId];
  const msg = conv?.messages.find((m) => m.id === item.messageId);
  const effectiveMsg: Message | undefined = msg
    ? { ...msg, blocks: item.editedBlocks || msg.blocks, customTitle: item.customTitle || msg.customTitle }
    : undefined;

  const title = item.customTitle?.trim()
    || (effectiveMsg ? extractMessageTitle(effectiveMsg) : item.messageId);

  const roleLabel = msg?.role === "user" ? "你" : msg?.role === "assistant" ? "ChatGPT" : "消息";
  return {
    title: title.slice(0, 56),
    roleLabel,
    isAssistant: msg?.role === "assistant",
    isCustomNote: false,
    hasInteractive: Boolean(msg?.interactive?.kind === "dil" && msg.interactive.code),
    excludedCount: item.excludedSegments?.length ?? 0,
    isEdited: Boolean(item.editedBlocks),
    sourceConvTitle: conv?.title || item.conversationId,
    sourceConvId: item.conversationId
  };
}

export function OutlineSidebar({
  workspace,
  savedProjects,
  saveState,
  selectedItemId,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSelectItem,
  onEditItem,
  onToggleItem,
  onRemoveItem,
  onMoveItem,
  onAddChapter,
  onRenameChapter,
  onDeleteChapter,
  onReorderChapter,
  onAddCustomNote,
  onAddMessageFromSource,
  onRemoveConversationSource,
  onTriggerImport
}: OutlineSidebarProps) {
  const [sidebarTab, setSidebarTab] = useState<"outline" | "pool">("outline");
  const [newChapterName, setNewChapterName] = useState("");
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [chapterDraftTitle, setChapterDraftTitle] = useState("");
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ chapterId: string; index?: number } | null>(null);
  const [targetChapterForPool, setTargetChapterForPool] = useState<string>("");

  const conversations = useMemo(() => Object.values(workspace.conversations), [workspace.conversations]);
  const convColorMap = useMemo(() => {
    const map = new Map<string, string>();
    conversations.forEach((conv, idx) => {
      map.set(conv.id, SOURCE_BADGE_COLORS[idx % SOURCE_BADGE_COLORS.length]!);
    });
    return map;
  }, [conversations]);

  const outlineMessageKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ch of workspace.chapters) {
      for (const item of ch.items) {
        if (item.kind === "message") {
          set.add(`${item.conversationId}::${item.messageId}`);
        }
      }
    }
    return set;
  }, [workspace.chapters]);

  const submitNewChapter = () => {
    const title = newChapterName.trim() || `第 ${workspace.chapters.length + 1} 章`;
    onAddChapter(title);
    setNewChapterName("");
  };

  const commitChapterRename = (chapterId: string) => {
    if (chapterDraftTitle.trim()) {
      onRenameChapter(chapterId, chapterDraftTitle.trim());
    }
    setEditingChapterId(null);
  };

  const activePoolTargetChapter = targetChapterForPool && workspace.chapters.some((c) => c.id === targetChapterForPool)
    ? targetChapterForPool
    : workspace.chapters[workspace.chapters.length - 1]?.id;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-border bg-card/60">
      {/* Local Project Switcher (IndexedDB) */}
      <div className="shrink-0 space-y-2 border-b border-border bg-muted/40 p-3">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-semibold text-muted-foreground">本地工程</span>
          <div className="flex items-center gap-1">
            <span className="text-[10.5px] text-muted-foreground">
              {saveState === "saving" ? "保存中…" : saveState === "saved" ? "已自动保存" : ""}
            </span>
            <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={onCreateProject} title="新建空白教程工程">
              + 新建
            </Button>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Select
            aria-label="切换本地工程"
            className="h-7 min-w-0 flex-1 rounded-lg px-2 text-xs"
            value={workspace.id}
            onChange={(event) => onSelectProject(event.target.value)}
          >
            {!savedProjects.some((p) => p.id === workspace.id) && (
              <option value={workspace.id}>{workspace.title || "当前工程"}</option>
            )}
            {savedProjects.map((proj) => (
              <option key={proj.id} value={proj.id}>
                {proj.title} ({proj.conversations}会话/{proj.includedItems}条)
              </option>
            ))}
          </Select>
          {savedProjects.length > 0 && savedProjects.some((p) => p.id === workspace.id) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => onDeleteProject(workspace.id)}
              title="从本地存储删除当前工程"
            >
              删
            </Button>
          )}
        </div>
      </div>

      {/* Outline vs Source Pool tabs */}
      <div className="shrink-0 border-b border-border px-3 py-2">
        <div className="grid grid-cols-2 gap-1 rounded-full bg-muted p-0.5">
          <button
            type="button"
            onClick={() => setSidebarTab("outline")}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
              sidebarTab === "outline"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            教程大纲 ({workspace.chapters.reduce((n, c) => n + c.items.length, 0)})
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab("pool")}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
              sidebarTab === "pool"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            会话池 ({conversations.length})
          </button>
        </div>
      </div>

      {/* Tab 1: Chapters & Draggable Items Outline */}
      {sidebarTab === "outline" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {workspace.chapters.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                <p>暂无章节内容</p>
                <p className="mt-1 text-[11px]">拖入多个 `*-source.zip` 或点击下方新建章节</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={onTriggerImport}>
                  导入会话包
                </Button>
              </div>
            ) : (
              workspace.chapters.map((chapter, chapterIndex) => {
                const isChapterDrop = dropTarget?.chapterId === chapter.id && dropTarget.index === undefined;
                return (
                  <div
                    key={chapter.id}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragItemId) {
                        setDropTarget({ chapterId: chapter.id });
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const droppedId = event.dataTransfer.getData("text/plain") || dragItemId;
                      if (droppedId) {
                        onMoveItem(droppedId, chapter.id, chapter.items.length);
                      }
                      setDragItemId(null);
                      setDropTarget(null);
                    }}
                    className={`rounded-2xl border bg-background/80 transition-colors ${
                      isChapterDrop ? "border-primary ring-2 ring-primary/20" : "border-border"
                    }`}
                  >
                    {/* Chapter Header */}
                    <div className="flex items-center justify-between gap-1.5 border-b border-border/70 px-2.5 py-2">
                      {editingChapterId === chapter.id ? (
                        <Input
                          autoFocus
                          value={chapterDraftTitle}
                          onChange={(e) => setChapterDraftTitle(e.target.value)}
                          onBlur={() => commitChapterRename(chapter.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitChapterRename(chapter.id);
                            if (e.key === "Escape") setEditingChapterId(null);
                          }}
                          className="h-6 flex-1 px-1.5 text-xs font-semibold"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChapterId(chapter.id);
                            setChapterDraftTitle(chapter.title);
                          }}
                          title="点击重命名章节"
                          className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs font-semibold text-foreground hover:underline"
                        >
                          {chapter.title}
                        </button>
                      )}
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onAddCustomNote(chapter.id)}
                          title="在本章插入自定义导语 / Markdown 笔记"
                          className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          +笔记
                        </button>
                        {chapterIndex > 0 && (
                          <button
                            type="button"
                            onClick={() => onReorderChapter(chapterIndex, chapterIndex - 1)}
                            title="章节上移"
                            className="cursor-pointer rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            ↑
                          </button>
                        )}
                        {chapterIndex < workspace.chapters.length - 1 && (
                          <button
                            type="button"
                            onClick={() => onReorderChapter(chapterIndex, chapterIndex + 1)}
                            title="章节下移"
                            className="cursor-pointer rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            ↓
                          </button>
                        )}
                        {workspace.chapters.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteChapter(chapter.id)}
                            title="删除章节（内容将合并到其他章节）"
                            className="cursor-pointer rounded px-1 py-0.5 text-[10.5px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Items inside chapter */}
                    <div className="space-y-1 p-1.5">
                      {chapter.items.length === 0 && (
                        <div className="py-3 text-center text-[11px] text-muted-foreground">
                          拖拽消息到此章节，或点击「+笔记」
                        </div>
                      )}
                      {chapter.items.map((item, itemIndex) => {
                        const info = resolveItemSummary(workspace, item);
                        const isSelected = selectedItemId === item.id;
                        const included = item.included !== false;
                        const isItemDrop = dropTarget?.chapterId === chapter.id && dropTarget.index === itemIndex;
                        const badgeColor = info.sourceConvId ? convColorMap.get(info.sourceConvId) : "";

                        return (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={(event) => {
                              setDragItemId(item.id);
                              event.dataTransfer.setData("text/plain", item.id);
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDragItemId(null);
                              setDropTarget(null);
                            }}
                            onDragOver={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              if (dragItemId && dragItemId !== item.id) {
                                setDropTarget({ chapterId: chapter.id, index: itemIndex });
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const droppedId = event.dataTransfer.getData("text/plain") || dragItemId;
                              if (droppedId && droppedId !== item.id) {
                                onMoveItem(droppedId, chapter.id, itemIndex);
                              }
                              setDragItemId(null);
                              setDropTarget(null);
                            }}
                            onClick={() => onSelectItem(item.id)}
                            className={`group flex cursor-pointer items-start gap-1.5 rounded-xl border p-2 transition-all ${
                              isItemDrop ? "border-t-2 border-t-primary" : ""
                            } ${
                              isSelected
                                ? "border-primary/55 bg-secondary/75 shadow-xs"
                                : "border-transparent hover:border-border hover:bg-muted/60"
                            } ${!included ? "opacity-50" : ""}`}
                          >
                            <span
                              className="mt-0.5 cursor-grab select-none text-[11px] text-muted-foreground/70 active:cursor-grabbing"
                              title="拖拽排序或跨章节移动"
                            >
                              ⋮⋮
                            </span>
                            <input
                              type="checkbox"
                              checked={included}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => onToggleItem(item.id)}
                              aria-label={`导出包含 ${info.title}`}
                              className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-medium ${
                                    info.isCustomNote
                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                      : info.isAssistant
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {info.roleLabel}
                                </span>
                                {info.hasInteractive && (
                                  <span className="rounded-full bg-secondary px-1.5 py-0.2 text-[10px] text-foreground">
                                    交互
                                  </span>
                                )}
                                {info.isEdited && (
                                  <span className="rounded-full bg-blue-500/12 px-1.5 py-0.2 text-[10px] text-blue-700 dark:text-blue-300">
                                    已编辑
                                  </span>
                                )}
                                {info.excludedCount > 0 && (
                                  <span className="rounded-full bg-destructive/10 px-1.5 py-0.2 text-[10px] text-destructive">
                                    -{info.excludedCount}块
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 line-clamp-2 text-xs font-medium leading-4 text-foreground">
                                {info.title}
                              </div>
                              {conversations.length > 1 && info.sourceConvTitle && (
                                <div className="mt-1">
                                  <span className={`inline-block max-w-full truncate rounded-md border px-1.5 py-0.2 text-[10px] ${badgeColor}`}>
                                    {info.sourceConvTitle}
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-0.5 opacity-80 group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditItem(item.id);
                                }}
                                title="重命名标题或编辑内容"
                                className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-background hover:text-foreground"
                              >
                                编辑
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveItem(item.id);
                                }}
                                title="从大纲移出（仍保留在会话池中）"
                                className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                移出
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Add new chapter bar */}
          <div className="flex shrink-0 items-center gap-1.5 border-t border-border p-2.5">
            <Input
              value={newChapterName}
              onChange={(e) => setNewChapterName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitNewChapter();
              }}
              placeholder="输入新章节名称…"
              className="h-7 flex-1 text-xs"
            />
            <Button variant="secondary" size="sm" onClick={submitNewChapter}>
              + 章节
            </Button>
          </div>
        </div>
      )}

      {/* Tab 2: Lossless Source Conversations Pool */}
      {sidebarTab === "pool" && (
        <div className="flex min-h-0 flex-1 flex-col">
          {workspace.chapters.length > 0 && (
            <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-2 text-[11px]">
              <span className="shrink-0 text-muted-foreground">补加到：</span>
              <Select
                className="h-6 flex-1 rounded-md px-2 text-[11px]"
                value={activePoolTargetChapter || ""}
                onChange={(e) => setTargetChapterForPool(e.target.value)}
              >
                {workspace.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>{ch.title}</option>
                ))}
              </Select>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {conversations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                暂无导入的来源会话
              </div>
            ) : (
              conversations.map((conv: ConversationDocument) => (
                <div key={conv.id} className="rounded-2xl border border-border bg-background/80 p-2.5">
                  <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-foreground">{conv.title || conv.id}</div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                        共 {conv.messages.length} 条原始消息
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveConversationSource(conv.id)}
                      className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-destructive hover:bg-destructive/10"
                      title="从工程移除此会话及其大纲项"
                    >
                      移除
                    </button>
                  </div>

                  <div className="mt-2 space-y-1">
                    {conv.messages.map((msg, idx) => {
                      const inOutline = outlineMessageKeys.has(`${conv.id}::${msg.id}`);
                      const title = extractMessageTitle(msg).slice(0, 42);
                      return (
                        <div
                          key={msg.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-muted/60"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                              <span className="font-mono">#{idx + 1}</span>
                              <span>{msg.role === "user" ? "你" : "ChatGPT"}</span>
                              {inOutline && <Badge className="px-1.5 py-0 text-[9.5px]">已在大纲</Badge>}
                            </div>
                            <div className="truncate text-[11.5px] text-foreground">{title}</div>
                          </div>
                          <Button
                            variant={inOutline ? "ghost" : "outline"}
                            size="sm"
                            className="h-6 shrink-0 px-2 text-[10.5px]"
                            onClick={() => onAddMessageFromSource(conv.id, msg.id, activePoolTargetChapter)}
                            title={inOutline ? "再次添加到目标章节" : "添加到大纲章节"}
                          >
                            + 加入
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="shrink-0 border-t border-border p-2.5">
            <Button variant="outline" size="sm" className="w-full" onClick={onTriggerImport}>
              + 追加导入更多会话包
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}
