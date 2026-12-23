/**
 * Slim Flagship Gacha & 3D Dress-Up Boutique UI Controller (`CashShopController`).
 *
 * Composes `CashShopItemFactory`, `CashShopState`, and `renderCashShopDom`,
 * driving the Live 3D Fashion Studio (multi-slot mix-and-match, vertical Paperdoll slots,
 * 360° turntable spin, Zoom, 🔥 Awaken Hyper-Mesh preview, 🎭 Pose preview, 🎲 Style Me!)
 * and delivering purchased outfits straight into the live Bag & 3D rig.
 */
import { createDefaultCashShopFactory } from "../cashshop/cashShopFactory";
import { encodeLookbookCode, type LookbookRecipe } from "../cashshop/lookbookCodes";
import { renderCashShopDom, type CashShopUiState } from "../cashshop/cashShopRenderer";
import { CashShopState } from "../cashshop/cashShopState";
import type {
  FashionColorMood,
  FashionStyleIndex,
  FashionStyleModeId,
  FashionThemeId,
  SpicyFocusLane,
  SpicyHeatLevel,
} from "../cashshop/styling/types";
import type {
  CashShopDeliveredBagItem,
  CashShopManifest,
  CashShopRemasterManifest,
} from "../cashshop/types";
import type { AccessorySlotId, EquipSlotId, InventoryItem } from "../inventory/types";

export interface CashShopCallbacks {
  onDeliverToBag: (items: CashShopDeliveredBagItem[]) => void;
  onBuyAndEquip?: (items: CashShopDeliveredBagItem[]) => {
    addedCount: number;
    equippedCount: number;
    skippedReasons: string[];
  };
  onPreview3d?: (preview: Partial<Record<EquipSlotId, InventoryItem>> | null) => void;
  onSpinRunway?: (deltaRad: number) => void;
  onCameraZoom?: (zoom: "full" | "closeup") => void;
  onAwakenPreview?: (awakened: boolean) => void;
  onPosePreview?: (pose: "idle" | "action") => void;
  onOpenPosePicker?: () => void;
  onClosePosePicker?: () => void;
  onResetCamera?: () => void;
  onLog: (msg: string) => void;
  onOpenBag: () => void;
  onClose: () => void;
  onRequestTopUp?: () => boolean;
  isCompanionOwned?: (kind: "pet" | "mount", id: string) => boolean;
  onOpenCompanions?: (tab: "pets" | "mounts") => void;
}

export class CashShopController {
  private readonly mountEl: HTMLElement;
  private readonly cb: CashShopCallbacks;
  private state: CashShopState | null = null;
  private loadPromise: Promise<CashShopManifest> | null = null;
  private loadedManifest: CashShopManifest | null = null;
  private loadedRemasterManifest: CashShopRemasterManifest | null = null;
  private pendingHeroId = "elsword";
  private ui: CashShopUiState = {
    detailSheetOpen: false,
    heroPickerOpen: false,
    mobileToolsOpen: false,
    studioMenuOpen: false,
    paperdollOpen: false,
    accRailOpen: false,
    bannerIndex: 0,
    buyQty: 1,
    giftRecipient: "",
    toastMessage: "",
    toastKind: "info",
    cameraZoom: "full",
    awakenedPreview: false,
    posePreview: "idle",
    compareBaseLook: false,
  };

  constructor(mountEl: HTMLElement, cb: CashShopCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
  }

  public isLoaded(): boolean {
    return this.state !== null;
  }

  public getWalletBalance(): number {
    return this.state?.balance ?? 0;
  }

  public setWalletBalance(nextKc: number): void {
    if (!this.state) return;
    this.state.setBalance(nextKc);
    this.render();
  }

  public getManifest(): CashShopManifest | null {
    return this.loadedManifest;
  }

  public getRemasterManifest(): CashShopRemasterManifest | null {
    return this.loadedRemasterManifest;
  }

  async ensureLoaded(baseUrl = "/staging/assets"): Promise<CashShopManifest> {
    return this.load(baseUrl);
  }

