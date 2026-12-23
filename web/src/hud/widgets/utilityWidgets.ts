/**
 * Utility & Dialog Management Widgets (PvP Client — Quest Log Removed):
 *   - `ChatWidget`: Bottom-left tabbed chat box (All / Normal / Party / Guild / System)
 *   - `WindowManagerWidget`: Floating dialog coordinator & system menu bar bindings
 */
import {
  BUBBLE_FADE_OUT_SECS,
  ChatBubbleEngine,
  computeOverheadBubbleLayout,
  hasLayoutChanged,
  type ChatBubbleEntry,
  type SmoothedHeadState,
} from "../chatBubbleEngine.ts";
import {
  CURATED_EMOJIS,
  EmojiRecentsStore,
  insertEmojiAtCursor,
  QUICK_POSE_COMMANDS,
  QUICK_SAY_PHRASES,
  type EmojiPickerTab,
} from "../emojiCatalog.ts";
import {
  getContextualSuggestions,
  parseRoleplaySegments,
  QUICK_REACTION_EMOJIS,
} from "../replikaChatFeatures.ts";
import { SpeechToTextController, type SpeechStatusSnapshot } from "../speechToText.ts";
import type { ChatCategory, HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class ChatWidget implements HudWidget {
  public readonly id = "chatBox" as const;

  public readonly engine = new ChatBubbleEngine();
  public readonly emojiRecents = new EmojiRecentsStore();
  private chatBox: HTMLElement | null = null;
  private chatLog!: HTMLDivElement;
  private chatInput: HTMLInputElement | null = null;
  private emoteTray: HTMLElement | null = null;
  private emoteGrid: HTMLElement | null = null;
  private emoteBtn: HTMLButtonElement | null = null;
  private micBtn: HTMLButtonElement | null = null;
  private speechStatusEl: HTMLElement | null = null;
  private suggestionsEl: HTMLElement | null = null;
  private speechController: SpeechToTextController | null = null;
  private speechHideTimer: ReturnType<typeof setTimeout> | null = null;
  private suggestionsBlurTimer: ReturnType<typeof setTimeout> | null = null;
  private activeEmoteTab: EmojiPickerTab = "emoji";
  private quickHandlers: { onQuickSay?: (text: string) => void; onQuickCmd?: (cmd: string) => void } = {};
  private headBubbleStackEl: HTMLElement | null = null;
  private readonly feedBubbleEls = new Map<number, HTMLElement>();
  private readonly headBubbleEls = new Map<number, HTMLElement>();
  private headSmoothState: SmoothedHeadState | null = null;
  private lastAppliedLayout: { x: number; y: number; tailOffsetPx: number; visible: boolean } | null = null;
  private cachedStackW = 180;
  private cachedStackH = 44;
  private lastDimmed = false;
  private visible = true;
  private unsubs: Array<() => void> = [];

  public mount(ctx: HudContext): void {
    this.chatBox = document.getElementById("el-chat");
    this.chatLog = $<HTMLDivElement>("chat-log");
    this.chatInput = document.getElementById("inp-chat") as HTMLInputElement | null;
    this.emoteTray = document.getElementById("el-chat-emotes");
    this.emoteGrid = document.getElementById("el-emote-grid");
    this.emoteBtn = document.getElementById("btn-chat-emotes") as HTMLButtonElement | null;
    this.micBtn = document.getElementById("btn-chat-mic") as HTMLButtonElement | null;
    this.speechStatusEl = document.getElementById("el-speech-status");
    this.suggestionsEl = document.getElementById("el-chat-suggestions");
    this.headBubbleStackEl = document.getElementById("el-head-bubble");

    if (this.emoteBtn) {
      const onEmoteToggle = () => {
        if (!this.emoteTray) return;
        const nextHidden = !this.emoteTray.hidden;
        this.emoteTray.hidden = nextHidden;
        this.emoteBtn?.classList.toggle("active", !nextHidden);
        if (!nextHidden) {
          this.renderEmoteGrid();
        }
      };
      this.emoteBtn.addEventListener("click", onEmoteToggle);
      this.unsubs.push(() => this.emoteBtn?.removeEventListener("click", onEmoteToggle));
    }

    if (this.emoteTray) {
      const tabBtns = Array.from(
        this.emoteTray.querySelectorAll<HTMLButtonElement>(".imvu-emote-tab[data-emote-tab]")
      );
      for (const btn of tabBtns) {
        const onTabClick = () => {
          const tab = btn.dataset.emoteTab as EmojiPickerTab | undefined;
          if (!tab) return;
          this.activeEmoteTab = tab;
          for (const other of tabBtns) {
            const isSel = other === btn;
            other.classList.toggle("active", isSel);
            other.setAttribute("aria-selected", String(isSel));
          }
          this.renderEmoteGrid();
        };
        btn.addEventListener("click", onTabClick);
        this.unsubs.push(() => btn.removeEventListener("click", onTabClick));
      }
      this.renderEmoteGrid();
    }

    // Browser-native Speech-to-Text integration
    this.speechController = new SpeechToTextController({
      onTranscript: (mergedText) => {
        if (!this.chatInput) return;
        this.chatInput.value = mergedText;
        this.chatInput.scrollLeft = this.chatInput.scrollWidth;
        this.syncFeedDimState(false);
      },
      onStatusChange: (snap) => this.renderSpeechStatus(snap),
    });

    if (this.micBtn) {
      if (!this.speechController.isSupported()) {
        this.micBtn.classList.add("is-unsupported");
        this.micBtn.title = "Voice typing is not supported in this browser";
      }
      const onMicToggle = () => {
        this.speechController?.toggle(this.chatInput?.value ?? "");
      };
      this.micBtn.addEventListener("click", onMicToggle);
      this.unsubs.push(() => this.micBtn?.removeEventListener("click", onMicToggle));
    }

    if (this.chatInput) {
      const onFocus = () => {
        if (this.suggestionsBlurTimer) {
          clearTimeout(this.suggestionsBlurTimer);
          this.suggestionsBlurTimer = null;
        }
        this.engine.setInputFocused(true);
        this.chatBox?.classList.add("is-input-focused");
        this.syncFeedDimState(false);
        this.syncSuggestionsVisibility();
      };
      const onBlur = () => {
        this.engine.setInputFocused(false);
        // Brief delay lets taps on suggestion chips or speaker whisper links fire cleanly before hiding
        this.suggestionsBlurTimer = setTimeout(() => {
          this.chatBox?.classList.remove("is-input-focused");
          if (this.suggestionsEl) this.suggestionsEl.hidden = true;
          this.suggestionsBlurTimer = null;
        }, 160);
      };
      const onInput = () => {
        this.syncSuggestionsVisibility();
      };
      this.chatInput.addEventListener("focus", onFocus);
      this.chatInput.addEventListener("blur", onBlur);
      this.chatInput.addEventListener("input", onInput);
      this.unsubs.push(() => {
        this.chatInput?.removeEventListener("focus", onFocus);
        this.chatInput?.removeEventListener("blur", onBlur);
        this.chatInput?.removeEventListener("input", onInput);
      });
    }

    if (this.headBubbleStackEl && typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || (rect.width === 0 && rect.height === 0)) return;
        this.cachedStackW = Math.max(96, Math.round(rect.width));
        this.cachedStackH = Math.max(38, Math.round(rect.height));
        this.lastAppliedLayout = null;
      });
      ro.observe(this.headBubbleStackEl);
      this.unsubs.push(() => ro.disconnect());
    }

    if (typeof window !== "undefined") {
      const invalidateLayout = () => {
        this.lastAppliedLayout = null;
      };
      window.addEventListener("resize", invalidateLayout, { passive: true });
      this.unsubs.push(() => window.removeEventListener("resize", invalidateLayout));
      if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", invalidateLayout, { passive: true });
        this.unsubs.push(() => window.visualViewport?.removeEventListener("resize", invalidateLayout));
      }
    }

    this.unsubs.push(
      ctx.bus.on("chat:append", ({ line, category, isSelf, replyTo }) =>
        this.appendChat(line, category, { isSelf, replyTo })
      )
    );
    document.getElementById("btn-mobile-chat")?.classList.toggle("active", this.visible);
  }

  public setOpen(open: boolean): boolean {
    this.visible = open;
    this.chatBox?.classList.toggle("imvu-hidden", !open);
    this.chatBox?.classList.toggle("mob-open", open);
    if (!open && this.emoteTray) {
      this.emoteTray.hidden = true;
      this.emoteBtn?.classList.remove("active");
    }
    document.getElementById("btn-mobile-chat")?.classList.toggle("active", open);
    return this.visible;
  }

  public toggleOpen(): boolean {
    return this.setOpen(!this.visible);
  }

  public setQuickHandlers(handlers: {
    onQuickSay?: (text: string) => void;
    onQuickCmd?: (cmd: string) => void;
  }): void {
    this.quickHandlers = handlers;
  }

  public prefillWhisper(targetNickname: string): void {
    const clean = targetNickname.trim();
    if (!clean) return;
    if (!this.visible) this.setOpen(true);
    if (this.chatInput) {
      this.chatInput.value = `/w ${clean} `;
      this.chatInput.focus();
      const len = this.chatInput.value.length;
      this.chatInput.setSelectionRange?.(len, len);
    }
  }

  public clearChat(): void {
    this.engine.clear();
    this.chatLog?.replaceChildren();
    this.feedBubbleEls.clear();
    this.headBubbleStackEl?.replaceChildren();
    this.headBubbleStackEl?.classList.remove("has-bubbles", "visible");
    this.headBubbleEls.clear();
    this.headSmoothState = null;
    this.lastAppliedLayout = null;
  }

  public stopSpeech(): void {
    this.speechController?.stop();
  }

  public closeEmoteTray(): void {
    if (this.emoteTray) {
      this.emoteTray.hidden = true;
      this.emoteBtn?.classList.remove("active");
    }
  }

  private renderSpeechStatus(snap: SpeechStatusSnapshot): void {
    if (this.speechHideTimer) {
      clearTimeout(this.speechHideTimer);
      this.speechHideTimer = null;
    }

    const isListening = snap.state === "listening";
    this.micBtn?.classList.toggle("is-listening", isListening);
    this.micBtn?.setAttribute("aria-pressed", String(isListening));

    const el = this.speechStatusEl;
    if (!el) return;

    if (snap.state === "idle" || !snap.message) {
      el.hidden = true;
      el.classList.remove("is-listening", "is-error");
      el.textContent = "";
      return;
    }

    el.hidden = false;
    el.classList.toggle("is-listening", isListening);
    el.classList.toggle("is-error", snap.state === "error" || snap.state === "unsupported");
    el.textContent = snap.message;

    if (snap.state === "error" || snap.state === "unsupported") {
      this.speechHideTimer = setTimeout(() => {
        if (this.speechStatusEl) {
          this.speechStatusEl.hidden = true;
        }
        this.speechHideTimer = null;
      }, 4000);
    }
  }

  private insertEmoji(emoji: string): void {
    this.emojiRecents.record(emoji);
    const input = this.chatInput;
    if (input) {
      const { value, caret } = insertEmojiAtCursor(
        input.value,
        input.selectionStart,
        input.selectionEnd,
        emoji
      );
      input.value = value;
      input.focus();
      try {
        input.setSelectionRange(caret, caret);
      } catch {
        // Ignore on unsupported input states
      }
      this.syncFeedDimState(false);
    }
    if (this.activeEmoteTab === "recent") {
      this.renderEmoteGrid();
    }
  }

  private renderEmoteGrid(): void {
    const grid = this.emoteGrid;
    if (!grid) return;
    grid.replaceChildren();
    grid.dataset.mode =
      this.activeEmoteTab === "emoji" || this.activeEmoteTab === "recent" ? "emoji" : "pills";

    if (this.activeEmoteTab === "recent") {
      for (const emoji of this.emojiRecents.list()) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "imvu-emoji-cell";
        btn.textContent = emoji;
        btn.title = `Insert ${emoji}`;
        btn.onclick = () => this.insertEmoji(emoji);
        grid.appendChild(btn);
      }
      return;
    }

    if (this.activeEmoteTab === "emoji") {
      for (const item of CURATED_EMOJIS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "imvu-emoji-cell";
        btn.textContent = item.emoji;
        btn.title = `${item.label} (${item.shortcode})`;
        btn.setAttribute("aria-label", item.label);
        btn.onclick = () => this.insertEmoji(item.emoji);
        grid.appendChild(btn);
      }
      return;
    }

    if (this.activeEmoteTab === "quick") {
      for (const item of QUICK_SAY_PHRASES) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "imvu-emote-btn say";
        btn.textContent = `${item.emoji} ${item.label}`;
        btn.onclick = () => {
          this.quickHandlers.onQuickSay?.(item.text);
          this.closeEmoteTray();
        };
        grid.appendChild(btn);
      }
      return;
    }

    for (const item of QUICK_POSE_COMMANDS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "imvu-emote-btn";
      btn.textContent = `${item.emoji} ${item.label}`;
      btn.onclick = () => {
        this.quickHandlers.onQuickCmd?.(item.cmd);
        this.closeEmoteTray();
      };
      grid.appendChild(btn);
    }
  }

  private syncFeedDimState(dimmed: boolean): void {
    if (dimmed === this.lastDimmed) return;
    this.lastDimmed = dimmed;
    this.chatLog?.classList.toggle("is-idle-dimmed", dimmed);
  }

  private syncRepeatBadge(container: HTMLElement, repeatCount: number): void {
    let badge = container.querySelector<HTMLElement>(".imvu-repeat-badge");
    if (repeatCount <= 1) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "imvu-repeat-badge";
      container.appendChild(badge);
    }
    badge.textContent = `×${repeatCount}`;
  }

  private appendFormattedText(container: HTMLElement, text: string): void {
    const segments = parseRoleplaySegments(text);
    for (const seg of segments) {
      if (seg.kind === "action") {
        const em = document.createElement("em");
        em.className = "imvu-rp-action";
        em.textContent = `*${seg.text}*`;
        container.appendChild(em);
      } else {
        container.appendChild(document.createTextNode(seg.text));
      }
    }
  }

  private renderSuggestions(): void {
    const host = this.suggestionsEl;
    if (!host) return;
    const feed = this.engine.getFeed();
    const lastText = feed.length > 0 ? feed[feed.length - 1].text : null;
    const chips = getContextualSuggestions(lastText);
    host.replaceChildren();
    for (const chip of chips) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "imvu-suggestion-chip";
      btn.textContent = chip.label;
      btn.onmousedown = (e) => e.preventDefault(); // Keep input focus cleanly on desktop click
      btn.onclick = () => {
        this.quickHandlers.onQuickSay?.(chip.text);
        if (this.suggestionsEl) this.suggestionsEl.hidden = true;
      };
      host.appendChild(btn);
    }
  }

  private syncSuggestionsVisibility(): void {
    const host = this.suggestionsEl;
    if (!host) return;
    const focused = typeof document !== "undefined" && document.activeElement === this.chatInput;
    const isEmpty = !this.chatInput || this.chatInput.value.trim().length === 0;
    const trayOpen = Boolean(this.emoteTray && !this.emoteTray.hidden);
    const shouldShow = focused && isEmpty && !trayOpen;
    if (shouldShow) {
      this.renderSuggestions();
    }
    host.hidden = !shouldShow;
  }

  private createFeedBubbleDom(entry: ChatBubbleEntry, category: ChatCategory = "normal"): HTMLElement {
    if (category === "presence") {
      const row = document.createElement("div");
      row.dataset.cat = category;
      row.dataset.bubbleId = String(entry.id);
      row.className = "imvu-presence-pill";
      row.style.setProperty("--sender-hue", String(entry.senderHue));
      const dot = document.createElement("span");
      dot.className = "imvu-presence-dot";
      const txt = document.createElement("span");
      txt.textContent = entry.text;
      row.append(dot, txt);
      return row;
    }

    const row = document.createElement("div");
    row.dataset.cat = category;
    row.dataset.bubbleId = String(entry.id);
    row.dataset.mood = entry.mood;
    row.dataset.self = entry.isSelf ? "1" : "0";
    row.className = [
      "imvu-bubble",
      entry.isEmojiOnly ? "is-emoji-only" : "",
      category === "whisper" ? "is-whisper" : entry.isSelf ? "is-self" : "is-remote",
    ]
      .filter(Boolean)
      .join(" ");
    row.style.setProperty("--sender-hue", String(entry.senderHue));

    const avatar = document.createElement("span");
    avatar.className = "imvu-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = entry.avatarChar;

    const content = document.createElement("div");
    content.className = "imvu-bubble-content";

    const nameRow = document.createElement("div");
    nameRow.className = "imvu-sender-row";

    const whisperTarget = !entry.isSelf ? entry.replyTo || entry.sender : "";
    if (whisperTarget) {
      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "imvu-sender is-clickable";
      nameBtn.textContent = entry.sender;
      nameBtn.title = `Tap to whisper ${whisperTarget}`;
      nameBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.prefillWhisper(whisperTarget);
      });
      nameRow.appendChild(nameBtn);
    } else {
      const nameEl = document.createElement("span");
      nameEl.className = "imvu-sender";
      nameEl.textContent = entry.sender;
      nameRow.appendChild(nameEl);
    }

    if (category === "whisper") {
      const dmTag = document.createElement("span");
      dmTag.className = "imvu-dm-badge";
      dmTag.textContent = "DM";
      nameRow.appendChild(dmTag);
    }
    if (entry.isSelf && category !== "whisper") {
      const selfTag = document.createElement("span");
      selfTag.className = "imvu-self-badge";
      selfTag.textContent = "YOU";
      nameRow.appendChild(selfTag);
    }

    const textEl = document.createElement("span");
    textEl.className = "imvu-text";
    this.appendFormattedText(textEl, entry.text);

    // Replika-inspired compact inline reaction bar (only the tiny pills capture clicks)
    const reactBar = document.createElement("div");
    reactBar.className = "imvu-bubble-reacts";
    for (const emoji of QUICK_REACTION_EMOJIS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "imvu-react-btn";
      btn.dataset.reactEmoji = emoji;
      btn.setAttribute("aria-label", `React with ${emoji}`);
      btn.textContent = emoji;
      btn.onclick = () => {
        const count = this.engine.toggleReaction(entry.id, emoji);
        btn.classList.toggle("active", count > 0);
        btn.textContent = count > 0 ? `${emoji} ${count}` : emoji;
        reactBar.classList.toggle(
          "has-active",
          Boolean(reactBar.querySelector(".imvu-react-btn.active"))
        );
      };
      reactBar.appendChild(btn);
    }

    content.append(nameRow, textEl, reactBar);
    row.append(avatar, content);
    this.syncRepeatBadge(textEl, entry.repeatCount);
    return row;
  }

  private syncHeadBubbleStackDom(): void {
    const host = this.headBubbleStackEl;
    if (!host) return;
    const stack = this.engine.getHeadStack();
    const activeIds = new Set(stack.map((b) => b.id));

    // Remove expired or evicted bubble nodes
    for (const [id, el] of this.headBubbleEls.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.headBubbleEls.delete(id);
      }
    }

    // Ensure every active stack item has a DOM node in chronological order (oldest top -> newest bottom)
    for (let i = 0; i < stack.length; i++) {
      const b = stack[i];
      let el = this.headBubbleEls.get(b.id);
      if (!el) {
        el = document.createElement("div");
        el.className = b.isEmojiOnly ? "imvu-head-item is-entering is-emoji-only" : "imvu-head-item is-entering";
        el.dataset.bubbleId = String(b.id);
        el.dataset.mood = b.mood;
        const textSpan = document.createElement("span");
        textSpan.className = "imvu-head-text";
        this.appendFormattedText(textSpan, b.text);
        el.appendChild(textSpan);
        el.addEventListener("animationend", () => el?.classList.remove("is-entering"), { once: true });
        host.appendChild(el);
        this.headBubbleEls.set(b.id, el);
      }
      this.syncRepeatBadge(el, b.repeatCount);
      const depthFromNewest = stack.length - 1 - i;
      el.dataset.depth = String(depthFromNewest);
      el.classList.toggle("has-tail", depthFromNewest === 0);
      el.classList.toggle("is-fading", b.remainingSecs <= BUBBLE_FADE_OUT_SECS);
    }

    host.classList.toggle("has-bubbles", stack.length > 0);
    if (stack.length > 0) {
      // Fallback initial measurement when ResizeObserver hasn't fired yet
      if (host.offsetWidth > 0) this.cachedStackW = Math.max(96, host.offsetWidth);
      if (host.offsetHeight > 0) this.cachedStackH = Math.max(38, host.offsetHeight);
      this.lastAppliedLayout = null;
    }
  }

  public appendChat(
    line: string,
    category: ChatCategory = "system",
    options?: boolean | { isSelf?: boolean; replyTo?: string }
  ): void {
    // Render player chat, guild chat, private whispers, and town presence pills (suppress technical boot/debug logs)
    if (
      category !== "normal" &&
      category !== "guild" &&
      category !== "whisper" &&
      category !== "presence"
    ) {
      return;
    }

    const opts = typeof options === "boolean" ? { isSelf: options } : (options ?? {});
    const isSelf = opts.isSelf !== false;
    const showOverhead = isSelf && (category === "normal" || category === "guild");
    const pushed = this.engine.pushMessage(line, {
      isSelf,
      showOverhead,
      replyTo: opts.replyTo,
    });
    if (!pushed) return;
    const { entry, coalesced } = pushed;

    this.syncFeedDimState(false);

    if (coalesced) {
      const existingFeedEl = this.feedBubbleEls.get(entry.id);
      const textEl = existingFeedEl?.querySelector<HTMLElement>(".imvu-text");
      if (textEl) {
        this.syncRepeatBadge(textEl, entry.repeatCount);
      }
      this.syncHeadBubbleStackDom();
      return;
    }

    // Sync bounded left-hand feed DOM
    const row = this.createFeedBubbleDom(entry, category);
    this.chatLog.appendChild(row);
    this.feedBubbleEls.set(entry.id, row);

    const keepIds = new Set(this.engine.getFeed().map((b) => b.id));
    for (const [id, el] of this.feedBubbleEls.entries()) {
      if (!keepIds.has(id)) {
        el.remove();
        this.feedBubbleEls.delete(id);
      }
    }
    this.chatLog.scrollTop = this.chatLog.scrollHeight;

    // Sync bounded overhead multi-bubble stack DOM
    this.syncHeadBubbleStackDom();
    this.syncSuggestionsVisibility();
  }

  public syncHeadBubble(
    anchor: { x: number; headY: number; visible: boolean },
    dt: number
  ): void {
    const tickRes = this.engine.tick(dt);
    this.syncFeedDimState(tickRes.isFeedDimmed);

    const host = this.headBubbleStackEl;
    if (!host) return;

    const stack = this.engine.getHeadStack();
    if (tickRes.expiredHeadIds.length > 0) {
      this.syncHeadBubbleStackDom();
    } else if (tickRes.newlyFadingHeadIds.length > 0) {
      for (const id of tickRes.newlyFadingHeadIds) {
        this.headBubbleEls.get(id)?.classList.add("is-fading");
      }
    }

    if (stack.length === 0) {
      if (this.lastAppliedLayout?.visible !== false) {
        host.classList.remove("visible");
        this.lastAppliedLayout = { x: 0, y: 0, tailOffsetPx: 0, visible: false };
      }
      this.headSmoothState = null;
      return;
    }

    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const vw = vv?.width ?? (typeof window !== "undefined" ? window.innerWidth : 1280);
    const vh = vv?.height ?? (typeof window !== "undefined" ? window.innerHeight : 720);
    const layout = computeOverheadBubbleLayout(
      anchor,
      { width: this.cachedStackW, height: this.cachedStackH },
      { width: vw, height: vh, marginX: 16, marginTop: 14, marginBottom: 24 },
      this.headSmoothState,
      dt
    );
    this.headSmoothState = layout.nextState;

    if (hasLayoutChanged(this.lastAppliedLayout, layout)) {
      host.classList.toggle("visible", layout.visible);
      if (layout.visible) {
        host.style.transform = `translate3d(calc(${layout.x}px - 50%), calc(${layout.y}px - 100%), 0)`;
        host.style.setProperty("--tail-x", `${layout.tailOffsetPx}px`);
      }
      this.lastAppliedLayout = {
        x: layout.x,
        y: layout.y,
        tailOffsetPx: layout.tailOffsetPx,
        visible: layout.visible,
      };
    }
  }

  public dispose(): void {
    if (this.speechHideTimer) {
      clearTimeout(this.speechHideTimer);
      this.speechHideTimer = null;
    }
    if (this.suggestionsBlurTimer) {
      clearTimeout(this.suggestionsBlurTimer);
      this.suggestionsBlurTimer = null;
    }
    this.speechController?.dispose();
    this.speechController = null;
    for (const off of this.unsubs) off();
    this.unsubs = [];
    this.engine.clear();
    this.feedBubbleEls.clear();
    this.headBubbleEls.clear();
    this.headSmoothState = null;
    this.lastAppliedLayout = null;
  }
}

