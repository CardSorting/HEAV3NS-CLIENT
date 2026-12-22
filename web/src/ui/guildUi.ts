/**
 * Authentic Elsword Guild & 3D Guild Hall UI Controller (`guildUi.ts`).
 *
 * Renders the 5-tab Guild Window (`#win-guild`, hotkey `G`):
 *   - Overview & 3D Guild Hall Warp
 *   - Members & 6-Tier KNC Grade Management
 *   - Authentic Guild Skill Tree
 *   - Elrios Guild Recruitment Board
 *   - Guild Chat
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity";
import {
  GUILD_EMBLEMS,
  GUILD_GRADE_LABELS,
  GUILD_SKILLS,
  GuildState,
  computeGuildLevelFromExp,
} from "../guild/guildState";
import type { GuildTabId } from "../guild/types";

export interface GuildUiCallbacks {
  onEnterGuildHall: () => Promise<void>;
  onLeaveGuildHall: () => Promise<void>;
  onGuildChatMessage: (sender: string, text: string) => void;
  onLog: (msg: string) => void;
  onClose: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class GuildController {
  public readonly state: GuildState;
  private readonly mount: HTMLElement;
  private readonly cb: GuildUiCallbacks;
  private selectedEmblemIdx = 0;
  private feedback = "";
  private feedbackErr = false;
  private travelingHall = false;

  constructor(mount: HTMLElement, cb: GuildUiCallbacks, persist = true) {
    this.mount = mount;
    this.cb = cb;
    this.state = new GuildState(persist);
    this.bindEvents();
    this.render();
  }

  private setFeedback(msg: string, isErr = false): void {
    this.feedback = msg;
    this.feedbackErr = isErr;
    this.render();
  }

  private bindEvents(): void {
    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const tabBtn = target.closest<HTMLButtonElement>("[data-guild-tab]");
      if (tabBtn?.dataset.guildTab) {
        this.state.activeTab = tabBtn.dataset.guildTab as GuildTabId;
        this.feedback = "";
        this.render();
        return;
      }

      const embBtn = target.closest<HTMLButtonElement>("[data-guild-emblem]");
      if (embBtn?.dataset.guildEmblem) {
        this.selectedEmblemIdx = Number(embBtn.dataset.guildEmblem) || 0;
        this.render();
        return;
      }

      if (target.closest("[data-guild-create]")) {
        const nameInp = this.mount.querySelector<HTMLInputElement>("#g-create-name");
        const noticeInp = this.mount.querySelector<HTMLInputElement>("#g-create-notice");
        const emb = GUILD_EMBLEMS[this.selectedEmblemIdx] ?? GUILD_EMBLEMS[0];
        const res = this.state.createGuild(
          nameInp?.value ?? "",
          emb.icon,
          emb.color,
          noticeInp?.value ?? ""
        );
        if (!res.ok) {
          this.setFeedback(res.error ?? "Failed to create guild.", true);
        } else {
          this.cb.onLog(`[GUILD] Founded guild <${this.state.guild?.name}>!`);
          this.setFeedback(`Founded <${this.state.guild?.name}>! You can now enter the Astral Sanctuary.`);
        }
        return;
      }

      if (target.closest("[data-guild-hall-enter]")) {
        if (this.travelingHall) return;
        this.travelingHall = true;
        this.render();
        void this.cb
          .onEnterGuildHall()
          .then(() => {
            this.state.inGuildHall = true;
            this.cb.onClose();
          })
          .finally(() => {
            this.travelingHall = false;
            this.render();
          });
        return;
      }

      if (target.closest("[data-guild-hall-leave]")) {
        if (this.travelingHall) return;
        this.travelingHall = true;
        this.render();
        void this.cb
          .onLeaveGuildHall()
          .then(() => {
            this.state.inGuildHall = false;
            this.cb.onClose();
          })
          .finally(() => {
            this.travelingHall = false;
            this.render();
          });
        return;
      }

      if (target.closest("[data-guild-honor]")) {
        const prevLv = this.state.guild?.level ?? 1;
        const res = this.state.contributeHonor(95);
        if (res.ok && this.state.guild) {
          const leveled = this.state.guild.level > prevLv;
          this.setFeedback(
            leveled
              ? `Guild leveled up to Lv.${this.state.guild.level}! +2 Guild SP unlocked.`
              : `Contributed Honor EXP to <${this.state.guild.name}>!`
          );
        }
        return;
      }

      if (target.closest("[data-guild-save-notice]")) {
        const inp = this.mount.querySelector<HTMLInputElement>("#g-notice-input");
        const res = this.state.updateNotice(inp?.value ?? "");
        this.setFeedback(res.ok ? "Guild Notice updated." : res.error ?? "Failed.", !res.ok);
        return;
      }

      if (target.closest("[data-guild-leave]")) {
        const gname = this.state.guild?.name ?? "";
        const res = this.state.leaveOrDisbandGuild();
        if (res.ok) {
          this.cb.onLog(`[GUILD] Left guild <${gname}>.`);
          this.setFeedback(`Left <${gname}>.`);
        }
        return;
      }

      if (target.closest("[data-guild-invite]")) {
        const inp = this.mount.querySelector<HTMLInputElement>("#g-invite-input");
        const res = this.state.inviteMember(inp?.value ?? "");
        if (res.ok) {
          if (inp) inp.value = "";
          this.setFeedback("Invited new member to guild roster!");
        } else {
          this.setFeedback(res.error ?? "Invite failed.", true);
        }
        return;
      }

      const promoBtn = target.closest<HTMLButtonElement>("[data-guild-promote]");
      if (promoBtn?.dataset.guildPromote) {
        const res = this.state.changeMemberGrade(promoBtn.dataset.guildPromote, -1);
        this.setFeedback(res.ok ? "Member promoted." : res.error ?? "Failed.", !res.ok);
        return;
      }

      const demoBtn = target.closest<HTMLButtonElement>("[data-guild-demote]");
      if (demoBtn?.dataset.guildDemote) {
        const res = this.state.changeMemberGrade(demoBtn.dataset.guildDemote, 1);
        this.setFeedback(res.ok ? "Member demoted." : res.error ?? "Failed.", !res.ok);
        return;
      }

      const kickBtn = target.closest<HTMLButtonElement>("[data-guild-kick]");
      if (kickBtn?.dataset.guildKick) {
        const res = this.state.kickMember(kickBtn.dataset.guildKick);
        this.setFeedback(res.ok ? "Member removed from guild." : res.error ?? "Failed.", !res.ok);
        return;
      }

      const skillBtn = target.closest<HTMLButtonElement>("[data-guild-skill]");
      if (skillBtn?.dataset.guildSkill) {
        const res = this.state.upgradeSkill(skillBtn.dataset.guildSkill);
        this.setFeedback(res.ok ? "Guild Skill upgraded!" : res.error ?? "Upgrade failed.", !res.ok);
        return;
      }

      if (target.closest("[data-guild-skill-reset]")) {
        const res = this.state.resetSkills();
        this.setFeedback(res.ok ? "Guild Skills reset — SP refunded." : res.error ?? "Failed.", !res.ok);
        return;
      }

      const joinAdBtn = target.closest<HTMLButtonElement>("[data-guild-join-ad]");
      if (joinAdBtn?.dataset.guildJoinAd) {
        const res = this.state.joinBoardGuild(joinAdBtn.dataset.guildJoinAd);
        if (res.ok) {
          this.cb.onLog(`[GUILD] Joined <${this.state.guild?.name}>!`);
          this.setFeedback(`Joined <${this.state.guild?.name}>!`);
        } else {
          this.setFeedback(res.error ?? "Failed to join.", true);
        }
        return;
      }

      if (target.closest("[data-guild-post-ad]")) {
        const inp = this.mount.querySelector<HTMLInputElement>("#g-ad-tagline");
        const res = this.state.postBoardAd(inp?.value ?? "");
        this.setFeedback(res.ok ? "Posted recruitment ad on Sanctuary Board!" : res.error ?? "Failed.", !res.ok);
        return;
      }

      if (target.closest("[data-guild-chat-send]")) {
        this.sendChatFromInput();
      }
    });

    this.mount.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement)?.id === "g-chat-input") {
        e.preventDefault();
        this.sendChatFromInput();
      }
    });
  }

  private sendChatFromInput(): void {
    const inp = this.mount.querySelector<HTMLInputElement>("#g-chat-input");
    const txt = inp?.value ?? "";
    const res = this.state.postGuildChat(txt);
    if (res.ok) {
      if (inp) inp.value = "";
      const me = this.state.getPlayerMember();
      this.cb.onGuildChatMessage(me?.nickname ?? "Guild", txt.trim());
      this.render();
    }
  }

  public render(): void {
    const g = this.state.guild;
    const tab = this.state.activeTab;

    const tabs: Array<{ id: GuildTabId; label: string }> = [
      { id: "overview", label: "🏰 Overview & Hall" },
      { id: "members", label: `👥 Members${g ? ` (${g.members.length})` : ""}` },
      { id: "skills", label: "✨ Guild Skills" },
      { id: "board", label: "📋 Guild Board" },
      { id: "chat", label: "💬 Guild Chat" },
    ];

    const tabsHtml = tabs
      .map(
        (t) =>
          `<button type="button" class="wm-tab${tab === t.id ? " active" : ""}" data-guild-tab="${t.id}">${t.label}</button>`
      )
      .join("");

    const feedbackHtml = this.feedback
      ? `<div class="g-feedback${this.feedbackErr ? " is-err" : ""}">${escapeHtml(this.feedback)}</div>`
      : "";

    let bodyHtml = "";

    if (tab === "board") {
      const ads = this.state.getFilteredBoardAds();
      bodyHtml = `
        ${
          g && this.state.canManageGuild()
            ? `<div class="g-inline-bar">
                <input id="g-ad-tagline" class="g-input" maxlength="120" placeholder="Recruitment tagline for <${escapeHtml(g.name)}>..." />
                <button type="button" class="wm-travel-btn g-btn" data-guild-post-ad="1">Post Guild Ad</button>
              </div>`
            : ""
        }
        <div class="g-board-list">
          ${ads
            .map(
              (ad) => `<div class="g-board-card${ad.isPlayerGuild ? " is-mine" : ""}">
                <div class="g-board-emblem">${ad.emblem}</div>
                <div class="g-board-info">
                  <div class="g-board-name">${escapeHtml(sanitizeBrandText(ad.guildName))} <span class="g-lv-pill">Lv.${ad.level}</span></div>
                  <div class="g-board-meta">Master: ${escapeHtml(sanitizeBrandText(ad.masterName))} · ${ad.memberCount}/${ad.maxMembers} Members</div>
                  <div class="g-board-tag">${escapeHtml(sanitizeBrandText(ad.tagline))}</div>
                </div>
                ${
                  !g
                    ? `<button type="button" class="wm-travel-btn g-btn" data-guild-join-ad="${escapeHtml(ad.id)}">Join</button>`
                    : ad.isPlayerGuild
                      ? `<span class="g-badge-mine">Your Guild</span>`
                      : ""
                }
              </div>`
            )
            .join("")}
        </div>
      `;
    } else if (!g) {
      const emblemsHtml = GUILD_EMBLEMS.map(
        (em, idx) =>
          `<button type="button" class="g-emblem-btn${idx === this.selectedEmblemIdx ? " active" : ""}" data-guild-emblem="${idx}" title="${escapeHtml(sanitizeBrandText(em.label))}">${em.icon}</button>`
      ).join("");

      bodyHtml = `
        <div class="g-create-panel">
          <div class="g-create-hero">
            <h3>Found Your Celestial Vanguard</h3>
            <p>Unlock the 3D <b>Astral Sanctuary</b>, 6 passive Guild Skills, rank management, and private story gatherings.</p>
          </div>
          <div class="g-emblem-row">${emblemsHtml}</div>
          <div class="g-form-stack">
            <input id="g-create-name" class="g-input" maxlength="16" placeholder="Guild Name (2–16 chars, e.g. HeavensKnights)" />
            <input id="g-create-notice" class="g-input" maxlength="140" placeholder="Guild Notice / Motto (optional)" />
            <div class="g-btn-row">
              <button type="button" class="wm-travel-btn g-btn" data-guild-create="1">🏰 Found Guild</button>
              <button type="button" class="wm-route-btn" data-guild-tab="board">Browse Guild Board →</button>
              <button type="button" class="wm-route-btn" data-guild-hall-enter="1" ${this.travelingHall ? "disabled" : ""}>
                ${this.travelingHall ? "Warping..." : "🚪 Visit Astral Sanctuary"}
              </button>
            </div>
          </div>
        </div>
      `;
    } else if (tab === "overview") {
      const prog = computeGuildLevelFromExp(g.honorExp);
      bodyHtml = `
        <div class="g-overview-head">
          <div class="g-emblem-lg" style="border-color:${escapeHtml(g.accentColor)};">${g.emblem}</div>
          <div class="g-overview-meta">
            <div class="g-title-row">
              <span class="g-name">${escapeHtml(sanitizeBrandText(g.name))}</span>
              <span class="g-lv-pill">Guild Lv.${g.level}</span>
              <span class="g-sp-pill">SP: ${this.state.getAvailableSkillPoints()}</span>
            </div>
            <div class="g-exp-track"><i style="width:${prog.progressPct}%;"></i></div>
            <div class="g-exp-sub">Honor EXP: ${g.honorExp.toLocaleString()} (${prog.curLevelExp}/${prog.nextLevelExp} to next level · ${prog.progressPct}%)</div>
          </div>
        </div>
        <div class="g-hall-banner">
          <div>
            <div class="g-hall-title">Astral Sanctuary (3D Gathering Square)</div>
            <div class="g-hall-sub">Walkable 3D plaza with Ariel, Camilla, Luriel &amp; Sanctuary Bulletin Board.</div>
          </div>
          ${
            this.state.inGuildHall
              ? `<button type="button" class="wm-route-btn" data-guild-hall-leave="1" ${this.travelingHall ? "disabled" : ""}>${this.travelingHall ? "Returning..." : "← Return to Town"}</button>`
              : `<button type="button" class="wm-travel-btn g-btn" data-guild-hall-enter="1" ${this.travelingHall ? "disabled" : ""}>${this.travelingHall ? "Warping..." : "🏰 Enter Sanctuary"}</button>`
          }
        </div>
        <div class="g-notice-box">
          <div class="g-sec-lbl">GUILD NOTICE</div>
          ${
            this.state.canManageGuild()
              ? `<div class="g-inline-bar">
                  <input id="g-notice-input" class="g-input" maxlength="140" value="${escapeHtml(sanitizeBrandText(g.notice))}" />
                  <button type="button" class="wm-route-btn" data-guild-save-notice="1">Save</button>
                </div>`
              : `<div class="g-notice-text">${escapeHtml(sanitizeBrandText(g.notice))}</div>`
          }
        </div>
        <div class="g-btn-row">
          <button type="button" class="wm-travel-btn g-btn" data-guild-honor="1">⭐ Contribute Honor (+95 EXP)</button>
          <button type="button" class="wm-route-btn g-btn-danger" data-guild-leave="1">${this.state.getPlayerMember()?.grade === "GUG_MASTER" ? "Disband Guild" : "Leave Guild"}</button>
        </div>
      `;
    } else if (tab === "members") {
      bodyHtml = `
        ${
          this.state.canManageGuild()
            ? `<div class="g-inline-bar">
                <input id="g-invite-input" class="g-input" maxlength="12" placeholder="Invite hero nickname..." />
                <button type="button" class="wm-travel-btn g-btn" data-guild-invite="1">+ Invite</button>
              </div>`
            : ""
        }
        <div class="g-member-list">
          ${g.members
            .map(
              (m) => `<div class="g-member-row${m.isPlayer ? " is-me" : ""}">
                <span class="g-dot${m.online ? " on" : ""}"></span>
                <div class="g-mem-info">
                  <div class="g-mem-name">${escapeHtml(sanitizeBrandText(m.nickname))} <span class="g-grade-pill">${escapeHtml(GUILD_GRADE_LABELS[m.grade])}</span></div>
                  <div class="g-mem-sub">Lv.${m.level} ${escapeHtml(getClassDisplayName(m.classTitle))} · ${m.honorPoints.toLocaleString()} Honor · "${escapeHtml(sanitizeBrandText(m.message))}"</div>
                </div>
                ${
                  this.state.canManageGuild() && !m.isPlayer && m.grade !== "GUG_MASTER"
                    ? `<div class="g-mem-actions">
                        <button type="button" class="wm-route-btn" data-guild-promote="${escapeHtml(m.id)}" title="Promote">▲</button>
                        <button type="button" class="wm-route-btn" data-guild-demote="${escapeHtml(m.id)}" title="Demote">▼</button>
                        <button type="button" class="wm-route-btn g-btn-danger" data-guild-kick="${escapeHtml(m.id)}" title="Kick">✕</button>
                      </div>`
                    : ""
                }
              </div>`
            )
            .join("")}
        </div>
      `;
    } else if (tab === "skills") {
      const avail = this.state.getAvailableSkillPoints();
      bodyHtml = `
        <div class="g-skill-bar">
          <span>Available Guild SP: <b>${avail}</b> / ${this.state.getTotalSkillPoints()}</span>
          ${this.state.canManageGuild() ? `<button type="button" class="wm-route-btn" data-guild-skill-reset="1">↺ Reset SP</button>` : ""}
        </div>
        <div class="g-skill-grid">
          ${GUILD_SKILLS.map((sk) => {
            const cur = g.skillLevels[sk.id] ?? 0;
            const locked = g.level < sk.requiredGuildLevel;
            return `<div class="g-skill-card${locked ? " is-locked" : ""}">
              <div class="g-sk-head">
                <span class="g-sk-ico">${sk.icon}</span>
                <div>
                  <div class="g-sk-name">${escapeHtml(sanitizeBrandText(sk.name))}</div>
                  <div class="g-sk-lv">Lv.${cur} / ${sk.maxLevel} · ${escapeHtml(sk.bonusPerLevel)}</div>
                </div>
              </div>
              <div class="g-sk-desc">${escapeHtml(sanitizeBrandText(sk.description))}</div>
              <button type="button" class="wm-travel-btn g-btn" data-guild-skill="${escapeHtml(sk.id)}" ${locked || cur >= sk.maxLevel || avail < 1 || !this.state.canManageGuild() ? "disabled" : ""}>
                ${locked ? `Req. Guild Lv.${sk.requiredGuildLevel}` : cur >= sk.maxLevel ? "MAXED" : "+ Upgrade (1 SP)"}
              </button>
            </div>`;
          }).join("")}
        </div>
      `;
    } else if (tab === "chat") {
      bodyHtml = `
        <div class="g-chat-feed">
          ${g.chat
            .map(
              (c) => `<div class="g-chat-line">
                <span class="g-grade-pill">${escapeHtml(GUILD_GRADE_LABELS[c.grade])}</span>
                <b>${escapeHtml(sanitizeBrandText(c.sender))}:</b> ${escapeHtml(sanitizeBrandText(c.text))}
              </div>`
            )
            .join("")}
        </div>
        <div class="g-inline-bar">
          <input id="g-chat-input" class="g-input" maxlength="160" placeholder="Send message to <${escapeHtml(g.name)}>..." />
          <button type="button" class="wm-travel-btn g-btn" data-guild-chat-send="1">Send</button>
        </div>
      `;
    }

    this.mount.innerHTML = `
      <div class="wm-tabs" role="tablist" aria-label="Guild Sections">${tabsHtml}</div>
      ${feedbackHtml}
      <div class="g-body">${bodyHtml}</div>
    `;
  }
}
