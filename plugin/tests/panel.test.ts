import { describe, expect, it } from "vitest";
import {
  buildPreview,
  clearSelection,
  conversationSelectionKey,
  createPanelSnapshot,
  markDisconnected,
  normalizeExportSettings,
  orderedSelectedIds,
  recoverConnection,
  reconcileSnapshot,
  restoreConversationState,
  saveConversationState,
  selectAll,
  selectAssistantOnly,
  toggleSelection,
  type ConversationTabState
} from "../src/core/panel";
import { exportSelected } from "../src/core/export";
import { message, text } from "./fixtures";

const messages = [
  message("m1", "user", [text("第一条")], 0),
  message("m2", "assistant", [text("第二条")], 1),
  message("m3", "assistant", [text("第三条")], 2)
];

describe("选择、预览和通信", () => {
  it("SP-031 选择单条消息只预览和请求 m2", () => {
    const snapshot = toggleSelection(createPanelSnapshot(messages), "m2");

    expect(snapshot.selectedIds).toEqual(["m2"]);
    expect(orderedSelectedIds(snapshot)).toEqual(["m2"]);
    expect(buildPreview(snapshot, (selected) => selected.map(({ id }) => id).join(",")).content).toBe("m2");
  });

  it("SP-032 全选和清空同步复选框、预览和导出状态", () => {
    const selected = selectAll(createPanelSnapshot(messages));
    const cleared = clearSelection(selected);

    expect(selected.selectedIds).toEqual(["m1", "m2", "m3"]);
    expect(orderedSelectedIds(selected)).toEqual(["m1", "m2", "m3"]);
    expect(cleared.selectedIds).toEqual([]);
    expect(buildPreview(cleared, () => "preview").content).toBe("");
  });

  it("SP-032b 仅选回复只选中全部 assistant 消息", () => {
    const assistantOnly = selectAssistantOnly(createPanelSnapshot(messages));

    expect(assistantOnly.selectedIds).toEqual(["m2", "m3"]);
    expect(orderedSelectedIds(assistantOnly)).toEqual(["m2", "m3"]);
  });

  it("SP-033 点击顺序不改变页面导出顺序", () => {
    let snapshot = createPanelSnapshot(messages);
    snapshot = toggleSelection(snapshot, "m3");
    snapshot = toggleSelection(snapshot, "m1");

    expect(snapshot.selectedIds).toEqual(["m3", "m1"]);
    expect(orderedSelectedIds(snapshot)).toEqual(["m1", "m3"]);
  });

  it("SP-034 快照更新时清理消失消息并提示部分选择失效", () => {
    const snapshot = { ...createPanelSnapshot(messages), selectedIds: ["m1", "m2"] };
    const updated = reconcileSnapshot(snapshot, [messages[1]!]);

    expect(updated.selectedIds).toEqual(["m2"]);
    expect(updated.notice).toBe("PARTIAL_SELECTION_INVALIDATED");
    expect(orderedSelectedIds(updated)).toEqual(["m2"]);
  });

  it("SP-035 空选择阻止导出", () => {
    const snapshot = createPanelSnapshot(messages);

    expect(snapshot.selectedIds).toEqual([]);
    expect(exportSelected(messages, snapshot.selectedIds, "markdown")).toEqual({
      ok: false,
      errorCode: "NO_SELECTION"
    });
    expect(buildPreview(snapshot, () => "").content).toBe("");
  });

  it("SP-036 连接断开时保留消息和选择，重连后恢复", () => {
    const snapshot = { ...createPanelSnapshot(messages), selectedIds: ["m2"] };
    const disconnected = markDisconnected(snapshot);
    const recovered = recoverConnection(disconnected);

    expect(disconnected).toMatchObject({ messages, selectedIds: ["m2"], notice: "CONTENT_DISCONNECTED" });
    expect(recovered).toMatchObject({ messages, selectedIds: ["m2"] });
    expect(recovered.notice).toBeUndefined();
  });

  it("SP-037 SPA 路由刷新快照并清理旧页面选择", () => {
    const snapshot = { ...createPanelSnapshot(messages), selectedIds: ["m1", "m2"] };
    const nextPage = [message("m4", "user", [text("新页面")], 0)];
    const updated = reconcileSnapshot(snapshot, nextPage);

    expect(updated.messages.map(({ id }) => id)).toEqual(["m4"]);
    expect(updated.selectedIds).toEqual([]);
    expect(updated.notice).toBe("PARTIAL_SELECTION_INVALIDATED");
  });

  it("SP-038 预览失败时保留消息和选择并返回可恢复错误", () => {
    const snapshot = { ...createPanelSnapshot(messages), selectedIds: ["m2"] };
    const preview = buildPreview(snapshot, () => {
      throw new Error("未知块渲染失败");
    });

    expect(preview).toEqual({ errorCode: "PARSE_FAILED" });
    expect(snapshot.messages).toEqual(messages);
    expect(snapshot.selectedIds).toEqual(["m2"]);
  });

  it("SP-039 切换标签页并返回原会话时恢复已选消息与当前视图标签", () => {
    const store = new Map<string, ConversationTabState>();
    const urlA = "https://chatgpt.com/share/abc-123?utm_source=test#top";
    const urlB = "https://chatgpt.com/c/other-conv";

    expect(conversationSelectionKey(urlA)).toBe("https://chatgpt.com/share/abc-123");

    // Select messages on Tab A while viewing preview
    saveConversationState(store, urlA, { selectedIds: ["m2", "m3"], activeTab: "preview" });
    // Switch to Tab B (no saved state yet)
    expect(restoreConversationState(store, urlB, [message("b1", "user", [text("B")], 0)])).toEqual({
      selectedIds: [],
      activeTab: "messages"
    });
    // Select on Tab B
    saveConversationState(store, urlB, { selectedIds: ["b1"], activeTab: "messages" });
    // Switch back to Tab A (even without query/hash) -> restores exact selection & preview tab
    expect(restoreConversationState(store, "https://chatgpt.com/share/abc-123", messages)).toEqual({
      selectedIds: ["m2", "m3"],
      activeTab: "preview"
    });
    // If a saved message disappears, stale IDs are pruned with notice
    expect(restoreConversationState(store, urlA, [messages[1]!])).toEqual({
      selectedIds: ["m2"],
      activeTab: "preview",
      notice: "PARTIAL_SELECTION_INVALIDATED"
    });
  });

  it("SP-040 会话状态持久化并恢复块级排除记录，且导出设置正确校验默认值", () => {
    const store = new Map<string, ConversationTabState>();
    const url = "https://chatgpt.com/c/trim-test";

    saveConversationState(store, url, {
      selectedIds: ["m1", "m2"],
      activeTab: "preview",
      excludedSegments: { m1: [0], m2: [1, 3] }
    });

    expect(restoreConversationState(store, url, messages)).toEqual({
      selectedIds: ["m1", "m2"],
      activeTab: "preview",
      excludedSegments: { m1: [0], m2: [1, 3] }
    });

    // When m1 disappears, its stale exclusion is pruned too
    expect(restoreConversationState(store, url, [messages[1]!])).toEqual({
      selectedIds: ["m2"],
      activeTab: "preview",
      excludedSegments: { m2: [1, 3] },
      notice: "PARTIAL_SELECTION_INVALIDATED"
    });

    expect(normalizeExportSettings(null)).toEqual({
      splitMode: "single",
      perMessageNaming: "index-title",
      includeIndex: true,
      showBlockTrimControls: true,
      hideExcludedBlocks: false,
      resetSelectionAfterExport: false
    });

    expect(normalizeExportSettings({
      splitMode: "per-message",
      perMessageNaming: "index-role",
      includeIndex: false,
      showBlockTrimControls: false,
      hideExcludedBlocks: true,
      resetSelectionAfterExport: true
    })).toEqual({
      splitMode: "per-message",
      perMessageNaming: "index-role",
      includeIndex: false,
      showBlockTrimControls: false,
      hideExcludedBlocks: true,
      resetSelectionAfterExport: true
    });
  });
});
