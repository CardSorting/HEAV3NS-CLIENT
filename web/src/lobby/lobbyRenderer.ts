/**
 * Original Elsword Create Character Lobby & Character Select Screen DOM Renderer (`lobbyRenderer.ts`).
 *
 * Migrates the authentic `DLG_Unit_Create_*_Elesis` and `DLG_Unit_Select_*` flows with real
 * extracted KOM backdrops (`DLG_Background_<Char>.tga`) and character portrait buttons
 * (`DLG_Character_Create_Texture_01/02.TGA`) around the live 3D `LobbyStage3D` showcase.
 */
import { MAX_CHARACTER_SLOTS, type LobbyState } from "./lobbyState.ts";
import type { LobbyCharacterTemplate, SavedLobbyCharacter } from "./types.ts";

export interface LobbyDomActions {
  onSelectCreateTemplate: (charId: string) => void;
  onNicknameInput: (value: string) => void;
  onConfirmCreate: () => void;
  onOpenCreateLobby: () => void;
  onOpenSelectScreen: () => void;
  onSelectRosterChar: (uid: string) => void;
  onDeleteRosterChar: (uid: string) => void;
  onPlayReadyPose: () => void;
  onStartGame: (char: SavedLobbyCharacter) => void;
  onOpenServerModal: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderDifficultyStars(level: number): string {
  return "★".repeat(level) + "☆".repeat(Math.max(0, 3 - level));
}

function renderStatBar(label: string, val: number, accent: string): string {
  return `<div class="lob-stat-row">
    <span class="lob-stat-lbl">${label}</span>
    <div class="lob-stat-track">
      <div class="lob-stat-fill" style="width:${Math.min(100, Math.max(8, val))}%;background:${accent};"></div>
    </div>
    <span class="lob-stat-val">${val}</span>
  </div>`;
}

/**
 * Updates the lobby UI chrome around the persistent 3D `<canvas id="lobby-stage-canvas">`
 * without destroying/recreating the WebGL context on clicks or typing.
 */
export function renderLobbyChrome(
  chromeEl: HTMLElement,
  bgImgEl: HTMLImageElement,
  state: LobbyState,
  baseUrl: string,
  serverStatus: "disconnected" | "connecting" | "online",
  actions: LobbyDomActions,
  enteringWorld = false
): void {
  const activeTpl: LobbyCharacterTemplate = state.getActivePreviewTemplate();
  const desiredBg = activeTpl.bgImage ? `${baseUrl}/${activeTpl.bgImage}` : "";
  if (desiredBg && bgImgEl.getAttribute("src") !== desiredBg) {
    bgImgEl.setAttribute("src", desiredBg);
  }

  // Preserve nickname input focus & caret across updates
  const focusedNick = document.activeElement?.id === "lobby-nick-input";
  const caretStart = focusedNick ? (document.activeElement as HTMLInputElement).selectionStart : null;
  const caretEnd = focusedNick ? (document.activeElement as HTMLInputElement).selectionEnd : null;

  const statusLabel =
    serverStatus === "online" ? "ONLINE" : serverStatus === "connecting" ? "CONNECTING" : "LOCAL";
  const statusCls =
    serverStatus === "online" ? "ok" : serverStatus === "connecting" ? "warn" : "local";

  const feedbackHtml = state.feedbackMessage
    ? `<div class="lob-feedback ${state.feedbackKind}" role="status" aria-live="polite">${escapeHtml(state.feedbackMessage)}</div>`
    : "";

  if (state.screen === "create") {
    const rosterButtons = state.manifest.characters
      .map((c) => {
        const active = c.id === activeTpl.id;
        return `<button
          type="button"
          class="lob-char-pick${active ? " active" : ""}"
          data-pick-char="${c.id}"
          style="--char-accent:${c.accent};"
          aria-pressed="${active}"
        >
          <div class="lob-pick-art">
            <img src="${baseUrl}/${active && c.buttonOverImage ? c.buttonOverImage : c.buttonImage}" alt="${escapeHtml(c.name)}" />
          </div>
          <div class="lob-pick-meta">
            <span class="lob-pick-name">${escapeHtml(c.name)}</span>
            <span class="lob-pick-sub">${escapeHtml(c.title)} · ${escapeHtml(c.weaponLabel)}</span>
          </div>
        </button>`;
      })
      .join("");

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <div>
            <div class="lob-title">CREATE CHARACTER</div>
            <div class="lob-sub">Choose from 8 Original El Search Party Heroes · Drag 3D Model to Rotate</div>
          </div>
        </div>
        <div class="lob-top-actions">
          <button type="button" class="lob-nav-btn" data-action="go-select" ${state.roster.length === 0 ? "disabled" : ""}>
            ← Character Select (${state.roster.length}/${MAX_CHARACTER_SLOTS})
          </button>
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● Ruben Server · ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-create-grid">
        <aside class="lob-roster-rail" aria-label="Playable Characters">
          <div class="lob-panel-head">SELECT CHARACTER (8)</div>
          <div class="lob-pick-list">${rosterButtons}</div>
        </aside>

        <div class="lob-stage-hud">
          <div class="lob-stage-badge" style="--char-accent:${activeTpl.accent};">
            <span class="lob-badge-name">${escapeHtml(activeTpl.name)}</span>
            <span class="lob-badge-class">${escapeHtml(activeTpl.title)} · ${escapeHtml(activeTpl.weaponLabel)}</span>
          </div>
          <div class="lob-stage-controls">
            <button type="button" class="lob-pose-btn" data-action="play-pose">🎬 Ready Pose</button>
            <span class="lob-drag-hint">↔ Drag to Rotate 360°</span>
          </div>
        </div>

        <aside class="lob-info-card" aria-label="Character Details and Creation" style="--char-accent:${activeTpl.accent};">
          <div class="lob-info-top">
            <div class="lob-info-name">${escapeHtml(activeTpl.name)}</div>
            <div class="lob-info-meta">
              <span class="lob-pill">${escapeHtml(activeTpl.title)}</span>
              <span class="lob-pill">Difficulty ${renderDifficultyStars(activeTpl.difficulty)}</span>
              ${activeTpl.playableInField ? `<span class="lob-pill live">3D FIELD READY</span>` : `<span class="lob-pill preview">3D LOBBY READY</span>`}
            </div>
          </div>

          <p class="lob-summary">${escapeHtml(activeTpl.summary)}</p>

          <div class="lob-section-lbl">COMBAT PROFILE</div>
          <div class="lob-stats">
            ${renderStatBar("Attack", activeTpl.stats.attack, activeTpl.accent)}
            ${renderStatBar("Speed", activeTpl.stats.speed, activeTpl.accent)}
            ${renderStatBar("Range", activeTpl.stats.range, activeTpl.accent)}
            ${renderStatBar("Defense", activeTpl.stats.defense, activeTpl.accent)}
          </div>

          <div class="lob-section-lbl">JOB ADVANCEMENT PATHS</div>
          <div class="lob-paths">
            ${activeTpl.paths.map((p) => `<span class="lob-path-chip">${escapeHtml(p)}</span>`).join("")}
          </div>

          <div class="lob-create-form">
            <label class="lob-section-lbl" for="lobby-nick-input">CHARACTER NICKNAME</label>
            <input
              id="lobby-nick-input"
              type="text"
              maxlength="12"
              autocomplete="off"
              class="lob-nick-input"
              value="${escapeHtml(state.nicknameDraft)}"
              placeholder="Enter nickname (2–12 chars)..."
            />
            <button type="button" class="lob-cta-primary" data-action="confirm-create">
              ✨ Create ${escapeHtml(activeTpl.name)}
            </button>
          </div>
        </aside>
      </div>
    `;
  } else {
    // Character Select Screen (`DLG_Unit_Select_*`)
    const sel = state.getSelectedCharacter();
    const slotCards: string[] = [];

    for (let i = 0; i < MAX_CHARACTER_SLOTS; i++) {
      const ch = state.roster[i];
      if (ch) {
        const tpl = state.getTemplate(ch.characterId) ?? activeTpl;
        const isSel = sel?.uid === ch.uid;
        slotCards.push(`<div
          class="lob-slot-card filled${isSel ? " selected" : ""}"
          data-select-uid="${ch.uid}"
          role="button"
          tabindex="0"
          aria-pressed="${isSel}"
          style="--char-accent:${tpl.accent};"
        >
          <div class="lob-slot-art">
            <img src="${baseUrl}/${isSel && tpl.buttonOverImage ? tpl.buttonOverImage : tpl.buttonImage}" alt="${escapeHtml(ch.nickname)}" />
          </div>
          <div class="lob-slot-meta">
            <div class="lob-slot-top">
              <span class="lob-slot-nick">${escapeHtml(ch.nickname)}</span>
              <span class="lob-slot-lv">Lv.${ch.level}</span>
            </div>
            <div class="lob-slot-sub">${escapeHtml(tpl.name)} · ${escapeHtml(ch.classTitle)}</div>
            <div class="lob-slot-loc">📍 ${escapeHtml(ch.location)}</div>
          </div>
          <button type="button" class="lob-slot-del" data-delete-uid="${ch.uid}" title="Delete ${escapeHtml(ch.nickname)}" aria-label="Delete ${escapeHtml(ch.nickname)}">🗑</button>
        </div>`);
      } else {
        slotCards.push(`<button type="button" class="lob-slot-card empty" data-action="go-create">
          <span class="lob-empty-plus">＋</span>
          <span class="lob-empty-lbl">Create New Character</span>
        </button>`);
      }
    }

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <div>
            <div class="lob-title">CHARACTER SELECT</div>
            <div class="lob-sub">Ruben Village Channel · Select Hero to Enter Elrios</div>
          </div>
        </div>
        <div class="lob-top-actions">
          <button type="button" class="lob-nav-btn accent" data-action="go-create" ${state.roster.length >= MAX_CHARACTER_SLOTS ? "disabled" : ""}>
            ＋ Create Character
          </button>
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● Ruben Server · ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-select-grid">
        <div class="lob-stage-hud select-mode">
          ${
            sel
              ? `<div class="lob-stage-badge" style="--char-accent:${activeTpl.accent};">
                  <span class="lob-badge-lv">Lv.${sel.level}</span>
                  <div>
                    <div class="lob-badge-name">${escapeHtml(sel.nickname)}</div>
                    <div class="lob-badge-class">${escapeHtml(activeTpl.name)} · ${escapeHtml(sel.classTitle)} · ${escapeHtml(sel.location)}</div>
                  </div>
                </div>`
              : ""
          }
          <div class="lob-stage-controls">
            <button type="button" class="lob-pose-btn" data-action="play-pose">🎬 Ready Pose</button>
            <span class="lob-drag-hint">↔ Drag to Rotate 360°</span>
          </div>
        </div>

        <aside class="lob-select-panel" aria-label="Character Roster">
          <div class="lob-panel-head">
            <span>MY CHARACTERS (${state.roster.length} / ${MAX_CHARACTER_SLOTS})</span>
          </div>
          <div class="lob-slot-list">${slotCards.join("")}</div>
          <div class="lob-select-footer">
            <button type="button" class="lob-cta-primary start" data-action="start-game" ${!sel || enteringWorld ? "disabled" : ""}>
              ${enteringWorld ? `Loading ${escapeHtml(sel?.nickname ?? "Hero")} into Ruben Village...` : `▶ Start Game${sel ? ` — ${escapeHtml(sel.nickname)}` : ""}`}
            </button>
            <button type="button" class="lob-cta-sec" data-action="go-create" ${enteringWorld || state.roster.length >= MAX_CHARACTER_SLOTS ? "disabled" : ""}>
              ＋ Create New Character
            </button>
          </div>
        </aside>
      </div>
    `;
  }

  // Bind declarative event handlers
  const nickInput = chromeEl.querySelector<HTMLInputElement>("#lobby-nick-input");
  if (nickInput) {
    if (focusedNick) {
      nickInput.focus();
      if (caretStart !== null && caretEnd !== null) {
        nickInput.setSelectionRange(caretStart, caretEnd);
      }
    }
    nickInput.oninput = () => actions.onNicknameInput(nickInput.value);
    nickInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        actions.onConfirmCreate();
      }
    };
  }

  chromeEl.querySelectorAll<HTMLButtonElement>("[data-pick-char]").forEach((btn) => {
    btn.onclick = () => actions.onSelectCreateTemplate(btn.dataset.pickChar ?? "elsword");
  });
  chromeEl.querySelectorAll<HTMLElement>("[data-select-uid]").forEach((card) => {
    const uid = card.dataset.selectUid ?? "";
    card.onclick = (e) => {
      if ((e.target as HTMLElement).closest("[data-delete-uid]")) return;
      actions.onSelectRosterChar(uid);
    };
    card.ondblclick = (e) => {
      if ((e.target as HTMLElement).closest("[data-delete-uid]")) return;
      const ch = state.selectCharacter(uid);
      if (ch) actions.onStartGame(ch);
    };
    card.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        actions.onSelectRosterChar(uid);
      }
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-delete-uid]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onDeleteRosterChar(btn.dataset.deleteUid ?? "");
    };
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="go-create"]').forEach((el) => {
    el.onclick = () => actions.onOpenCreateLobby();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="go-select"]').forEach((el) => {
    el.onclick = () => actions.onOpenSelectScreen();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="confirm-create"]').forEach((el) => {
    el.onclick = () => actions.onConfirmCreate();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="play-pose"]').forEach((el) => {
    el.onclick = () => actions.onPlayReadyPose();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="start-game"]').forEach((el) => {
    el.onclick = () => {
      const sel = state.getSelectedCharacter();
      if (sel) actions.onStartGame(sel);
    };
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="open-server"]').forEach((el) => {
    el.onclick = () => actions.onOpenServerModal();
  });
}
