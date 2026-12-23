/**
 * Mobile-First Title Screen Auth & Account Creation Modal (`titleAuthModal.ts`).
 *
 * Implements GALXAI's mature authentication lifecycle on the Astralyn Title Screen:
 * - Explicit Sign In (`POST /v1/auth/login`) vs Create Account (`POST /v1/auth/register`) tabs
 *   plus an Authenticated Account & Session Sheet (`Enter Astralyn`, `Sign Out`, `Sign Out All Devices`).
 * - Large thumb-friendly focus touch targets (`>= 48–56px` buttons, `54px` `16px`-font inputs
 *   preventing iOS Safari auto-zoom, `48×48px` show/hide password toggle, safe-area sheet scroll).
 * - Structured GALXAI security error banner (`classifyAuthError`): live `Retry in Xs` countdown
 *   on `429`/`503` lockouts, one-tap `"Sign in as <user> instead"` on `409 duplicate_account`,
 *   copyable reference IDs, and deterministic `"Continue Offline (Local Save)"` escape hatch.
 */
import {
  classifyAuthError,
  evaluatePasswordStrength,
  formatRetryCountdown,
  validatePasswordClient,
  validateUsernameClient,
  type ClassifiedAuthError,
} from "../net/authErrors.ts";
import type { OnlineAccountSummary, OnlineAuthResult } from "../net/onlineServiceClient.ts";

export type TitleAuthModalMode = "signin" | "signup" | "account";

export interface TitleAuthModalCallbacks {
  onSignIn: (username: string, password: string) => Promise<OnlineAuthResult>;
  onSignUp: (username: string, password: string) => Promise<OnlineAuthResult>;
  onSignOut: (revokeAll: boolean) => Promise<void>;
  onRestorePurchases?: () => Promise<{ ok: boolean; message: string }>;
  onDeleteAccount?: (confirmUsername: string) => Promise<{ ok: boolean; error?: string }>;
  onRetryConnection?: () => Promise<boolean>;
  onContinueOffline?: (enterImmediately: boolean) => void;
  onAuthenticatedProceed: (account: OnlineAccountSummary, enterImmediately: boolean) => void;
  onClickSfx?: () => void;
}

export interface TitleAuthModalSnapshot {
  open: boolean;
  settingsOpen: boolean;
  mode: TitleAuthModalMode;
  submitting: boolean;
  countdownSecs: number;
  enterOnSuccess: boolean;
  account: OnlineAccountSummary | null;
  profileRevision: number | null;
  serverReachable: boolean;
  lastError: ClassifiedAuthError | null;
}

const SVG_EYE =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

export class TitleAuthModalController {
  private readonly rootEl: HTMLElement | null;
  private readonly settingsEl: HTMLElement | null;
  private readonly cb: TitleAuthModalCallbacks;