  async load(baseUrl = "/staging/assets"): Promise<CashShopManifest> {
    if (this.loadedManifest && this.state) {
      return this.loadedManifest;
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }
    if (!this.state) {
      this.mountEl.innerHTML =
        `<div class="el-lazy-loading"><span class="el-lazy-spinner" aria-hidden="true"></span><span>Loading Celestial Atelier…</span></div>`;
    }
    this.loadPromise = (async () => {
      try {
        const [resp, styleResp, remasterResp] = await Promise.all([
          fetch(`${baseUrl}/cashshop_manifest.json`),
          fetch(`${baseUrl}/fashion_style_index.json`).catch(() => null),
          fetch(`${baseUrl}/cashshop_remaster_manifest.json`).catch(() => null),
        ]);
        if (!resp.ok) {
          throw new Error(`Failed to fetch cashshop_manifest.json (${resp.status})`);
        }
        const manifest = (await resp.json()) as CashShopManifest;
        let styleIndex: FashionStyleIndex | null = null;
        if (styleResp && styleResp.ok) {
          try {
            styleIndex = (await styleResp.json()) as FashionStyleIndex;
          } catch {
            styleIndex = null;
          }
        }
        let remasterManifest: CashShopRemasterManifest | null = null;
        if (remasterResp && remasterResp.ok) {
          try {
            remasterManifest = (await remasterResp.json()) as CashShopRemasterManifest;
          } catch {
            remasterManifest = null;
          }
        }
        const factory = createDefaultCashShopFactory();
        this.state = new CashShopState(manifest, factory, baseUrl, styleIndex);
        if (remasterManifest) {
          this.state.applyRemasterManifest(remasterManifest);
        }
        this.state.setActiveHero(this.pendingHeroId);
        this.loadedManifest = manifest;
        this.loadedRemasterManifest = remasterManifest;
        this.render();
        return manifest;
      } catch (err) {
        this.loadPromise = null;
        throw err;
      }
    })();
    return this.loadPromise;
  }

  public setActiveHero(heroId: string): void {
    this.pendingHeroId = heroId;
    this.ui.bannerIndex = 0;
    this.ui.heroPickerOpen = false;
    this.clearPreview3d(false);
    if (this.state) {
      this.state.setActiveHero(heroId);
      this.render();
    }
  }

  public clearPreview3d(rerender = true): void {
    this.ui.cameraZoom = "full";
    this.ui.awakenedPreview = false;
    this.ui.posePreview = "idle";
    this.ui.compareBaseLook = false;
    this.ui.heroPickerOpen = false;
    this.ui.mobileToolsOpen = false;
    this.ui.studioMenuOpen = false;
    this.ui.paperdollOpen = false;
    this.cb.onAwakenPreview?.(false);
    this.cb.onPosePreview?.("idle");
    this.cb.onClosePosePicker?.();
    if (this.state) {
      const had = this.state.getFittingRoomSummary().slots.length > 0;
      this.state.clearFittingRoom();
      if (had) {
        this.cb.onPreview3d?.(null);
      }
      if (rerender) this.render();
    } else {
      this.cb.onPreview3d?.(null);
    }
  }

  public getState(): CashShopState | null {
    return this.state;
  }

  /** Deep-links the Item Mall straight to the Pets & Mounts pillar and highlights a specific companion. */
  public openToCompanion(kind: "pet" | "mount", companionId: string): void {
    const st = this.state;
    if (!st) return;
    const found = st.focusCompanionProduct(kind, companionId);
    this.ui.detailSheetOpen = false;
    this.ui.heroPickerOpen = false;
    this.ui.mobileToolsOpen = false;
    if (found) {
      this.flashToast(
        `${found.spec.name} · ${found.spec.salePrice.toLocaleString()} KC — tap Buy & Unlock!`,
        "info"
      );
    }
    this.render();
  }

  private flashToast(msg: string, kind: "ok" | "err" | "info"): void {
    this.ui.toastMessage = msg;
    this.ui.toastKind = kind;
  }