export class WindowManagerWidget implements HudWidget {
  public readonly id = "windowManager" as const;

  private ctx!: HudContext;
  private openWindowId: string | null = null;
  private overlayWindowId: string | null = null;
  private allWindowsLocked = false;
  private readonly disabledWindowIds = new Set<string>();
  private readonly sparringOverlayAllowed = new Set<string>(["win-bag", "win-shop"]);
  private readonly closingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly windowCloseBufferMs = 380;
  private readonly windowIds = [
    "win-hub",
    "win-worlds",
    "win-dungeons",
    "win-sparring",
    "win-guild",
    "win-companions",
    "win-pvp",
    "win-bag",
    "win-skill",
    "win-shop",
    "win-help",
  ] as const;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;

    $<HTMLButtonElement>("btn-toggle-rail").onclick = () => ctx.callbacks.onToggleRail();

    document.querySelectorAll<HTMLButtonElement>(".el-win-close[data-close]").forEach((btn) => {
      btn.onclick = () => this.closeTopWindow();
    });
  }

  public getOpenWindowId(): string | null {
    return this.overlayWindowId ?? this.openWindowId;
  }

  public getBaseWindowId(): string | null {
    return this.openWindowId;
  }

  public getOverlayWindowId(): string | null {
    return this.overlayWindowId;
  }

  public isWindowOpen(id: string): boolean {
    return this.openWindowId === id || this.overlayWindowId === id;
  }

  /** Hard lock used during active Dungeon runs: immediately closes all menus/modals and blocks re-opening. */
  public setAllWindowsLocked(locked: boolean): void {
    this.allWindowsLocked = locked;
    if (locked && (this.openWindowId !== null || this.overlayWindowId !== null)) {
      this.closeWindows(true);
    }
  }

  public isAllWindowsLocked(): boolean {
    return this.allWindowsLocked;
  }

  public setWindowDisabled(id: string, disabled: boolean): void {
    if (disabled) {
      this.disabledWindowIds.add(id);
      if (this.overlayWindowId === id) {
        this.overlayWindowId = null;
        this.applyWindowDomState();
      } else if (this.openWindowId === id) {
        this.closeWindows();
      }
    } else {
      this.disabledWindowIds.delete(id);
    }
    if (typeof document !== "undefined") {
      document
        .querySelectorAll<HTMLElement>(`[data-mob-win="${id}"]`)
        .forEach((el) => {
          el.hidden = disabled;
          el.classList.toggle("is-visual-only-hidden", disabled);
        });
    }
  }

  private applyWindowDomState(immediate = false): void {
    const top = this.overlayWindowId ?? this.openWindowId;
    const isSparringOverlay = this.openWindowId === "win-sparring" && this.overlayWindowId !== null;

    for (const wid of this.windowIds) {
      const el = typeof document !== "undefined" ? document.getElementById(wid) : null;
      if (!el) continue;
      const isOpen = wid === this.openWindowId || wid === this.overlayWindowId;
      const wasOpen = el.classList.contains("open");
      const pendingTimer = this.closingTimers.get(wid);
      if (isOpen) {
        if (pendingTimer !== undefined) {
          clearTimeout(pendingTimer);
          this.closingTimers.delete(wid);
        }
        el.classList.remove("is-closing");
        el.classList.add("open");
      } else if (wasOpen && !immediate) {
        if (pendingTimer !== undefined) {
          clearTimeout(pendingTimer);
        }
        el.classList.remove("open");
        el.classList.add("is-closing");
        const timer = setTimeout(() => {
          this.closingTimers.delete(wid);
          el.classList.remove("is-closing");
        }, this.windowCloseBufferMs);
        this.closingTimers.set(wid, timer);
      } else {
        if (pendingTimer !== undefined) {
          clearTimeout(pendingTimer);
          this.closingTimers.delete(wid);
        }
        el.classList.remove("open");
        el.classList.remove("is-closing");
      }
      el.classList.toggle("is-sparring-overlay", isSparringOverlay && wid === this.overlayWindowId);
    }
    if (typeof document !== "undefined") {
      document.body.classList.toggle("sparring-open", this.openWindowId === "win-sparring" && !isSparringOverlay);
      document.body.classList.toggle("sparring-wardrobe-overlay", isSparringOverlay);
      document.body.classList.toggle("bag-window-open", top === "win-bag");
      document.body.classList.toggle(
        "skill-tree-open",
        top === "win-hub" ||
          top === "win-worlds" ||
          top === "win-dungeons" ||
          top === "win-sparring" ||
          top === "win-guild" ||
          top === "win-companions" ||
          top === "win-pvp" ||
          top === "win-skill" ||
          top === "win-shop" ||
          top === "win-bag"
      );
      document
        .querySelectorAll<HTMLButtonElement>(".mob-dock-btn[data-mob-win], .hub-tile[data-mob-win]")
        .forEach((btn) => {
          btn.classList.toggle(
            "active",
            btn.dataset.mobWin === this.openWindowId || btn.dataset.mobWin === this.overlayWindowId
          );
        });
    }
    if (top === "win-bag") this.ctx.getInventory()?.render();
    this.ctx.bus.emit("window:changed", { openWindowId: top });
    this.ctx.callbacks.onWindowChange?.(top);
  }

  public toggleWindow(id: string): void {
    if (this.allWindowsLocked || this.disabledWindowIds.has(id)) {
      return;
    }
    // Live In-Room Outfit Swapping: when Sparring Room (`#win-sparring`) is open,
    // Bag (`#win-bag`) and Cash Shop / Stylist (`#win-shop`) float ABOVE the room
    // so the player can change outfits while watching their 3D card update live!
    if (this.openWindowId === "win-sparring" && this.sparringOverlayAllowed.has(id)) {
      this.overlayWindowId = this.overlayWindowId === id ? null : id;
      this.applyWindowDomState();
      return;
    }
    this.overlayWindowId = null;
    this.openWindowId = this.openWindowId === id ? null : id;
    this.applyWindowDomState();
  }

  /** Closes only the active wardrobe overlay if one is stacked over `#win-sparring`, otherwise closes all windows. */
  public closeTopWindow(): void {
    if (this.overlayWindowId !== null) {
      this.overlayWindowId = null;
      this.applyWindowDomState();
      return;
    }
    this.closeWindows();
  }

  public closeWindows(immediate = false): void {
    this.overlayWindowId = null;
    this.openWindowId = null;
    this.applyWindowDomState(immediate);
  }

  public dispose(): void {
    for (const [wid, timer] of this.closingTimers) {
      clearTimeout(timer);
      if (typeof document !== "undefined") {
        document.getElementById(wid)?.classList.remove("is-closing");
      }
    }
    this.closingTimers.clear();
  }
}
