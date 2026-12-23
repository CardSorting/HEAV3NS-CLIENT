import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  classifyAuthError,
  evaluatePasswordStrength,
  formatRetryCountdown,
  validatePasswordClient,
  validateUsernameClient,
} from "../src/net/authErrors.ts";
import { OnlineServiceClient } from "../src/net/onlineServiceClient.ts";
import { TitleAuthModalController } from "../src/ui/titleAuthModal.ts";
import { TitleMenuController } from "../src/ui/titleMenu.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");

test("authErrors classifies GALXAI security error taxonomy & matches server validation rules", () => {
  assert.equal(validateUsernameClient("ab"), "Username must be between 3 and 32 characters.");
  assert.equal(validateUsernameClient("bad space"), "Use only letters, numbers, '_', '-', or '.'.");
  assert.equal(validateUsernameClient("Vael_01.ok"), null);

  assert.equal(validatePasswordClient("123"), "Password must be between 4 and 128 characters.");
  assert.equal(validatePasswordClient("pass1234", "mismatch"), "Passwords do not match.");
  assert.equal(validatePasswordClient("pass1234", "pass1234"), null);

  assert.equal(evaluatePasswordStrength("ab").score, 0);
  assert.equal(evaluatePasswordStrength("abcd").label, "Weak");
  assert.equal(evaluatePasswordStrength("Astralyn!2026").score, 4);

  assert.equal(formatRetryCountdown(45), "45s");
  assert.equal(formatRetryCountdown(125), "2m 5s");

  const dup = classifyAuthError({ status: 409, code: "conflict", message: "Username already exists" }, "signup");
  assert.equal(dup.kind, "duplicate_account");
  assert.equal(dup.suggestSwitchToLogin, true);

  const rl = classifyAuthError({ status: 429, code: "rate_limited", retryAfterSecs: 42, requestId: "req_rl1" }, "login");
  assert.equal(rl.kind, "rate_limited");
  assert.equal(rl.retryAfterSecs, 42);
  assert.equal(rl.requestId, "req_rl1");

  const susp = classifyAuthError({ status: 403, message: "account_suspended: banned" }, "login");
  assert.equal(susp.kind, "account_suspended");
  assert.equal(susp.canRetry, false);

  const restr = classifyAuthError({ status: 403, message: "account_restricted: review" }, "login");
  assert.equal(restr.kind, "account_restricted");
  assert.equal(restr.canRetry, true);

  const off = classifyAuthError({ offline: true }, "login");
  assert.equal(off.kind, "offline");
});

