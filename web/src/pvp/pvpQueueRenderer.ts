/**
 * Responsive Desktop & Mobile-First Renderer for:
 *   1. Official PvP Queue & 13-Stage Arena Picker (`#pvp-mount` inside `#win-pvp`)
 *   2. Floating Top-Center Queue Searching Pill (`#pvp-queue-pill`)
 *   3. Match Found Ready-Check Modal (`#pvp-match-found-modal`)
 *   4. In-Arena Top-Center Match Scoreboard HUD (`#pvp-arena-hud`)
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity.ts";
import type { EpicNpcEntry } from "./epicNpc/types.ts";
import { MAX_MAP_BANS, MATCH_READY_TIMEOUT_SECS, getMatchModeSpec } from "./pvpState.ts";
import type {
  PvpGameFormat,
  PvpManifest,
  PvpQueueSnapshot,
  PvpStageEntry,
  PvpStageFilter,
  PvpTeamSize,
} from "./types.ts";

export interface PvpRendererCallbacks {
  onSelectTeamSize(size: PvpTeamSize): void;
  onSelectFormat(format: PvpGameFormat): void;
  onSelectFilter(filter: PvpStageFilter): void;
  onSelectStage(slug: string): void;
  onSelectEpicNpc(npcId: string): void;
  onToggleBan(slug: string): void;
  onStartQueue(): void;
  onCancelQueue(): void;
  onAcceptMatch(): void;
  onDeclineMatch(): void;
  onEnterStage(slug: string): void;
  onRematch(): void;
  onReturnToVillage(): void;
  onOpenLobby?(): void;
  onOpenWindow(): void;
  onCloseWindow(): void;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatClock(totalSecs: number): string {
  const clamped = Math.max(0, Math.floor(totalSecs));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export class PvpQueueRenderer {
  private readonly modalMount: HTMLElement;
  private readonly overlayMount: HTMLElement;
  private readonly cb: PvpRendererCallbacks;
  private readonly assetBase: string;
  private heroName = "Hero";
  private heroClass = "Blazing Heart";

  constructor(
    modalMount: HTMLElement,
    overlayMount: HTMLElement,
    cb: PvpRendererCallbacks,
    assetBase = "/staging/assets"
  ) {
    this.modalMount = modalMount;
    this.overlayMount = overlayMount;
    this.cb = cb;
    this.assetBase = assetBase.replace(/\/+$/, "");
  }

  public setFighterIdentity(nickname: string, classTitle: string): void {
    this.heroName = sanitizeBrandText(nickname);
    this.heroClass = getClassDisplayName(classTitle);
  }

  public render(
    manifest: PvpManifest,
    snap: PvpQueueSnapshot,
    filteredStages: PvpStageEntry[],
    selectedStage: PvpStageEntry,
    epicNpcs: EpicNpcEntry[] = []
  ): void {
    this.renderModal(manifest, snap, filteredStages, selectedStage, epicNpcs);
    this.renderOverlays(snap);
  }

  private renderModal(
    manifest: PvpManifest,
    snap: PvpQueueSnapshot,
    filteredStages: PvpStageEntry[],
    selectedStage: PvpStageEntry,
    epicNpcs: EpicNpcEntry[]
  ): void {
    const mode = getMatchModeSpec(snap.matchType);
    const isQueued = snap.phase === "searching" || snap.phase === "match_found";
    const isInArena = snap.phase === "in_arena" && snap.activeMatch !== null;
    const isRestricted = !snap.pvpEligible;
    const rankImg = `${this.assetBase}/pvp/ui/rank_${snap.rankCode}.png`;
    const activeSlug = snap.activeMatch?.stage.slug ?? "";

    const stageCardsHtml = filteredStages
      .map((st) => {
        const isSelected = st.slug === selectedStage.slug;
        const isBanned = snap.bannedSlugs.includes(st.slug);
        const isActive = activeSlug === st.slug;
        const thumbUrl = `${this.assetBase}/${st.thumbnail_path}`;
        const layoutClass = `pvp-tag-${st.metrics.layout_tag}`;
        return `
          <div class="pvp-stage-card ${isSelected ? "selected" : ""} ${isBanned ? "banned" : ""} ${isActive ? "active-stage" : ""}" data-pvp-stage="${escapeHtml(st.slug)}">
            <div class="pvp-stage-thumb-wrap">
              <img class="pvp-stage-thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(st.name)}" loading="lazy" />
              <span class="pvp-stage-region">${escapeHtml(st.region)}</span>
              <span class="pvp-stage-layout ${layoutClass}">${st.metrics.layout_tag.toUpperCase()}</span>
              ${isActive ? `<span class="pvp-stage-live-badge">LIVE</span>` : ""}
              ${isBanned ? `<div class="pvp-stage-ban-veil">VETOED</div>` : ""}
            </div>
            <div class="pvp-stage-meta">
              <div class="pvp-stage-name" title="${escapeHtml(st.name)}">${escapeHtml(st.name)}</div>
              <div class="pvp-stage-dims">${st.metrics.width_m.toFixed(0)}m · ${st.metrics.tier_count}T · ${st.red_spawn_count}v${st.blue_spawn_count}</div>
            </div>
            <div class="pvp-stage-actions">
              <button type="button" class="pvp-mini-btn pvp-enter-btn" data-pvp-enter="${escapeHtml(st.slug)}" ${isRestricted ? "disabled" : ""} title="${isRestricted ? "PvP Arena disabled for this character" : `Enter ${escapeHtml(st.name)} immediately`}">
                ${isRestricted ? "🔒 Locked" : isActive ? "Restart" : "Enter"}
              </button>
              ${
                st.official_rotation
                  ? `<button type="button" class="pvp-mini-btn pvp-ban-btn ${isBanned ? "is-banned" : ""}" data-pvp-ban="${escapeHtml(st.slug)}" title="${isBanned ? "Remove map veto" : "Veto map from PvP Queue (max 3)"}">
                      ${isBanned ? "Unban" : "Veto"}
                    </button>`
                  : `<span class="pvp-spar-pill">SPAR</span>`
              }
            </div>
          </div>
        `;
      })
      .join("");

    const filterBtns: Array<{ id: PvpStageFilter; label: string }> = [
      { id: "all", label: `All (${manifest.stage_count})` },
      { id: "official", label: `Ranked (${manifest.official_stage_count})` },
      { id: "flat", label: "Flat" },
      { id: "tiered", label: "Tiered" },
      { id: "vertical", label: "Vertical" },
    ];

    this.modalMount.innerHTML = `
      <div class="pvp-shell">
        <div class="pvp-header">
          <div class="pvp-header-left">
            <img class="pvp-rank-crest" src="${escapeHtml(rankImg)}" alt="Rank ${snap.rankCode.toUpperCase()}" />
            <div>
              <div class="pvp-title-row">
                <span class="pvp-title">OFFICIAL PVP ARENA</span>
                <span class="pvp-season-pill">SEASON 2 · ${manifest.official_stage_count} STAGES</span>
              </div>
              <div class="pvp-fighter-sub">
                <b>${escapeHtml(this.heroName)}</b> · ${escapeHtml(this.heroClass)} · <b>${snap.ratingPoints} RP</b> (${snap.wins}W-${snap.losses}L)
              </div>
            </div>
          </div>
          <div class="pvp-header-right">
            ${
              isInArena
                ? `<button type="button" class="pvp-village-btn" data-pvp-action="return-village">↩ Return to Ruben</button>`
                : ""
            }
            <button type="button" class="el-win-close pvp-close-btn" data-pvp-action="close" aria-label="Close PvP Arena">✕</button>
          </div>
        </div>

        <div class="pvp-body">
          ${
            isRestricted
              ? `
                <div class="pvp-restricted-banner" role="alert" data-pvp-restricted="true">
                  <div class="pvp-restricted-copy">
                    <div class="pvp-restricted-title">🔒 PVP ARENA DISABLED FOR ${escapeHtml(this.heroClass.toUpperCase())}</div>
                    <div class="pvp-restricted-desc">${escapeHtml(
                      snap.pvpRestrictionReason ??
                        "This character is playable in Town & Free-Roam Showcase only. Switch to a PvP-eligible fighter in Lobby to enter PvP."
                    )}</div>
                  </div>
                  <button type="button" class="pvp-switch-lobby-btn" data-pvp-action="open-lobby">
                    ⇄ Switch Fighter (Lobby)
                  </button>
                </div>
              `
              : ""
          }
          <!-- LEFT COLUMN: OFFICIAL MATCHMAKING QUEUE & SELECTED STAGE SPOTLIGHT -->
          <section class="pvp-queue-col">
            <div class="pvp-card">
              <div class="pvp-card-label">1 · MATCHMAKING FORMAT</div>
              <div class="pvp-pill-row" role="group" aria-label="Team Size">
                ${([1, 2, 3] as PvpTeamSize[])
                  .map(
                    (sz) => `
                  <button type="button" class="pvp-mode-pill ${snap.selectedTeamSize === sz ? "active" : ""}" data-pvp-size="${sz}" ${isQueued ? "disabled" : ""}>
                    ${sz}v${sz}
                  </button>`
                  )
                  .join("")}
              </div>
              <div class="pvp-pill-row" role="group" aria-label="Match Format">
                <button type="button" class="pvp-mode-pill ${snap.selectedFormat === "team" ? "active" : ""}" data-pvp-format="team" ${isQueued ? "disabled" : ""}>
                  Team Match
                </button>
                <button type="button" class="pvp-mode-pill ${snap.selectedFormat === "deathmatch" ? "active" : ""}" data-pvp-format="deathmatch" ${isQueued ? "disabled" : ""}>
                  Brawl (Deathmatch)
                </button>
              </div>
              <div class="pvp-rule-strip">
                <span><b>${mode.label}</b></span>
                <span>Target <b>${mode.win_kills} KOs</b></span>
                <span>Time <b>${formatClock(mode.time_limit_secs)}</b></span>
                <span>Vetoes <b>${snap.bannedSlugs.length}/${MAX_MAP_BANS}</b></span>
              </div>

              ${
                epicNpcs.length > 0
                  ? `
                    <div class="pvp-epic-pick-block">
                      <div class="pvp-epic-pick-lbl">SOLO EPIC NPC CHALLENGER</div>
                      <div class="pvp-epic-pick-row">
                        <button type="button" class="pvp-epic-pill ${snap.selectedEpicNpcId === "random" ? "active" : ""}" data-pvp-epic="random" ${isQueued ? "disabled" : ""}>🎲 Random</button>
                        ${epicNpcs
                          .map(
                            (npc) => `
                          <button type="button" class="pvp-epic-pill ${snap.selectedEpicNpcId === npc.id ? "active" : ""}" data-pvp-epic="${escapeHtml(npc.id)}" ${isQueued ? "disabled" : ""} title="Lv.${npc.level} ${escapeHtml(npc.name)} — ${escapeHtml(npc.title)} (${escapeHtml(npc.class_title)}, Rank ${npc.rank_code.toUpperCase()})">
                            ${escapeHtml(npc.name)}
                          </button>`
                          )
                          .join("")}
                      </div>
                    </div>
                  `
                  : ""
              }

              ${
                isQueued
                  ? `
                    <div class="pvp-searching-box">
                      <div class="pvp-search-dot"></div>
                      <div class="pvp-search-meta">
                        <div class="pvp-search-title">${snap.phase === "match_found" ? "MATCH FOUND!" : `SEARCHING · ${mode.label.toUpperCase()}`}</div>
                        <div class="pvp-search-sub">Elapsed ${formatClock(snap.searchElapsedSecs)} · Est. ~${snap.estimatedWaitSecs}s · ${snap.serverBacked ? "Server Queue" : "Instant Arena"}</div>
                      </div>
                      <button type="button" class="pvp-cancel-btn" data-pvp-action="cancel-queue">Cancel</button>
                    </div>
                  `
                  : isRestricted
                    ? `
                      <button type="button" class="pvp-start-queue-btn is-locked" data-pvp-action="start-queue" disabled>
                        🔒 PVP DISABLED FOR ${escapeHtml(this.heroClass.toUpperCase())}
                      </button>
                    `
                    : `
                      <button type="button" class="pvp-start-queue-btn" data-pvp-action="start-queue">
                        ⚔ START ${mode.label.toUpperCase()} QUEUE
                      </button>
                    `
              }
            </div>

            <div class="pvp-card pvp-spotlight-card">
              <div class="pvp-card-label">2 · SELECTED ARENA STAGE</div>
              <div class="pvp-spotlight-media">
                <img src="${escapeHtml(`${this.assetBase}/${selectedStage.thumbnail_path}`)}" alt="${escapeHtml(selectedStage.name)}" />
                <div class="pvp-spotlight-overlay">
                  <div class="pvp-spotlight-name">${escapeHtml(selectedStage.name)}</div>
                  <div class="pvp-spotlight-region">${escapeHtml(selectedStage.region)} · World #${selectedStage.world_id}</div>
                </div>
              </div>
              <div class="pvp-spotlight-stats">
                <div class="pvp-stat-box"><span>Layout</span><b>${selectedStage.metrics.layout_tag.toUpperCase()}</b></div>
                <div class="pvp-stat-box"><span>Span</span><b>${selectedStage.metrics.width_m.toFixed(0)}m × ${selectedStage.metrics.height_m.toFixed(0)}m</b></div>
                <div class="pvp-stat-box"><span>Rails</span><b>${selectedStage.metrics.segment_count} segs</b></div>
                <div class="pvp-stat-box"><span>Spawns</span><b>${selectedStage.red_spawn_count}R / ${selectedStage.blue_spawn_count}B</b></div>
              </div>
              <button type="button" class="pvp-enter-direct-btn ${isRestricted ? "is-locked" : ""}" data-pvp-enter="${escapeHtml(selectedStage.slug)}" ${isRestricted ? "disabled" : ""}>
                ${
                  isRestricted
                    ? `🔒 ARENA LOCKED (TOWN-ONLY CHARACTER)`
                    : `▶ ENTER ${escapeHtml(selectedStage.name.toUpperCase())} NOW`
                }
              </button>
            </div>
          </section>

          <!-- RIGHT COLUMN: ALL 13 AUTHENTIC KOM ARENA STAGES -->
          <section class="pvp-stages-col">
            <div class="pvp-filter-bar">
              <div class="pvp-filter-pills">
                ${filterBtns
                  .map(
                    (f) => `
                  <button type="button" class="pvp-filter-pill ${snap.stageFilter === f.id ? "active" : ""}" data-pvp-filter="${f.id}">
                    ${escapeHtml(f.label)}
                  </button>`
                  )
                  .join("")}
              </div>
              <span class="pvp-veto-hint">Veto up to ${MAX_MAP_BANS} maps from Queue</span>
            </div>
            <div class="pvp-stage-grid">${stageCardsHtml}</div>
          </section>
        </div>
      </div>
    `;

    this.bindModalEvents();
  }

  private renderOverlays(snap: PvpQueueSnapshot): void {
    const parts: string[] = [];

    // 1. Floating Queue Search Pill (visible whenever searching)
    if (snap.phase === "searching") {
      const mode = getMatchModeSpec(snap.matchType);
      parts.push(`
        <div id="pvp-queue-pill" class="pvp-queue-pill" role="status" aria-live="polite">
          <span class="pvp-search-dot"></span>
          <button type="button" class="pvp-pill-open" data-pvp-action="open-win">
            <b>PVP QUEUE</b> · ${escapeHtml(mode.label)} · ${formatClock(snap.searchElapsedSecs)}
          </button>
          <button type="button" class="pvp-pill-cancel" data-pvp-action="cancel-queue" title="Cancel PvP Queue">✕</button>
        </div>
      `);
    }

    // 2. Match Found Ready-Check Modal (dramatic center popup)
    if (snap.phase === "match_found" && snap.pendingMatch) {
      const m = snap.pendingMatch;
      const pct = Math.max(0, Math.min(100, (snap.readyCountdownSecs / MATCH_READY_TIMEOUT_SECS) * 100));
      const thumbUrl = `${this.assetBase}/${m.stage.thumbnail_path}`;
      parts.push(`
        <div id="pvp-match-found-modal" class="pvp-ready-backdrop" role="dialog" aria-modal="true" aria-label="PvP Match Found">
          <div class="pvp-ready-card">
            <div class="pvp-ready-kicker">OFFICIAL ARENA MATCH FOUND</div>
            <div class="pvp-ready-title">${escapeHtml(m.mode.label.toUpperCase())}</div>
            <div class="pvp-ready-stage-row">
              <img class="pvp-ready-thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(m.stage.name)}" />
              <div class="pvp-ready-stage-info">
                <div class="pvp-ready-stage-name">${escapeHtml(m.stage.name)}</div>
                <div class="pvp-ready-stage-meta">${escapeHtml(m.stage.region)} · ${m.stage.metrics.layout_tag.toUpperCase()} · ${m.stage.metrics.width_m.toFixed(0)}m</div>
                <div class="pvp-ready-teams">
                  <span class="pvp-team-red">RED: ${escapeHtml(this.heroName)}${m.teammates.length ? ` +${m.teammates.length}` : ""}</span>
                  <span class="pvp-vs">VS</span>
                  <span class="pvp-team-blue">BLUE: ${escapeHtml(m.opponents[0] ?? "Challenger")}${m.opponents.length > 1 ? ` +${m.opponents.length - 1}` : ""}</span>
                </div>
                ${
                  m.epicNpc
                    ? `<div class="pvp-ready-epic-tag">★ EPIC NPC · Lv.${m.epicNpc.level} ${escapeHtml(m.epicNpc.name)} (${escapeHtml(m.epicNpc.class_title)} · Rank ${m.epicNpc.rank_code.toUpperCase()})</div>`
                    : ""
                }
              </div>
            </div>
            <div class="pvp-ready-bar-track">
              <div class="pvp-ready-bar-fill" style="width:${pct.toFixed(1)}%"></div>
            </div>
            <div class="pvp-ready-timer">Auto-declining in <b>${Math.ceil(snap.readyCountdownSecs)}s</b></div>
            <div class="pvp-ready-actions">
              <button type="button" class="pvp-accept-btn" data-pvp-action="accept-match">⚔ ACCEPT &amp; ENTER ARENA</button>
              <button type="button" class="pvp-decline-btn" data-pvp-action="decline-match">Decline</button>
            </div>
          </div>
        </div>
      `);
    }

    // 3. In-Arena Scoreboard Top Bar + Live Epic NPC Opponent Status Bar + Match Settlement
    if (snap.phase === "in_arena" && snap.activeMatch) {
      const m = snap.activeMatch;
      const npc = snap.epicNpcPose;
      parts.push(`
        <div id="pvp-arena-hud" class="pvp-arena-hud">
          <div class="pvp-hud-team red">
            <span class="pvp-hud-team-lbl">RED</span>
            <span class="pvp-hud-score">${m.redScore}</span>
          </div>
          <div class="pvp-hud-center">
            <div class="pvp-hud-clock">${formatClock(m.remainingSecs)}</div>
            <div class="pvp-hud-stage">${escapeHtml(m.stage.name)} · ${escapeHtml(m.mode.label)}</div>
          </div>
          <div class="pvp-hud-team blue">
            <span class="pvp-hud-score">${m.blueScore}</span>
            <span class="pvp-hud-team-lbl">BLUE</span>
          </div>
          <div class="pvp-hud-controls">
            <button type="button" class="pvp-hud-btn" data-pvp-action="open-win" title="Switch Arena Stage or Queue (P)">Stages</button>
            <button type="button" class="pvp-hud-btn danger" data-pvp-action="return-village" title="Leave Arena & Return to Ruben Village">Exit</button>
          </div>
        </div>
      `);

      if (npc) {
        const hpPct = Math.max(0, Math.min(100, (npc.hp / Math.max(1, npc.maxHp)) * 100));
        const mpPct = Math.max(0, Math.min(100, (npc.mp / Math.max(1, npc.maxMp)) * 100));
        const npcRankImg = `${this.assetBase}/pvp/ui/rank_${npc.rankCode}.png`;
        parts.push(`
          <div id="pvp-epic-hud" class="pvp-epic-hud ${npc.hitFlashSecs > 0 ? "hit" : ""} ${npc.aiState === "skill" ? "casting" : ""}">
            <img class="pvp-epic-rank" src="${escapeHtml(npcRankImg)}" alt="Rank ${npc.rankCode.toUpperCase()}" />
            <div class="pvp-epic-bars">
              <div class="pvp-epic-head">
                <span class="pvp-epic-badge">EPIC NPC</span>
                <span class="pvp-epic-name">Lv.${npc.level} ${escapeHtml(npc.name)}</span>
                <span class="pvp-epic-cls">${escapeHtml(getClassDisplayName(npc.classTitle))}</span>
              </div>
              <div class="pvp-epic-hp-track">
                <div class="pvp-epic-hp-fill" style="width:${hpPct.toFixed(1)}%"></div>
                <span class="pvp-epic-hp-txt">${npc.hp.toLocaleString()} / ${npc.maxHp.toLocaleString()}</span>
              </div>
              <div class="pvp-epic-mp-track">
                <div class="pvp-epic-mp-fill" style="width:${mpPct.toFixed(1)}%"></div>
              </div>
              ${
                npc.activeSkillName
                  ? `<div class="pvp-epic-skill-callout">⚡ ${escapeHtml(npc.activeSkillName.toUpperCase())}!</div>`
                  : ""
              }
            </div>
          </div>
        `);
      }

      if (m.winner) {
        const won = m.winner === "red";
        parts.push(`
          <div id="pvp-result-modal" class="pvp-ready-backdrop" role="dialog" aria-modal="true" aria-label="Match Result">
            <div class="pvp-ready-card ${won ? "pvp-result-win" : "pvp-result-lose"}">
              <div class="pvp-ready-kicker">${won ? "OFFICIAL ARENA VICTORY" : "ARENA DEFEAT"}</div>
              <div class="pvp-ready-title">${won ? "YOU WIN!" : `${escapeHtml(m.epicNpc?.name ?? "BLUE TEAM")} WINS!`}</div>
              <div class="pvp-result-score">RED ${m.redScore} — ${m.blueScore} BLUE</div>
              <div class="pvp-ready-actions">
                <button type="button" class="pvp-accept-btn" data-pvp-action="rematch">⚔ REMATCH</button>
                <button type="button" class="pvp-decline-btn" data-pvp-action="return-village">Return to Ruben</button>
              </div>
            </div>
          </div>
        `);
      }
    }

    this.overlayMount.innerHTML = parts.join("");
    this.bindOverlayEvents();
  }

  private bindModalEvents(): void {
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-size]").forEach((btn) => {
      btn.onclick = () => this.cb.onSelectTeamSize(Number(btn.dataset.pvpSize) as PvpTeamSize);
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-format]").forEach((btn) => {
      btn.onclick = () => this.cb.onSelectFormat(btn.dataset.pvpFormat as PvpGameFormat);
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-filter]").forEach((btn) => {
      btn.onclick = () => this.cb.onSelectFilter(btn.dataset.pvpFilter as PvpStageFilter);
    });
    this.modalMount.querySelectorAll<HTMLElement>("[data-pvp-stage]").forEach((card) => {
      card.onclick = (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        this.cb.onSelectStage(card.dataset.pvpStage!);
      };
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-enter]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        this.cb.onEnterStage(btn.dataset.pvpEnter!);
      };
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-ban]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        this.cb.onToggleBan(btn.dataset.pvpBan!);
      };
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-epic]").forEach((btn) => {
      btn.onclick = () => this.cb.onSelectEpicNpc(btn.dataset.pvpEpic!);
    });
    this.modalMount.querySelectorAll<HTMLButtonElement>("[data-pvp-action]").forEach((btn) => {
      btn.onclick = () => this.dispatchAction(btn.dataset.pvpAction!);
    });
  }

  private bindOverlayEvents(): void {
    this.overlayMount.querySelectorAll<HTMLButtonElement>("[data-pvp-action]").forEach((btn) => {
      btn.onclick = () => this.dispatchAction(btn.dataset.pvpAction!);
    });
  }

  private dispatchAction(action: string): void {
    switch (action) {
      case "start-queue":
        this.cb.onStartQueue();
        break;
      case "cancel-queue":
        this.cb.onCancelQueue();
        break;
      case "accept-match":
        this.cb.onAcceptMatch();
        break;
      case "decline-match":
        this.cb.onDeclineMatch();
        break;
      case "return-village":
        this.cb.onReturnToVillage();
        break;
      case "open-lobby":
        this.cb.onOpenLobby?.();
        break;
      case "rematch":
        this.cb.onRematch();
        break;
      case "open-win":
        this.cb.onOpenWindow();
        break;
      case "close":
        this.cb.onCloseWindow();
        break;
    }
  }
}