  public render(): void {
    const st = this.state;
    if (!st) return;

    renderCashShopDom(this.mountEl, st, this.ui, {
      onSelectHeroFilter: (filter) => {
        st.setHeroFilter(filter);
        this.ui.bannerIndex = 0;
        this.ui.buyQty = 1;
        this.ui.heroPickerOpen = false;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onToggleHeroPicker: (open) => {
        this.ui.heroPickerOpen = open;
        if (open) {
          this.ui.mobileToolsOpen = false;
          this.ui.studioMenuOpen = false;
        }
        this.render();
      },
      onToggleMobileTools: (open) => {
        this.ui.mobileToolsOpen = open;
        if (open) {
          this.ui.heroPickerOpen = false;
          this.ui.detailSheetOpen = false;
        }
        this.render();
      },
      onToggleStudioMenu: (open) => {
        this.ui.studioMenuOpen = open;
        if (open) {
          this.ui.paperdollOpen = false;
          this.ui.accRailOpen = false;
        }
        this.render();
      },
      onTogglePaperdoll: (open) => {
        this.ui.paperdollOpen = open;
        if (open) {
          this.ui.studioMenuOpen = false;
          this.ui.accRailOpen = false;
        }
        this.render();
      },
      onToggleAccRail: (open) => {
        this.ui.accRailOpen = open;
        if (open) {
          this.ui.studioMenuOpen = false;
          this.ui.paperdollOpen = false;
        }
        this.render();
      },
      onSelectPillar: (pillar) => {
        st.setBoutiquePillar(pillar);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onSelectShelf: (shelf) => {
        st.setBoutiqueShelf(shelf);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onSelectCompanionCategory: (cat) => {
        st.setCompanionCategoryFilter(cat);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      isCompanionOwned: (kind, id) => Boolean(this.cb.isCompanionOwned?.(kind, id)),
      onOpenCompanions: (tab) => {
        this.clearPreview3d(false);
        this.ui.detailSheetOpen = false;
        this.cb.onOpenCompanions?.(tab);
      },
      onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => {
        st.setAccessorySlotFilter(slot);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onJumpToAccessorySlot: (slot: AccessorySlotId) => {
        st.jumpToAccessorySlot(slot);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.ui.accRailOpen = false;
        this.render();
      },
      onClearFittingAccessories: () => {
        const summary = st.clearFittingAccessories();
        this.cb.onPreview3d?.(summary.overlay);
        this.flashToast("Cleared all equipped accessories in 3D Studio.", "info");
        this.render();
      },
      onSelectQuickFilter: (filter) => {
        st.setQuickFilter(filter);
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onToggleCompareLook: () => {
        this.ui.compareBaseLook = !this.ui.compareBaseLook;
        if (this.ui.compareBaseLook) {
          this.cb.onPreview3d?.(null);
          this.flashToast("Comparing Base Equipped Look — tap again to restore styled outfit.", "info");
        } else {
          this.cb.onPreview3d?.(st.getFittingRoomSummary().overlay);
          this.flashToast("Restored Styled Fitting Room Look.", "ok");
        }
        this.render();
      },
      onSelectBannerIndex: (idx) => {
        this.ui.bannerIndex = idx;
        this.render();
      },
      onSelectTab: (tab) => {
        st.setTab(tab);
        this.ui.buyQty = 1;
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onSelectSubCategory: (catNo) => {
        st.setSubCategory(catNo);
        this.render();
      },
      onPageChange: (page) => {
        st.setPage(page);
        this.render();
      },
      onSearch: (q) => {
        st.setSearchQuery(q);
        this.render();
      },
      onSort: (mode) => {
        st.sortMode = mode;
        st.page = 1;
        this.render();
      },
      onSetView: (view) => {
        st.viewMode = view;
        this.ui.detailSheetOpen = false;
        this.ui.heroPickerOpen = false;
        this.ui.mobileToolsOpen = false;
        this.render();
      },
      onTapProductCard: (productNo) => {
        st.selectedProductNo = productNo;
        this.ui.buyQty = 1;
        const item = st.getItem(productNo);
        if (item && item.handler.archetype === "summon") {
          const owned = Boolean(
            item.spec.companionKind &&
              item.spec.companionId &&
              this.cb.isCompanionOwned?.(item.spec.companionKind, item.spec.companionId)
          );
          this.flashToast(
            owned
              ? `${item.spec.name} is already in your Companions Gallery (U)!`
              : `${item.spec.name} · ${item.spec.salePrice.toLocaleString()} KC — tap Buy & Unlock!`,
            owned ? "ok" : "info"
          );
          this.render();
          return;
        }
        if (item && st.isItemCompatibleWithActiveHero(item) && item.spec.has3dMesh) {
          this.ui.compareBaseLook = false;
          const res = st.toggleFittingRoomProduct(productNo);
          if (res.ok) {
            this.cb.onPreview3d?.(res.summary.overlay);
            this.flashToast(
              res.action === "added"
                ? `Wearing ${item.spec.name} in 3D Studio!`
                : `Removed ${item.spec.name} from Fitting Room.`,
              res.action === "added" ? "ok" : "info"
            );
          }
        } else if (item && !st.isItemCompatibleWithActiveHero(item)) {
          this.flashToast(`Viewing ${item.spec.name} (switch hero in Lobby to try on in 3D).`, "info");
        }
        this.render();
      },
      onTryOnBanner: (productNo) => {
        st.selectedProductNo = productNo;
        const res = st.toggleFittingRoomProduct(productNo);
        const item = st.getItem(productNo);
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          this.flashToast(
            res.action === "added"
              ? `Wearing ${item?.spec.name ?? "Set"} in 3D Studio!`
              : `Removed ${item?.spec.name ?? "Set"} from Fitting Room.`,
            res.action === "added" ? "ok" : "info"
          );
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onStyleMe: () => {
        this.ui.compareBaseLook = false;
        const res = st.applyRandomStyleForActiveHero();
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `${res.plan.spicyMode ? "🌶️" : "✨"} ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (${res.plan.strategyLabel})`
            : `🎲 Styled with ${res.styledName}!`;
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onToggleSpicyMode: () => {
        const enabled = st.toggleSpicyMode();
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        if (enabled) {
          const res = st.applyRandomStyleForActiveHero();
          if (res.ok) {
            this.cb.onPreview3d?.(res.summary.overlay);
            const msg = res.plan
              ? `🌶️ Spicy ON — ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (Allure ${res.plan.score.spiceAvg})`
              : "🌶️ Spicy Mode ON!";
            this.flashToast(msg, "ok");
          } else {
            this.flashToast("🌶️ Spicy Mode ON!", "ok");
          }
        } else {
          this.flashToast("Spicy Mode OFF — restored classic runway styling.", "info");
        }
        this.render();
      },
      onSelectSpicyHeat: (heat: SpicyHeatLevel) => {
        st.setSpicyHeat(heat);
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        const res = st.applyRandomStyleForActiveHero(undefined, { spicyMode: true, spicyHeat: heat });
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `${heat === "scorching" ? "🔥" : "🌶️"} ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (Allure ${res.plan.score.spiceAvg})`
            : "🔥 Updated Spicy Heat!";
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onSelectSpicyLane: (lane: SpicyFocusLane) => {
        st.setSpicyLane(lane);
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        const res = st.applyRandomStyleForActiveHero(undefined, { spicyMode: true, spicyLane: lane });
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `🌶️ ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (Allure ${res.plan.score.spiceAvg})`
            : "🌶️ Styled Spicy Lane!";
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onSelectStyleMode: (mode: FashionStyleModeId) => {
        st.setStyleMode(mode);
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        const res = st.applyRandomStyleForActiveHero(undefined, { mode });
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `${res.plan.spicyMode ? "🌶️" : "✨"} ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (${res.plan.strategyLabel})`
            : `🎲 Styled with ${res.styledName}!`;
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onSelectStyleTheme: (theme: FashionThemeId | null) => {
        st.setStyleTheme(theme);
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        const res = st.applyRandomStyleForActiveHero();
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `✨ ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (${res.plan.themeLabel})`
            : `🎲 Styled with ${res.styledName}!`;
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onSelectColorMood: (mood: FashionColorMood) => {
        st.setColorMood(mood);
        this.ui.compareBaseLook = false;
        this.ui.studioMenuOpen = false;
        const res = st.applyRandomStyleForActiveHero();
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          const msg = res.plan
            ? `✨ ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match (${res.plan.harmonyLabel})`
            : `🎲 Styled with ${res.styledName}!`;
          this.flashToast(msg, "ok");
        }
        this.render();
      },
      onStepLookHistory: (delta: -1 | 1) => {
        this.ui.compareBaseLook = false;
        const res = st.stepLookHistory(delta);
        if (res.ok) {
          this.cb.onPreview3d?.(res.summary.overlay);
          if (res.plan) {
            this.flashToast(
              `${delta < 0 ? "◀ Restored" : "▶ Restored"} ${res.plan.lookTitle} · ${res.plan.score.totalScore}% Match`,
              "info"
            );
          }
          this.render();
        }
      },
      onJumpToPaperdollSlot: (shelf) => {
        st.setHeroFilter("active");
        st.setBoutiqueShelf(shelf);
        this.ui.detailSheetOpen = false;
        this.render();
      },
      onRemoveFittingSlot: (slot) => {
        const summary = st.removeFittingSlot(slot as EquipSlotId);
        this.cb.onPreview3d?.(summary.overlay);
        this.render();
      },
      onTogglePinSlot: (slot) => {
        const pinned = st.togglePinSlot(slot as EquipSlotId);
        const count = st.getPinnedSlots().length;
        this.flashToast(
          pinned
            ? `📌 Pinned slot — tap Style to build matching outfits around your ${count} pinned piece${count === 1 ? "" : "s"}!`
            : `Unpinned slot (${count} pinned remaining).`,
          pinned ? "ok" : "info"
        );
        this.render();
      },
      onClearFittingRoom: () => {
        st.clearFittingRoom();
        this.cb.onPreview3d?.(null);
        this.flashToast("Restored equipped 3D character look.", "info");
        this.render();
      },
      onBuyAndEquipLook: () => {
        const res = st.buyAndClaimFittingRoom();
        if (res.ok && res.deliveredItems) {
          this.cb.onPreview3d?.(null);
          if (this.cb.onBuyAndEquip) {
            const eq = this.cb.onBuyAndEquip(res.deliveredItems);
            const msg = `Purchased & Equipped full look (${eq.equippedCount} piece${eq.equippedCount === 1 ? "" : "s"} · ${res.totalCost?.toLocaleString()} KC)!`;
            this.flashToast(msg, "ok");
            this.cb.onLog(`[CASHSHOP] ${msg}`);
          } else {
            this.cb.onDeliverToBag(res.deliveredItems);
          }
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onSpinRunway: (deltaRad) => {
        this.cb.onSpinRunway?.(deltaRad);
      },
      onToggleCameraZoom: () => {
        this.ui.cameraZoom = this.ui.cameraZoom === "full" ? "closeup" : "full";
        this.ui.studioMenuOpen = false;
        this.cb.onCameraZoom?.(this.ui.cameraZoom);
        this.render();
      },
      onToggleAwakenedPreview: () => {
        this.ui.awakenedPreview = !this.ui.awakenedPreview;
        this.ui.studioMenuOpen = false;
        this.cb.onAwakenPreview?.(this.ui.awakenedPreview);
        this.flashToast(
          this.ui.awakenedPreview
            ? "🔥 Awakening Preview ON — Hyper_Mesh_* forms & aura active!"
            : "Awakening Preview OFF.",
          "info"
        );
        this.render();
      },
      onTogglePosePreview: () => {
        this.ui.studioMenuOpen = false;
        if (this.cb.onOpenPosePicker) {
          this.cb.onOpenPosePicker();
        } else {
          this.ui.posePreview = this.ui.posePreview === "idle" ? "action" : "idle";
          this.cb.onPosePreview?.(this.ui.posePreview);
        }
        this.render();
      },
      onResetCamera: () => {
        this.ui.cameraZoom = "full";
        this.ui.studioMenuOpen = false;
        this.cb.onResetCamera?.();
        this.render();
      },
      onToggleWishlist: (productNo) => {
        const added = st.toggleWishlist(productNo);
        const item = st.getItem(productNo);
        if (item) {
          this.flashToast(
            added ? `Added ${item.spec.name} to Wishlist.` : `Removed ${item.spec.name} from Wishlist.`,
            "info"
          );
        }
        this.render();
      },
      onAdjustBuyQty: (delta) => {
        this.ui.buyQty = Math.max(1, Math.min(20, this.ui.buyQty + delta));
        this.render();
      },
      onBuyNow: (productNo) => {
        const res = st.buyNow(productNo, this.ui.buyQty);
        if (res.ok && res.entries?.[0]) {
          const ord = res.entries[0];
          const msg = `Purchased ${ord.name} ×${ord.quantity} (${res.totalCost?.toLocaleString()} KC) → Cash Locker!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          this.ui.buyQty = 1;
          this.ui.detailSheetOpen = false;
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onBuyAndEquip: (productNo) => {
        const targetItem = st.getItem(productNo);
        if (
          targetItem?.spec.companionKind &&
          targetItem.spec.companionId &&
          this.cb.isCompanionOwned?.(targetItem.spec.companionKind, targetItem.spec.companionId)
        ) {
          this.flashToast(`${targetItem.spec.name} is already unlocked in your Companions Gallery (U)!`, "info");
          this.render();
          return;
        }
        const res = st.buyAndClaimNow(productNo, 1);
        if (res.ok && res.deliveredItems && res.entry) {
          const isCompanionPurchase = res.deliveredItems.some((d) => Boolean(d.companionKind && d.companionId));
          if (!isCompanionPurchase) {
            st.clearFittingRoom();
            this.cb.onPreview3d?.(null);
          }
          if (this.cb.onBuyAndEquip) {
            const eq = this.cb.onBuyAndEquip(res.deliveredItems);
            const msg = isCompanionPurchase
              ? `Unlocked & Activated ${res.entry.name}! (Press U to manage)`
              : eq.equippedCount > 0
                ? `Purchased & Equipped ${res.entry.name} (${eq.equippedCount} piece${eq.equippedCount > 1 ? "" : "s"})!`
                : `Purchased ${res.entry.name} → Added to Item Bag!`;
            this.flashToast(msg, "ok");
            this.cb.onLog(`[CASHSHOP] ${msg}`);
          } else {
            this.cb.onDeliverToBag(res.deliveredItems);
          }
          this.ui.buyQty = 1;
          this.ui.detailSheetOpen = false;
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onAddToCart: (productNo) => {
        if (st.addToCart(productNo, this.ui.buyQty)) {
          const item = st.getItem(productNo);
          this.flashToast(`Added ${item?.spec.name ?? "item"} ×${this.ui.buyQty} to Cart.`, "info");
          this.ui.buyQty = 1;
          this.render();
        }
      },
      onUpdateCartQty: (productNo, delta) => {
        st.updateCartQty(productNo, delta);
        this.render();
      },
      onRemoveFromCart: (productNo) => {
        st.removeFromCart(productNo);
        this.render();
      },
      onCheckoutCart: () => {
        const res = st.checkoutCart();
        if (res.ok) {
          const msg = `Checked out ${res.entries?.length ?? 0} order(s) for ${res.totalCost?.toLocaleString()} KC → Cash Locker!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          st.viewMode = "locker";
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onGiftInput: (recipient) => {
        this.ui.giftRecipient = recipient;
      },
      onSendGift: (productNo) => {
        const res = st.giftProduct(productNo, this.ui.giftRecipient);
        if (res.ok) {
          const item = st.getItem(productNo);
          const msg = `Gifted ${item?.spec.name ?? "item"} to ${this.ui.giftRecipient.trim()} (${res.totalCost?.toLocaleString()} KC)!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          this.ui.giftRecipient = "";
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onClaimLocker: (entryId) => {
        const res = st.claimLockerEntry(entryId);
        if (res.ok && res.deliveredItems) {
          this.cb.onDeliverToBag(res.deliveredItems);
          const msg = res.summaryMessage ?? "Claimed item into Item Bag!";
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onClaimAllLocker: () => {
        const results = st.claimAllLocker();
        const delivered = results.flatMap((r) => (r.ok && r.deliveredItems ? r.deliveredItems : []));
        if (delivered.length > 0) {
          this.cb.onDeliverToBag(delivered);
          const msg = `Claimed ${delivered.length} item(s) from Cash Locker into Item Bag!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
        }
        this.render();
      },
      onTopUp: () => {
        if (this.cb.onRequestTopUp?.()) {
          return;
        }
        const next = st.topUpKChing(10_000);
        this.flashToast(`Recharged +10,000 Astrals (Balance: ${next.toLocaleString()} AST).`, "ok");
        this.render();
      },
      onOpenBag: () => {
        this.clearPreview3d(false);
        this.ui.detailSheetOpen = false;
        this.cb.onOpenBag();
      },
      onSetDetailSheetOpen: (open) => {
        this.ui.detailSheetOpen = open;
        this.render();
      },
      onCloseModal: () => {
        this.clearPreview3d(false);
        this.ui.detailSheetOpen = false;
        this.cb.onClose();
      },
    });
  }

  public exportFittingLookbook(title?: string): { code: string; recipe: LookbookRecipe } | null {
    if (!this.state) return null;
    const summary = this.state.getFittingRoomSummary();
    if (summary.slots.length === 0) return null;
    const slots: Record<string, number> = {};
    for (const s of summary.slots) {
      slots[s.slot] = s.productNo;
    }
    const cleanTitle = (title || this.state.lastStyledLook?.lookTitle || "Celestial Ensemble").slice(0, 36);
    const recipe: LookbookRecipe = {
      version: 1,
      heroId: this.state.activeHeroId,
      title: cleanTitle,
      slots,
    };
    return { code: encodeLookbookCode(recipe), recipe };
  }

  public applyLookbookRecipe(recipe: LookbookRecipe): { ok: boolean; applied: number; message: string } {
    if (!this.state) {
      return { ok: false, applied: 0, message: "Open Celestial Atelier first to load outfits." };
    }
    this.state.clearFittingRoom();
    const seen = new Set<number>();
    let applied = 0;
    for (const productNo of Object.values(recipe.slots)) {
      if (!Number.isInteger(productNo) || productNo <= 0 || seen.has(productNo)) continue;
      seen.add(productNo);
      const res = this.state.toggleFittingRoomProduct(productNo);
      if (res.ok && res.action === "added") applied += 1;
    }
    if (applied === 0) {
      return { ok: false, applied: 0, message: "No compatible items from that lookbook for this hero." };
    }
    const overlay = this.state.getFittingRoomSummary().overlay;
    this.cb.onPreview3d?.(overlay);
    this.render();
    return {
      ok: true,
      applied,
      message: `Applied "${recipe.title}" (${applied} piece${applied === 1 ? "" : "s"}) to Fitting Room!`,
    };
  }

  /** Unpacks any verified Cash Shop product or complete Couture Package into Bag/Equip delivery specs (used by Astral Wishes). */
  public buildDeliveredItemsForProduct(productNo: number): CashShopDeliveredBagItem[] {
    if (!this.state) return [];
    const item = this.state.getItem(productNo);
    if (!item) return [];
    const delivered = item.handler.buildClaimDeliveries(item.spec, 1, this.state.baseUrl);
    for (const d of delivered) {
      if (d.icon) {
        const clean = d.icon.replace(/^\/+/, "").replace(/^staging\/assets\//, "");
        d.icon = this.state.resolveIconUrl(clean);
      }
    }
    return delivered;
  }

  /** Mounts a featured banner product directly onto the live 3D Boutique runway for instant try-on before wishing! */
  public previewProductInBoutique(productNo: number): boolean {
    if (!this.state) return false;
    const res = this.state.toggleFittingRoomProduct(productNo);
    if (!res.ok) return false;
    if (res.action === "removed") {
      // Ensure the previewed product stays worn when clicked from Wish Hall
      this.state.toggleFittingRoomProduct(productNo);
    }
    const overlay = this.state.getFittingRoomSummary().overlay;
    this.cb.onPreview3d?.(overlay);
    this.render();
    return true;
  }
}