test("TitleAuthModalController enforces validation, 409 duplicate hint, 429 countdown lock, and clean sign-in/up", async () => {
  let signInCalls = 0;
  let signUpCalls = 0;
  let proceededUser = "";
  let enteredNow = false;

  const modal = new TitleAuthModalController(null, {
    onSignIn: async (username, password) => {
      signInCalls += 1;
      if (password === "ratelimit") {
        return {
          ok: false,
          status: 429,
          code: "rate_limited",
          retryAfterSecs: 30,
          requestId: "req_429_test",
          error: "Too many login attempts",
        };
      }
      if (password !== "GoodPass!1") {
        return { ok: false, status: 401, code: "unauthorized", error: "Invalid username or password." };
      }
      return {
        ok: true,
        token: "hv_tok_signin",
        account: {
          account_id: "acc_1",
          user_uid: 10001,
          username,
          status: "active",
          platform_role: "player",
        },
        profile: {
          account_id: "acc_1",
          user_uid: 10001,
          username,
          selected_unit_uid: null,
          selected_client_uid: null,
          kching_balance: 100000,
          characters: [],
          inventory_json: {},
          cashshop_json: {},
          economy_json: {},
          companions_json: {},
          skills_json: {},
          poses_json: {},
          worlds_favorites: [],
          revision: 3,
          updated_at: "2026-12-22T00:00:00Z",
        },
      };
    },
    onSignUp: async (username) => {
      signUpCalls += 1;
      if (username === "taken_hero") {
        return { ok: false, status: 409, code: "conflict", error: "Username already exists." };
      }
      return {
        ok: true,
        token: "hv_tok_signup",
        account: {
          account_id: "acc_2",
          user_uid: 10002,
          username,
          status: "active",
          platform_role: "player",
        },
      };
    },
    onSignOut: async () => {},
    onRetryConnection: async () => true,
    onAuthenticatedProceed: (acc, enterImmediately) => {
      proceededUser = acc.username;
      enteredNow = enterImmediately;
    },
  });

  // Separate Account Settings modal stays closed while signed out (redirects to sign-in instead)
  assert.equal(modal.isSettingsOpen(), false);
  modal.openSettings();
  assert.equal(modal.isSettingsOpen(), false);
  assert.equal(modal.isOpen(), true);
  modal.close();

  // 1. Signup validation rejects password mismatch without hitting server
  modal.open({ mode: "signup", enterOnSuccess: true });
  const badConfirm = await modal.submitCredentials("new_hero", "Pass!123", "Wrong!123");
  assert.equal(badConfirm.ok, false);
  assert.equal(signUpCalls, 0);
  assert.equal(modal.getSnapshot().lastError?.kind, "validation_error");

  // 2. Duplicate username returns 409 -> suggestSwitchToLogin
  const dupRes = await modal.submitCredentials("taken_hero", "Pass!123", "Pass!123");
  assert.equal(dupRes.ok, false);
  assert.equal(signUpCalls, 1);
  assert.equal(modal.getSnapshot().lastError?.kind, "duplicate_account");
  assert.equal(modal.getSnapshot().lastError?.suggestSwitchToLogin, true);

  // 3. Switch to Sign In + hit 429 -> arms countdown lock blocking rapid resubmit
  modal.setMode("signin");
  const rlRes = await modal.submitCredentials("taken_hero", "ratelimit");
  assert.equal(rlRes.ok, false);
  assert.equal(modal.getSnapshot().countdownSecs, 30);
  const blockedDuringCooldown = await modal.submitCredentials("taken_hero", "GoodPass!1");
  assert.equal(blockedDuringCooldown.ok, false);
  assert.equal(signInCalls, 1, "must not hit server while rate-limit countdown is active");

  // 4. Switching tabs clears countdown & valid sign-in closes modal + proceeds cleanly
  modal.setMode("signup");
  modal.setMode("signin");
  const okRes = await modal.submitCredentials("taken_hero", "GoodPass!1");
  assert.equal(okRes.ok, true);
  assert.equal(modal.isOpen(), false);
  assert.equal(proceededUser, "taken_hero");
  assert.equal(enteredNow, true);

  // 5. Once authenticated, openSettings() opens the separate Account Settings modal & closeSettings() closes it
  modal.openSettings();
  assert.equal(modal.isSettingsOpen(), true);
  assert.equal(modal.isOpen(), true);
  modal.closeSettings();
  assert.equal(modal.isSettingsOpen(), false);
  assert.equal(modal.isOpen(), false);

  modal.dispose();
});

test("TitleMenuController enforces online-only Auth Gate when required and unlocks only on authentication", async () => {
  let authRequiredHits = 0;
  let startedHits = 0;

  const menu = new TitleMenuController(null, {
    onStart: () => {
      startedHits += 1;
    },
    onRequireAuth: () => {
      authRequiredHits += 1;
    },
  });
  menu.open();
  assert.equal(menu.getSnapshot().authGateState, "checking");

  // Tapping start while auth check is in-flight queues pendingStart
  await menu.triggerStart();
  assert.equal(menu.getSnapshot().pendingStart, true);
  assert.equal(startedHits, 0);

  // Server responds reachable + unauthenticated -> auth gate locks and opens Auth Modal immediately!
  menu.setAuthState("required", null);
  assert.equal(authRequiredHits, 1);
  assert.equal(startedHits, 0);

  // Tapping start again while locked triggers auth modal instead of entering
  await menu.triggerStart();
  assert.equal(authRequiredHits, 2);
  assert.equal(startedHits, 0);

  // Authenticating unlocks the gate cleanly
  menu.setAuthState("authenticated", "vael_star");
  assert.equal(menu.getSnapshot().authUsername, "vael_star");
  await menu.triggerStart();
  assert.equal(startedHits, 1);

  menu.dispose();
});

