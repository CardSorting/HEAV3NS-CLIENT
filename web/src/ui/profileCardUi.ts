/**
 * Custom Celestial Astral Profile Card Modal Controller (`profileCardUi.ts`).
 *
 * Lets players customize and preview their collectible HEAV3NS social card
 * (painted banner, R/SR/SSR frame tier, original title crest, mood tag, bio,
 * active hero portrait, favorite companion, and portable Lookbook share code).
 */
import { getHeroDisplayIdentity, getHeroPortraitUrl } from "../branding/brandIdentity.ts";
import {
  deleteLookbookEntry,
  loadSavedLookbooks,
  type SavedLookbookEntry,
} from "../cashshop/lookbookCodes.ts";
import { getDailyStyleMuse } from "../cashshop/dailyStyleMuse.ts";
import { ALL_PASSPORT_REALM_SLUGS, ExplorerPassport } from "../worlds/explorerPassport.ts";
import { getWorldDisplayIdentity } from "../branding/brandIdentity.ts";
import {
  PROFILE_BANNERS,
  PROFILE_MOOD_TAGS,
  PROFILE_TITLES,
  ProfileCardState,
  type ProfileCardTier,
} from "../profile/profileCardState.ts";

export interface ProfileCardCallbacks {
  getHeroId: () => string;
  getZoneDisplayName: () => string;
  getActiveCompanionName: () => string;
  getPassport?: () => ExplorerPassport;
  onExportCurrentLookbook?: (customTitle?: string) => string | null;
  onImportLookbookCode?: (code: string) => { ok: boolean; message: string };
  onClickSfx?: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const LORE_DISPATCHES = Object.freeze([
  {
    id: "vanguard",
    tag: "VANGUARD",
    title: "Celestial Vanguard",
    image: "/banners/adboard_a03.webp",
    body: "Knights of the Astrolabe gather at the Astral Sanctuary to safeguard the skyways linking every realm of Astralyn.",
  },
  {
    id: "festival",
    tag: "FESTIVAL",
    title: "Starlight Lantern Festival",
    image: "/banners/adboard_rest.webp",
    body: "At dusk, golden lanterns drift above the tranquil canals and rest havens—a quiet promise that every traveler finds home.",
  },
  {
    id: "skyways",
    tag: "ASTRALYN",
    title: "The Floating Sanctums",
    image: "/splash/splash-keyart-sky.webp",
    body: "From Sylphwood Haven to Aetheria Citadel and Mirage Oasis, ancient astrolabe gates weave seventeen realms into one endless sky.",
  },
]);

export class ProfileCardController {
  public readonly state = new ProfileCardState();
  private readonly winEl: HTMLElement;
  private readonly cb: ProfileCardCallbacks;
  private openFlag = false;
  private loreIdx = 0;

  constructor(cb: ProfileCardCallbacks) {
    this.cb = cb;
    const existing = document.getElementById("win-profile");
    this.winEl = existing ?? document.createElement("div");
    this.winEl.id = "win-profile";
    this.winEl.className = "el-window h3-profile-window";
    this.winEl.setAttribute("role", "dialog");
    this.winEl.setAttribute("aria-label", "Astral Profile Card");
    if (!existing) document.body.appendChild(this.winEl);
    this.render();
  }

  public isOpen(): boolean {
    return this.openFlag;
  }

  public open(): void {
    this.openFlag = true;
    this.winEl.classList.add("open");
    this.winEl.classList.remove("is-closing");
    this.render();
  }

  public close(): void {
    this.openFlag = false;
    this.winEl.classList.remove("open");
  }

  public toggle(): void {
    if (this.openFlag) this.close();
    else this.open();
  }