  private openState = false;
  private settingsOpenState = false;
  private mode: TitleAuthModalMode = "signin";
  private submitting = false;
  private enterOnSuccess = false;
  private account: OnlineAccountSummary | null = null;
  private profileRevision: number | null = null;
  private serverReachable = true;
  private lastError: ClassifiedAuthError | null = null;
  private accountNotice: string | null = null;
  private deletePanelOpen = false;
  private passwordVisible = false;
  private countdownSecs = 0;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  constructor(
    rootEl: HTMLElement | null,
    cb: TitleAuthModalCallbacks,
    settingsEl?: HTMLElement | null
  ) {
    this.rootEl = rootEl;
    this.settingsEl =
      settingsEl !== undefined
        ? settingsEl
        : typeof document !== "undefined" && rootEl
          ? document.getElementById("el-account-settings-modal")
          : null;
    this.cb = cb;
    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (this.settingsOpenState) {
        e.preventDefault();
        this.closeSettings();
      } else if (this.openState) {
        e.preventDefault();
        this.close();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDownBound);
    }
    this.bindEvents();
    this.bindSettingsEvents();
    this.syncDom();
  }

  public isOpen(): boolean {
    return this.openState || this.settingsOpenState;
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpenState;
  }

  public getSnapshot(): TitleAuthModalSnapshot {
    return {
      open: this.openState,
      settingsOpen: this.settingsOpenState,
      mode: this.mode,
      submitting: this.submitting,
      countdownSecs: this.countdownSecs,
      enterOnSuccess: this.enterOnSuccess,
      account: this.account,
      profileRevision: this.profileRevision,
      serverReachable: this.serverReachable,
      lastError: this.lastError,
    };
  }

  public setSessionState(
    account: OnlineAccountSummary | null,
    profileRevision: number | null,
    serverReachable: boolean
  ): void {
    this.account = account;
    this.profileRevision = profileRevision;
    this.serverReachable = serverReachable;
    if (account && this.mode !== "account") {
      this.mode = "account";
    } else if (!account && this.mode === "account") {
      this.mode = "signin";
    }
    this.syncDom();
  }

  public showSessionExpiredBanner(reason?: string): void {
    this.lastError = classifyAuthError(
      { status: 401, message: reason || "session expired" },
      "session"
    );
    this.syncDom();
  }

  public open(options?: {
    mode?: TitleAuthModalMode;
    enterOnSuccess?: boolean;
    prefillUsername?: string;
    notice?: ClassifiedAuthError | null;
  }): void {
    this.openState = true;
    this.enterOnSuccess = Boolean(options?.enterOnSuccess);
    if (options?.mode) {
      this.mode = options.mode;
    } else {
      this.mode = this.account ? "account" : "signin";
    }
    if (options?.notice !== undefined) {
      this.lastError = options.notice;
    }
    if (this.rootEl) {
      this.rootEl.hidden = false;
      this.rootEl.classList.add("is-open");
      this.rootEl.setAttribute("aria-hidden", "false");
      if (options?.prefillUsername) {
        const userInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-username]");
        if (userInp) userInp.value = options.prefillUsername;
      }
    }
    this.syncDom();
    // Focus primary interactive field for seamless mobile/keyboard ergonomics
    if (this.rootEl && this.mode !== "account") {
      const userInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-username]");
      const passInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-password]");
      const target = userInp && !userInp.value.trim() ? userInp : passInp ?? userInp;
      if (target) {
        setTimeout(() => target.focus(), 40);
      }
    }
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.enterOnSuccess = false;
    if (this.rootEl) {
      this.rootEl.classList.remove("is-open");
      this.rootEl.hidden = true;
      this.rootEl.setAttribute("aria-hidden", "true");
    }
  }

  public openSettings(): void {
    if (!this.account) {
      this.open({ mode: "signin", enterOnSuccess: false });
      return;
    }
    this.close();
    this.settingsOpenState = true;
    this.deletePanelOpen = false;
    this.lastError = null;
    this.accountNotice = null;
    if (this.settingsEl) {
      this.settingsEl.hidden = false;
      this.settingsEl.classList.add("is-open");
      this.settingsEl.setAttribute("aria-hidden", "false");
    }
    this.syncDom();
  }

  public closeSettings(): void {
    if (!this.settingsOpenState) return;
    this.settingsOpenState = false;
    this.deletePanelOpen = false;
    if (this.settingsEl) {
      this.settingsEl.classList.remove("is-open");
      this.settingsEl.hidden = true;
      this.settingsEl.setAttribute("aria-hidden", "true");
    }
  }

  public setMode(mode: TitleAuthModalMode): void {
    if (this.submitting) return;
    if (mode === "account" && !this.account) return;
    this.mode = mode;
    this.lastError = null;
    this.clearCountdown();
    this.syncDom();
  }

  public async submitCredentials(
    rawUsername: string,
    password: string,
    confirmPassword?: string
  ): Promise<OnlineAuthResult> {
    if (this.submitting || this.countdownSecs > 0) {
      return { ok: false, error: "Request already in progress or cooling down." };
    }
    const context = this.mode === "signup" ? "signup" : "login";
    const userErr = validateUsernameClient(rawUsername);
    if (userErr) {
      this.lastError = classifyAuthError({ status: 400, code: "validation_error", message: userErr }, context);
      this.syncDom();
      return { ok: false, status: 400, code: "validation_error", error: userErr };
    }
    const passErr = validatePasswordClient(
      password,
      this.mode === "signup" ? confirmPassword ?? "" : undefined
    );
    if (passErr) {
      this.lastError = classifyAuthError({ status: 400, code: "validation_error", message: passErr }, context);
      this.syncDom();
      return { ok: false, status: 400, code: "validation_error", error: passErr };
    }

    this.submitting = true;
    this.lastError = null;
    this.syncDom();

    try {
      const res =
        this.mode === "signup"
          ? await this.cb.onSignUp(rawUsername.trim(), password)
          : await this.cb.onSignIn(rawUsername.trim(), password);

      if (!res.ok || !res.account) {
        const classified = classifyAuthError(
          {
            status: res.status,
            code: res.code,
            classification: res.classification,
            message: res.error,
            retryAfterSecs: res.retryAfterSecs,
            requestId: res.requestId,
            offline: res.offline,
          },
          context
        );
        this.lastError = classified;
        if (classified.retryAfterSecs && classified.retryAfterSecs > 0) {
          this.startCountdown(classified.retryAfterSecs);
        }
        return res;
      }

      this.account = res.account;
      this.profileRevision = res.profile?.revision ?? this.profileRevision;
      this.serverReachable = true;
      this.lastError = null;
      this.clearCountdown();
      this.clearPasswordFields();

      const shouldEnter = this.enterOnSuccess;
      this.close();
      this.cb.onAuthenticatedProceed(res.account, shouldEnter);
      return res;
    } finally {
      this.submitting = false;
      this.syncDom();
    }
  }

  public async submitDeleteAccount(
    confirmUsername: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (this.submitting || !this.account) {
      return { ok: false, error: "Sign in before requesting account deletion." };
    }
    const clean = confirmUsername.trim();
    if (!clean || clean !== this.account.username) {
      const msg = `Type your exact username (${this.account.username}) to confirm permanent deletion.`;
      this.lastError = classifyAuthError(
        { status: 400, code: "validation_error", message: msg },
        "session"
      );
      this.syncDom();
      return { ok: false, error: msg };
    }
    if (!this.cb.onDeleteAccount) {
      return { ok: false, error: "Account deletion is unavailable in offline mode." };
    }
    this.submitting = true;
    this.lastError = null;
    this.accountNotice = null;
    this.syncDom();
    try {
      const res = await this.cb.onDeleteAccount(clean);
      if (!res.ok) {
        this.lastError = classifyAuthError(
          { status: 400, message: res.error || "Unable to delete account." },
          "session"
        );
        return res;
      }
      this.account = null;
      this.profileRevision = null;
      this.deletePanelOpen = false;
      this.mode = "signin";
      this.accountNotice = "Your Astralyn account has been permanently deleted.";
      this.closeSettings();
      return { ok: true };
    } finally {
      this.submitting = false;
      this.syncDom();
    }
  }

  public dispose(): void {
    this.clearCountdown();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDownBound);
    }
  }

  private clearPasswordFields(): void {
    if (!this.rootEl) return;
    const pass = this.rootEl.querySelector<HTMLInputElement>("[data-auth-password]");
    const confirm = this.rootEl.querySelector<HTMLInputElement>("[data-auth-confirm]");
    if (pass) pass.value = "";
    if (confirm) confirm.value = "";
  }

  private startCountdown(seconds: number): void {
    this.clearCountdown();
    this.countdownSecs = Math.max(1, Math.ceil(seconds));
    this.countdownTimer = setInterval(() => {
      this.countdownSecs = Math.max(0, this.countdownSecs - 1);
      if (this.countdownSecs <= 0) {
        this.clearCountdown();
      }
      this.syncDom();
    }, 1000);
    const maybeUnref = this.countdownTimer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === "function") maybeUnref.unref();
  }

  private clearCountdown(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.countdownSecs = 0;
  }

  private bindEvents(): void {
    if (!this.rootEl) return;

    this.rootEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target === this.rootEl || target.closest("[data-auth-close]")) {
        this.cb.onClickSfx?.();
        this.close();
        return;
      }

      const tabBtn = target.closest<HTMLButtonElement>("[data-auth-tab]");
      if (tabBtn?.dataset.authTab) {
        this.cb.onClickSfx?.();
        this.setMode(tabBtn.dataset.authTab as TitleAuthModalMode);
        return;
      }

      if (target.closest("[data-auth-toggle-pw]")) {
        this.cb.onClickSfx?.();
        this.passwordVisible = !this.passwordVisible;
        this.syncDom();
        return;
      }

      if (target.closest("[data-auth-switch-login]")) {
        this.cb.onClickSfx?.();
        this.setMode("signin");
        const passInp = this.rootEl?.querySelector<HTMLInputElement>("[data-auth-password]");
        passInp?.focus();
        return;
      }

      if (target.closest("[data-auth-copy-ref]")) {
        const refId = this.lastError?.requestId;
        if (refId && typeof navigator !== "undefined") {
          void navigator.clipboard?.writeText(refId).catch(() => undefined);
          const btn = target.closest<HTMLButtonElement>("[data-auth-copy-ref]");
          if (btn) {
            btn.textContent = "Copied";
            setTimeout(() => {
              if (btn) btn.textContent = "Copy ID";
            }, 1600);
          }
        }
        return;
      }

      if (target.closest("[data-auth-retry-connection]")) {
        this.cb.onClickSfx?.();
        void this.handleRetryConnection();
        return;
      }

      if (target.closest("[data-auth-open-settings]")) {
        this.cb.onClickSfx?.();
        this.openSettings();
        return;
      }

      if (target.closest("[data-auth-enter]")) {
        this.cb.onClickSfx?.();
        const acc = this.account;
        this.close();
        if (acc) {
          this.cb.onAuthenticatedProceed(acc, true);
        }
        return;
      }
    });

    const form = this.rootEl.querySelector<HTMLFormElement>("[data-auth-form]");
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const userInp = this.rootEl?.querySelector<HTMLInputElement>("[data-auth-username]");
      const passInp = this.rootEl?.querySelector<HTMLInputElement>("[data-auth-password]");
      const confirmInp = this.rootEl?.querySelector<HTMLInputElement>("[data-auth-confirm]");
      void this.submitCredentials(
        userInp?.value ?? "",
        passInp?.value ?? "",
        this.mode === "signup" ? confirmInp?.value ?? "" : undefined
      );
    });

    const passInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-password]");
    passInp?.addEventListener("input", () => {
      this.updatePasswordStrengthDom(passInp.value);
    });
  }

  private bindSettingsEvents(): void {
    if (!this.settingsEl) return;
    this.settingsEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target === this.settingsEl || target.closest("[data-settings-close]")) {
        this.cb.onClickSfx?.();
        this.closeSettings();
        return;
      }
      if (target.closest("[data-auth-signout]")) {
        this.cb.onClickSfx?.();
        void this.handleSignOut(false);
        return;
      }
      if (target.closest("[data-auth-revoke-all]")) {
        this.cb.onClickSfx?.();
        void this.handleSignOut(true);
        return;
      }
      if (target.closest("[data-auth-restore]")) {
        this.cb.onClickSfx?.();
        void this.handleRestorePurchases();
        return;
      }
      if (target.closest("[data-auth-delete-toggle]")) {
        this.cb.onClickSfx?.();
        this.deletePanelOpen = !this.deletePanelOpen;
        this.lastError = null;
        this.syncDom();
        return;
      }
      if (target.closest("[data-auth-delete-submit]")) {
        this.cb.onClickSfx?.();
        const confirmInp = this.settingsEl?.querySelector<HTMLInputElement>(
          "[data-auth-delete-confirm]"
        );
        void this.submitDeleteAccount(confirmInp?.value ?? "");
      }
    });
  }

  private async handleRetryConnection(): Promise<void> {
    if (this.submitting || !this.cb.onRetryConnection) return;
    this.submitting = true;
    this.lastError = null;
    this.syncDom();
    try {
      const ok = await this.cb.onRetryConnection();
      this.serverReachable = ok;
      if (!ok) {
        this.lastError = classifyAuthError({ offline: true }, "login");
      }
    } finally {
      this.submitting = false;
      this.syncDom();
    }
  }

  private async handleSignOut(revokeAll: boolean): Promise<void> {
    if (this.submitting) return;
    this.submitting = true;
    this.syncDom();
    try {
      await this.cb.onSignOut(revokeAll);
      this.account = null;
      this.profileRevision = null;
      this.deletePanelOpen = false;
      this.mode = "signin";
      this.lastError = null;
      this.accountNotice = null;
      this.closeSettings();
    } finally {
      this.submitting = false;
      this.syncDom();
    }
  }

  private async handleRestorePurchases(): Promise<void> {
    if (this.submitting || !this.cb.onRestorePurchases) return;
    this.submitting = true;
    this.accountNotice = null;
    this.lastError = null;
    this.syncDom();
    try {
      const res = await this.cb.onRestorePurchases();
      if (res.ok) {
        this.accountNotice = res.message;
      } else {
        this.lastError = classifyAuthError(
          { status: 400, message: res.message || "Restore failed." },
          "session"
        );
      }
    } finally {
      this.submitting = false;
      this.syncDom();
    }
  }

  private updatePasswordStrengthDom(password: string): void {
    if (!this.rootEl) return;
    const meter = this.rootEl.querySelector<HTMLElement>("[data-auth-strength]");
    if (!meter) return;
    const show = this.mode === "signup" && password.length > 0;
    meter.hidden = !show;
    if (!show) return;
    const res = evaluatePasswordStrength(password);
    meter.dataset.score = String(res.score);
    const lbl = meter.querySelector<HTMLElement>("[data-auth-strength-label]");
    if (lbl) lbl.textContent = res.label;
    meter.querySelectorAll<HTMLElement>("[data-auth-bar]").forEach((bar, idx) => {
      bar.classList.toggle("is-lit", idx < res.score);
    });
  }

  private syncDom(): void {
    if (!this.rootEl) return;
    this.rootEl.dataset.mode = this.mode;

    const titleEl = this.rootEl.querySelector<HTMLElement>("[data-auth-heading]");
    const subEl = this.rootEl.querySelector<HTMLElement>("[data-auth-subtitle]");
    const tabsWrap = this.rootEl.querySelector<HTMLElement>("[data-auth-tabs]");
    const formEl = this.rootEl.querySelector<HTMLFormElement>("[data-auth-form]");
    const accountEl = this.rootEl.querySelector<HTMLElement>("[data-auth-account-view]");
    const confirmWrap = this.rootEl.querySelector<HTMLElement>("[data-auth-confirm-wrap]");
    const submitBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-auth-submit]");
    const passInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-password]");
    const confirmInp = this.rootEl.querySelector<HTMLInputElement>("[data-auth-confirm]");
    const togglePwBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-auth-toggle-pw]");

    const isAccountView = this.mode === "account" && Boolean(this.account);
    if (tabsWrap) tabsWrap.hidden = isAccountView;
    if (formEl) formEl.hidden = isAccountView;
    if (accountEl) accountEl.hidden = !isAccountView;

    if (titleEl && subEl) {
      if (isAccountView) {
        titleEl.textContent = "Astralyn Account";
        subEl.textContent = "Your cloud save and live town presence are synchronized.";
      } else if (this.mode === "signup") {
        titleEl.textContent = "Create your account";
        subEl.textContent = "Save your roster, wardrobe, and live world progress across devices.";
      } else {
        titleEl.textContent = "Sign in to HEAV3NS";
        subEl.textContent = "Enter your credentials to sync your heroes and join live towns.";
      }
    }

    this.rootEl.querySelectorAll<HTMLButtonElement>("[data-auth-tab]").forEach((btn) => {
      const active = btn.dataset.authTab === this.mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    if (confirmWrap) confirmWrap.hidden = this.mode !== "signup";
    if (confirmInp) confirmInp.required = this.mode === "signup";
    if (passInp) {
      passInp.type = this.passwordVisible ? "text" : "password";
      passInp.autocomplete = this.mode === "signup" ? "new-password" : "current-password";
      passInp.enterKeyHint = this.mode === "signup" ? "next" : "go";
      this.updatePasswordStrengthDom(passInp.value);
    }
    if (confirmInp) {
      confirmInp.type = this.passwordVisible ? "text" : "password";
    }
    if (togglePwBtn) {
      togglePwBtn.innerHTML = this.passwordVisible ? SVG_EYE_OFF : SVG_EYE;
      togglePwBtn.setAttribute(
        "aria-label",
        this.passwordVisible ? "Hide password" : "Show password"
      );
      togglePwBtn.setAttribute("aria-pressed", String(this.passwordVisible));
    }

    if (submitBtn) {
      const disabled = this.submitting || this.countdownSecs > 0;
      submitBtn.disabled = disabled;
      submitBtn.classList.toggle("is-loading", this.submitting);
      if (this.submitting) {
        submitBtn.textContent =
          this.mode === "signup" ? "Creating account..." : "Signing in...";
      } else if (this.countdownSecs > 0) {
        submitBtn.textContent = `Wait ${formatRetryCountdown(this.countdownSecs)}`;
      } else if (this.mode === "signup") {
        submitBtn.textContent = this.enterOnSuccess
          ? "Create Account & Enter"
          : "Create Account";
      } else {
        submitBtn.textContent = this.enterOnSuccess ? "Sign In & Enter" : "Sign In";
      }
    }

    // Populate Account Sheet (misclick-safe) & Separate Account Settings Modal
    if (isAccountView && this.account) {
      const nameEl = this.rootEl.querySelector<HTMLElement>("[data-auth-acc-name]");
      const metaEl = this.rootEl.querySelector<HTMLElement>("[data-auth-acc-meta]");
      if (nameEl) nameEl.textContent = `@${this.account.username}`;
      if (metaEl) {
        const revTag = this.profileRevision ? ` · Cloud Rev ${this.profileRevision}` : "";
        metaEl.textContent = `UID #${this.account.user_uid}${revTag}`;
      }
    }

    if (this.settingsEl) {
      const subEl = this.settingsEl.querySelector<HTMLElement>("[data-settings-subtitle]");
      if (subEl && this.account) {
        subEl.textContent = `@${this.account.username} · Manage sessions, purchases, and account privacy.`;
      }
      const delPanel = this.settingsEl.querySelector<HTMLElement>("[data-auth-delete-panel]");
      if (delPanel) delPanel.hidden = !this.deletePanelOpen;
      const delToggle = this.settingsEl.querySelector<HTMLButtonElement>("[data-auth-delete-toggle]");
      if (delToggle) {
        delToggle.setAttribute("aria-expanded", String(this.deletePanelOpen));
        delToggle.textContent = this.deletePanelOpen ? "Cancel Account Deletion" : "Delete Account";
      }
      const delHint = this.settingsEl.querySelector<HTMLElement>("[data-auth-delete-hint]");
      if (delHint && this.account) {
        delHint.textContent = `Type "${this.account.username}" to permanently erase your Astralyn account and sign out all devices.`;
      }
      const sNotice = this.settingsEl.querySelector<HTMLElement>("[data-settings-notice]");
      if (sNotice) {
        sNotice.hidden = !this.accountNotice;
        if (this.accountNotice) sNotice.textContent = this.accountNotice;
      }
      const sErr = this.settingsEl.querySelector<HTMLElement>("[data-settings-error]");
      if (sErr) {
        sErr.hidden = !this.lastError || !this.settingsOpenState;
        if (this.lastError && this.settingsOpenState) {
          sErr.dataset.kind = this.lastError.kind;
          const st = sErr.querySelector<HTMLElement>("[data-settings-err-title]");
          const sm = sErr.querySelector<HTMLElement>("[data-settings-err-msg]");
          if (st) st.textContent = this.lastError.title;
          if (sm) sm.textContent = this.lastError.message;
        }
      }
    }

    const noticeEl = this.rootEl.querySelector<HTMLElement>("[data-auth-notice]");
    if (noticeEl) {
      noticeEl.hidden = !this.accountNotice || this.settingsOpenState;
      if (this.accountNotice) noticeEl.textContent = this.accountNotice;
    }

    // Structured GALXAI Security Error Banner
    const errBox = this.rootEl.querySelector<HTMLElement>("[data-auth-error]");
    if (errBox) {
      if (!this.lastError) {
        errBox.hidden = true;
      } else {
        errBox.hidden = false;
        errBox.dataset.kind = this.lastError.kind;
        const errTitle = errBox.querySelector<HTMLElement>("[data-auth-err-title]");
        const errMsg = errBox.querySelector<HTMLElement>("[data-auth-err-msg]");
        const errClock = errBox.querySelector<HTMLElement>("[data-auth-err-countdown]");
        const errSwitch = errBox.querySelector<HTMLButtonElement>("[data-auth-switch-login]");
        const errRefRow = errBox.querySelector<HTMLElement>("[data-auth-ref-row]");
        const errRefText = errBox.querySelector<HTMLElement>("[data-auth-ref-id]");

        if (errTitle) errTitle.textContent = this.lastError.title;
        if (errMsg) {
          errMsg.textContent =
            this.lastError.actionHint && this.lastError.kind !== "validation_error"
              ? `${this.lastError.message} ${this.lastError.actionHint}`
              : this.lastError.message;
        }
        if (errClock) {
          errClock.hidden = this.countdownSecs <= 0;
          if (this.countdownSecs > 0) {
            errClock.textContent = `Retry in ${formatRetryCountdown(this.countdownSecs)}`;
          }
        }
        if (errSwitch) {
          errSwitch.hidden = !this.lastError.suggestSwitchToLogin;
          const enteredUser =
            this.rootEl.querySelector<HTMLInputElement>("[data-auth-username]")?.value.trim() ?? "";
          errSwitch.textContent = enteredUser
            ? `Sign in as ${enteredUser} instead`
            : "Switch to Sign In";
        }
        if (errRefRow && errRefText) {
          const hasRef = Boolean(this.lastError.requestId);
          errRefRow.hidden = !hasRef;
          if (hasRef) errRefText.textContent = `Ref: ${this.lastError.requestId}`;
        }
      }
    }

    // Online-only mode: show Retry Online Connection ONLY when server is unreachable
    const retryFooter = this.rootEl.querySelector<HTMLElement>("[data-auth-retry-footer]");
    if (retryFooter) {
      retryFooter.hidden = this.serverReachable;
    }
    const retryBtn = this.rootEl.querySelector<HTMLButtonElement>("[data-auth-retry-connection]");
    if (retryBtn) {
      retryBtn.disabled = this.submitting;
      retryBtn.textContent = this.submitting ? "Reconnecting..." : "Retry Online Connection";
    }
  }
}