test("OnlineServiceClient explicit login() does NOT auto-register on 401 and register() surfaces 409/429 metadata", async () => {
  const seenUrls = [];
  const fakeFetch = async (url) => {
    seenUrls.push(String(url));
    if (String(url).endsWith("/v1/auth/login")) {
      return new Response(
        JSON.stringify({ ok: false, error: { code: "unauthorized", message: "Invalid username or password." } }),
        { status: 401, headers: { "content-type": "application/json", "x-request-id": "req_login_401" } }
      );
    }
    return new Response(
      JSON.stringify({ ok: false, classification: "abuse", error: { code: "rate_limited", message: "Too many" } }),
      { status: 429, headers: { "content-type": "application/json", "retry-after": "25", "x-request-id": "req_reg_429" } }
    );
  };

  const client = new OnlineServiceClient("http://127.0.0.1:8080", fakeFetch, "");
  const loginRes = await client.login("vael", "wrongpass");
  assert.equal(loginRes.ok, false);
  assert.equal(loginRes.status, 401);
  assert.equal(loginRes.requestId, "req_login_401");
  assert.deepEqual(seenUrls, ["http://127.0.0.1:8080/v1/auth/login"], "explicit login() must NEVER silently call /register");

  const regRes = await client.register("vael", "goodpass");
  assert.equal(regRes.ok, false);
  assert.equal(regRes.status, 429);
  assert.equal(regRes.retryAfterSecs, 25);
  assert.equal(regRes.requestId, "req_reg_429");
});

test("Title Screen HTML & CSS enforce mobile-first large focus touch targets (>=48px), online-only flow, and separate Account Settings modal", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(WEB_DIR, "src/ui/elswordHud.css"), "utf8");

  assert.ok(html.includes('id="el-title-auth-modal"'));
  assert.ok(html.includes('id="el-account-settings-modal"'));
  assert.ok(html.includes("data-tm-account"));
  assert.ok(html.includes("data-tm-account-settings"));
  assert.ok(html.includes('data-auth-tab="signin"'));
  assert.ok(html.includes('data-auth-tab="signup"'));
  assert.ok(html.includes("data-auth-toggle-pw"));
  assert.ok(html.includes("data-auth-open-settings"));
  assert.ok(html.includes("data-auth-retry-connection"));
  assert.equal(html.includes("data-auth-offline"), false, "local offline bypass must be removed for online-only mode");
  assert.ok(html.includes("data-auth-revoke-all"));

  // Auxiliary/destructive actions must live inside #el-account-settings-modal, NOT inside #el-title-auth-modal's main account view
  const authModalHtml = html.slice(
    html.indexOf('id="el-title-auth-modal"'),
    html.indexOf('id="el-account-settings-modal"')
  );
  const settingsModalHtml = html.slice(
    html.indexOf('id="el-account-settings-modal"'),
    html.indexOf('id="el-topup-modal"')
  );
  assert.equal(authModalHtml.includes("data-auth-signout"), false, "Sign Out must not sit on main login-success view");
  assert.equal(authModalHtml.includes("data-auth-revoke-all"), false, "Sign Out All must not sit on main login-success view");
  assert.equal(authModalHtml.includes("data-auth-restore"), false, "Restore Purchases must not sit on main login-success view");
  assert.equal(authModalHtml.includes("data-auth-delete-toggle"), false, "Delete Account must not sit on main login-success view");
  assert.ok(settingsModalHtml.includes("data-auth-signout"));
  assert.ok(settingsModalHtml.includes("data-auth-revoke-all"));
  assert.ok(settingsModalHtml.includes("data-auth-restore"));
  assert.ok(settingsModalHtml.includes("data-auth-delete-toggle"));

  // Mobile-first large focus touch targets & iOS no-zoom 16px input font
  assert.ok(css.includes(".h3-auth-tab {\n  min-height: 52px;"));
  assert.ok(css.includes("min-height: 54px;") && css.includes("font-size: 16px;"));
  assert.ok(css.includes(".h3-auth-primary-btn {\n  width: 100%;\n  min-height: 56px;"));
  assert.ok(css.includes(".h3-auth-settings-btn {") && css.includes("width: 48px;\n  height: 48px;"));
  assert.ok(css.includes("env(safe-area-inset-bottom)"));
  assert.ok(css.includes("touch-action: manipulation;"));
});