  public render(): void {
    const data = this.state.getData();
    const banner = this.state.getBannerSpec();
    const heroId = this.cb.getHeroId();
    const heroInfo = getHeroDisplayIdentity(heroId);
    const portraitUrl = getHeroPortraitUrl(heroId);
    const compName = data.favoriteCompanionName || this.cb.getActiveCompanionName() || "None Selected";
    const savedLooks: SavedLookbookEntry[] = loadSavedLookbooks();
    const muse = getDailyStyleMuse();
    const passport = this.cb.getPassport?.() ?? new ExplorerPassport(false);
    const pSum = passport.getSummary();
    const dispatch = LORE_DISPATCHES[this.loreIdx % LORE_DISPATCHES.length];

    this.winEl.innerHTML = `
      <div class="el-win-head">
        <span>✦ Astral Card · Profile &amp; Lookbook</span>
        <button type="button" class="el-win-close" data-pc-close aria-label="Close">✕</button>
      </div>
      <div class="h3-pc-body">
        <div class="h3-pc-preview tier-${data.frameTier}" style="background-image: linear-gradient(180deg, rgba(6,11,24,0.28) 0%, rgba(6,11,24,0.88) 100%), url('${banner.url}');">
          <div class="h3-pc-top-row">
            <span class="h3-pc-tier-badge">${data.frameTier.toUpperCase()}</span>
            <span class="h3-pc-mood-pill">${escapeHtml(data.moodTag)}</span>
          </div>
          <div class="h3-pc-hero-row">
            <div class="h3-pc-portrait-wrap">
              <img src="${portraitUrl}" alt="${escapeHtml(heroInfo?.callname ?? heroId)}" onerror="this.style.opacity='0'" />
            </div>
            <div class="h3-pc-meta">
              <div class="h3-pc-name">${escapeHtml(data.displayName)}</div>
              <div class="h3-pc-crest">✦ ${escapeHtml(data.titleCrest)}</div>
              <div class="h3-pc-sub">${escapeHtml(heroInfo?.epithet ?? "Sanctuary Vanguard")} · ${escapeHtml(this.cb.getZoneDisplayName())}</div>
            </div>
          </div>
          <p class="h3-pc-bio">${escapeHtml(data.bio || "Exploring Astralyn...")}</p>
          <div class="h3-pc-foot">
            <span>🐾 ${escapeHtml(compName)}</span>
            <span>✦ HEAV3NS</span>
          </div>
        </div>

        <div class="h3-pc-editor">
          <div class="h3-pc-field-grid">
            <label class="h3-pc-field"><span>Display Name</span><input data-pc-name maxlength="24" value="${escapeHtml(data.displayName)}" /></label>
            <label class="h3-pc-field"><span>Title Crest</span>
              <select data-pc-title>${PROFILE_TITLES.map((t) => `<option value="${escapeHtml(t)}" ${t === data.titleCrest ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}</select>
            </label>
            <label class="h3-pc-field"><span>Mood Tag</span>
              <select data-pc-mood>${PROFILE_MOOD_TAGS.map((m) => `<option value="${escapeHtml(m)}" ${m === data.moodTag ? "selected" : ""}>${escapeHtml(m)}</option>`).join("")}</select>
            </label>
            <label class="h3-pc-field"><span>Frame Tier</span>
              <select data-pc-tier>
                <option value="ssr" ${data.frameTier === "ssr" ? "selected" : ""}>SSR Celestial Gold</option>
                <option value="sr" ${data.frameTier === "sr" ? "selected" : ""}>SR Astral Violet</option>
                <option value="r" ${data.frameTier === "r" ? "selected" : ""}>R Sapphire</option>
              </select>
            </label>
          </div>
          <label class="h3-pc-field"><span>Bio</span><input data-pc-bio maxlength="120" value="${escapeHtml(data.bio)}" /></label>
          <div class="h3-pc-banners">
            ${PROFILE_BANNERS.map(
              (b) => `<button type="button" class="h3-pc-banner-btn ${b.id === data.bannerId ? "is-active" : ""}" data-pc-banner="${b.id}" title="${escapeHtml(b.label)}" style="background-image:url('${b.url}')"><span>${escapeHtml(b.label)}</span></button>`
            ).join("")}
          </div>

          <div class="h3-muse-card">
            <div class="h3-muse-head">
              <div>
                <div class="h3-muse-kicker">✦ DAILY STYLE MUSE · ${escapeHtml(muse.dateKey)}</div>
                <div class="h3-muse-title">${escapeHtml(muse.title)} <span class="h3-muse-tag">${escapeHtml(muse.accentTag)}</span></div>
              </div>
              <button type="button" class="wm-route-btn" data-pc-stamp-muse>✦ Stamp Look</button>
            </div>
            <div class="h3-muse-brief">${escapeHtml(muse.brief)}</div>
            <div class="h3-muse-swatches" aria-hidden="true">
              ${muse.palette.map((hex) => `<i style="background:${hex};"></i>`).join("")}
            </div>
          </div>

          <div class="h3-passport-box">
            <div class="h3-passport-head">
              <span>🧭 Astralyn Realm Passport</span>
              <b>${pSum.visited} / ${pSum.total} (${pSum.pct}%)</b>
            </div>
            <div class="h3-passport-grid">
              ${ALL_PASSPORT_REALM_SLUGS.map((slug) => {
                const info = getWorldDisplayIdentity(slug);
                const seen = passport.hasVisited(slug);
                return `<span class="h3-pp-stamp${seen ? " is-stamped" : ""}" title="${escapeHtml(info?.displayName ?? slug)}${seen ? " · Visited" : " · Undiscovered"}">${seen ? "✦" : "·"}</span>`;
              }).join("")}
            </div>
          </div>

          <div class="h3-lore-box">
            <div class="h3-lore-head">
              <span>📜 Astralyn Lore Dispatches</span>
              <div class="h3-lore-tabs">
                ${LORE_DISPATCHES.map(
                  (d, idx) =>
                    `<button type="button" class="h3-lore-tab${idx === this.loreIdx ? " is-active" : ""}" data-pc-lore="${idx}">${escapeHtml(d.tag)}</button>`
                ).join("")}
              </div>
            </div>
            <div class="h3-lore-card">
              <img class="h3-lore-art" src="${dispatch.image}" alt="${escapeHtml(dispatch.title)}" loading="lazy" decoding="async" />
              <div class="h3-lore-copy">
                <b>${escapeHtml(dispatch.title)}</b>
                <p>${escapeHtml(dispatch.body)}</p>
              </div>
            </div>
          </div>

          <div class="h3-pc-lookbook-box">
            <div class="h3-pc-lb-head">
              <span>👗 Lookbook Share Codes</span>
              <button type="button" class="wm-route-btn" data-pc-export-look>✦ Save &amp; Copy Current Look</button>
            </div>
            <div class="h3-pc-lb-import">
              <input data-pc-look-inp placeholder="Paste H3LOOK1... code" aria-label="Lookbook Share Code" />
              <button type="button" class="wm-route-btn" data-pc-import-look>Apply</button>
            </div>
            <div class="h3-pc-lb-toast" data-pc-toast hidden></div>
            <div class="h3-pc-lb-list">
              ${
                savedLooks.length === 0
                  ? `<div class="h3-pc-lb-empty">No saved lookbooks yet — style an outfit in the Celestial Atelier and tap Save!</div>`
                  : savedLooks
                      .map(
                        (e) => `<div class="h3-pc-lb-item">
                          <span class="h3-pc-lb-title">${escapeHtml(e.title)}</span>
                          <button type="button" class="wm-route-btn" data-pc-apply-saved="${escapeHtml(e.code)}">Apply</button>
                          <button type="button" class="wm-route-btn g-btn-danger" data-pc-del-saved="${escapeHtml(e.id)}">✕</button>
                        </div>`
                      )
                      .join("")
              }
            </div>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.winEl.querySelector("[data-pc-close]")?.addEventListener("click", () => {
      this.cb.onClickSfx?.();
      this.close();
    });
    this.winEl.querySelector<HTMLInputElement>("[data-pc-name]")?.addEventListener("change", (e) => {
      this.state.update({ displayName: (e.target as HTMLInputElement).value });
      this.render();
    });
    this.winEl.querySelector<HTMLSelectElement>("[data-pc-title]")?.addEventListener("change", (e) => {
      this.state.update({ titleCrest: (e.target as HTMLSelectElement).value });
      this.cb.onClickSfx?.();
      this.render();
    });
    this.winEl.querySelector<HTMLSelectElement>("[data-pc-mood]")?.addEventListener("change", (e) => {
      this.state.update({ moodTag: (e.target as HTMLSelectElement).value });
      this.cb.onClickSfx?.();
      this.render();
    });
    this.winEl.querySelector<HTMLSelectElement>("[data-pc-tier]")?.addEventListener("change", (e) => {
      this.state.update({ frameTier: (e.target as HTMLSelectElement).value as ProfileCardTier });
      this.cb.onClickSfx?.();
      this.render();
    });
    this.winEl.querySelector<HTMLInputElement>("[data-pc-bio]")?.addEventListener("change", (e) => {
      this.state.update({ bio: (e.target as HTMLInputElement).value });
      this.render();
    });
    this.winEl.querySelectorAll<HTMLButtonElement>("[data-pc-banner]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!btn.dataset.pcBanner) return;
        this.state.update({ bannerId: btn.dataset.pcBanner });
        this.cb.onClickSfx?.();
        this.render();
      });
    });
    this.winEl.querySelectorAll<HTMLButtonElement>("[data-pc-lore]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextIdx = Number(btn.dataset.pcLore ?? 0);
        if (Number.isFinite(nextIdx)) {
          this.loreIdx = ((nextIdx % LORE_DISPATCHES.length) + LORE_DISPATCHES.length) % LORE_DISPATCHES.length;
          this.cb.onClickSfx?.();
          this.render();
        }
      });
    });
    this.winEl.querySelector("[data-pc-stamp-muse]")?.addEventListener("click", () => {
      const muse = getDailyStyleMuse();
      const code = this.cb.onExportCurrentLookbook?.(`${muse.title} (${muse.dateKey.slice(5)})`);
      if (!code) {
        this.toast("Style an outfit in Celestial Atelier first to stamp today's Muse!");
        return;
      }
      this.state.update({ pinnedLookCode: code });
      this.cb.onClickSfx?.();
      this.render();
      this.toast(`✦ Stamped "${muse.title}" to your Lookbook!`);
    });
    this.winEl.querySelector("[data-pc-export-look]")?.addEventListener("click", () => {
      const code = this.cb.onExportCurrentLookbook?.();
      if (!code) {
        this.toast("Style an outfit first to generate a Lookbook code.");
        return;
      }
      this.state.update({ pinnedLookCode: code });
      this.cb.onClickSfx?.();
      this.render();
      const inp = this.winEl.querySelector<HTMLInputElement>("[data-pc-look-inp]");
      if (inp) inp.value = code;
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).then(
          () => this.toast("✦ Saved & copied H3LOOK1 code!"),
          () => this.toast("✦ Saved! Code placed in box to copy.")
        );
      } else {
        this.toast("✦ Saved! Code placed in box to copy.");
      }
    });
    this.winEl.querySelector("[data-pc-import-look]")?.addEventListener("click", () => {
      const inp = this.winEl.querySelector<HTMLInputElement>("[data-pc-look-inp]");
      const code = inp?.value.trim() ?? "";
      if (!code) return;
      const res = this.cb.onImportLookbookCode?.(code) ?? { ok: false, message: "Atelier not ready." };
      this.cb.onClickSfx?.();
      this.toast(res.message);
    });
    this.winEl.querySelectorAll<HTMLButtonElement>("[data-pc-apply-saved]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.pcApplySaved ?? "";
        const res = this.cb.onImportLookbookCode?.(code) ?? { ok: false, message: "Atelier not ready." };
        this.cb.onClickSfx?.();
        this.toast(res.message);
      });
    });
    this.winEl.querySelectorAll<HTMLButtonElement>("[data-pc-del-saved]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!btn.dataset.pcDelSaved) return;
        deleteLookbookEntry(btn.dataset.pcDelSaved);
        this.cb.onClickSfx?.();
        this.render();
      });
    });
  }

  private toast(msg: string): void {
    const el = this.winEl.querySelector<HTMLElement>("[data-pc-toast]");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    setTimeout(() => {
      if (el) el.hidden = true;
    }, 2600);
  }
}
