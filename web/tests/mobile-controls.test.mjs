/**
 * Automated Node unit tests for Mobile-First Multi-Touch Desktop Keymapping parity:
 *   - Virtual ←/→ walk & authentic ←←/→→ double-tap Dash
 *   - Dedicated SHIFT Dash hold & ↑ Jump queueing
 *   - Simultaneous touch movement + Z/X attacks + A/S/D/C ↔ Q/W/E/R Space bar swap
 *   - Dynamic Skill Tree slot rebinding through mobile primary 1..4 slots
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { InputController } from "../src/input/inputController.ts";
import { evaluateJoystickVector } from "../src/input/touchControls.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("Circular joystick vector math handles deadzone, walk, outer-ring dash, upward jump, and circular clamping", () => {
  // Deadzone center -> idle
  const center = evaluateJoystickVector(3, -2, 42);
  assert.equal(center.dir, 0);
  assert.equal(center.sprint, false);
  assert.equal(center.jumpZone, false);

  // Mid horizontal pull right -> Walk right (no sprint)
  const walkRight = evaluateJoystickVector(20, 0, 42);
  assert.equal(walkRight.dir, 1);
  assert.equal(walkRight.sprint, false);

  // Outer-ring pull left beyond radius -> Clamped cleanly to radius 42 & Dash left!
  const dashLeft = evaluateJoystickVector(-90, 0, 42);
  assert.equal(dashLeft.dir, -1);
  assert.equal(dashLeft.sprint, true);
  assert.ok(Math.abs(Math.hypot(dashLeft.knobX, dashLeft.knobY) - 42) < 1e-6);

  // Upward pull -> Jump zone
  const jumpUp = evaluateJoystickVector(0, -34, 42);
  assert.equal(jumpUp.dir, 0);
  assert.equal(jumpUp.jumpZone, true);

  // Diagonal up-right pull -> Dash-Jump (↗)!
  const dashJump = evaluateJoystickVector(45, -35, 42);
  assert.equal(dashJump.dir, 1);
  assert.equal(dashJump.sprint, true);
  assert.equal(dashJump.jumpZone, true);
  assert.ok(Math.hypot(dashJump.knobX, dashJump.knobY) <= 42 + 1e-6);
});

test("InputController mobile virtual D-pad preserves desktop walk, double-tap ←←/→→ dash, and Shift hold", () => {
  const input = new InputController();

  // Single tap right -> Walk (sprint = false)
  input.setVirtualMove(1, false, 1000);
  let s = input.sample(0.016);
  assert.equal(s.move_x, 1);
  assert.equal(s.sprint, false);

  // Release & second tap right within 260ms -> Dash (sprint = true)!
  input.setVirtualMove(0, false, 1080);
  input.setVirtualMove(1, false, 1180);
  s = input.sample(0.016);
  assert.equal(s.move_x, 1);
  assert.equal(s.sprint, true);

  // Release clears dash cleanly
  input.setVirtualMove(0, false, 1300);
  s = input.sample(0.016);
  assert.equal(s.move_x, 0);
  assert.equal(s.sprint, false);

  // Dedicated Shift hold + Walk Left -> Dash Left
  input.setVirtualDash(true);
  input.setVirtualMove(-1, false, 2000);
  s = input.sample(0.016);
  assert.equal(s.move_x, -1);
  assert.equal(s.sprint, true);

  input.clearVirtualInputs();
  s = input.sample(0.016);
  assert.equal(s.move_x, 0);
  assert.equal(s.sprint, false);
});

test("InputController mobile combat arc matches desktop A/S/D/C ↔ Q/W/E/R Space swap & live Skill Tree rebind", () => {
  const input = new InputController();

  // Simultaneous walk right + Jump + Z attack
  input.setVirtualMove(1, false, 100);
  input.queueJump();
  input.queueAttack("z");
  let s = input.sample(0.016);
  assert.equal(s.move_x, 1);
  assert.equal(s.jump, true);
  assert.equal(s.attack_z, true);

  // Slot A primary #1 -> skill slot 1 (Mega Slash)
  input.triggerPrimarySlot(1);
  s = input.sample(0.016);
  assert.equal(s.skill_slot, 1);

  // Tap SPACE (swap A -> B): primary #3 now triggers HUD slot 7 (Armageddon Blade!)
  input.swapSkillBar();
  assert.equal(input.activeSkillBar, "B");
  input.triggerPrimarySlot(3);
  s = input.sample(0.016);
  assert.equal(s.skill_slot, 7);

  // Rebind Slot A #1 to Rising Slash (playable slot 8) and swap back to A
  input.setSlotBindings([8, 2, 3, 4, 5, 6, 7, 1]);
  input.swapSkillBar();
  assert.equal(input.activeSkillBar, "A");
  input.triggerPrimarySlot(1);
  s = input.sample(0.016);
  assert.equal(s.skill_slot, 8);
});

test("InputController strictly blocks skills, attacks, awakening, and movement while Skill Page is open", () => {
  const input = new InputController();

  // Open Skill Page -> block all combat & skill triggers
  input.setCombatBlocked(true);
  assert.equal(input.isCombatBlocked(), true);

  input.setVirtualMove(1, true, 500);
  input.queueJump();
  input.queueAttack("z");
  input.queueAttack("x");
  input.queueAwake();
  input.triggerPrimarySlot(1);
  input.triggerHudSlot(7);
  input.queueSkill(3);
  input.swapSkillBar();

  let s = input.sample(0.016);
  assert.equal(s.move_x, 0);
  assert.equal(s.sprint, false);
  assert.equal(s.jump, false);
  assert.equal(s.attack_z, false);
  assert.equal(s.attack_x, false);
  assert.equal(s.skill_slot, 0);
  assert.equal(s.awake, false);
  assert.equal(input.activeSkillBar, "A");

  // Close Skill Page -> normal combat & skills resume cleanly
  input.setCombatBlocked(false);
  input.triggerPrimarySlot(1);
  s = input.sample(0.016);
  assert.equal(s.skill_slot, 1);
});

test("InputController visual-only lock (Aisha/Chung/Eve) strictly blocks Z/X, skills, and awakening while preserving walk, dash, and jump", () => {
  const input = new InputController();
  const blockedKinds = [];
  input.onCombatActionBlocked = (kind) => blockedKinds.push(kind);

  input.setAttacksAndSkillsDisabled(true);
  assert.equal(input.isAttacksAndSkillsDisabled(), true);

  // Movement (walk, dash, jump) MUST remain 100% functional for town visual showcase!
  input.setVirtualMove(1, true, 1000);
  input.queueJump();

  // ALL Z/X attacks, skills (primary, hud, direct), awakening, and bar swaps MUST be blocked!
  input.queueAttack("z");
  input.queueAttack("x");
  input.queueAwake();
  input.triggerPrimarySlot(1);
  input.triggerHudSlot(7);
  input.queueSkill(3);
  input.swapSkillBar();

  let s = input.sample(0.016);
  assert.equal(s.move_x, 1, "Visual-only character must still walk/move");
  assert.equal(s.sprint, true, "Visual-only character must still dash");
  assert.equal(s.jump, true, "Visual-only character must still jump");
  assert.equal(s.attack_z, false, "Z attack must be blocked on visual-only character");
  assert.equal(s.attack_x, false, "X attack must be blocked on visual-only character");
  assert.equal(s.skill_slot, 0, "Skills must be blocked on visual-only character");
  assert.equal(s.awake, false, "Awakening must be blocked on visual-only character");
  assert.equal(input.activeSkillBar, "A");
  assert.deepEqual(blockedKinds, ["attack", "attack", "awake", "skill", "skill", "skill"]);

  // Switching back to a PvP-eligible hero cleanly restores Z/X, skills, and awakening!
  input.setAttacksAndSkillsDisabled(false);
  assert.equal(input.isAttacksAndSkillsDisabled(), false);
  input.queueAttack("z");
  input.triggerPrimarySlot(2);
  s = input.sample(0.016);
  assert.equal(s.attack_z, true);
  assert.equal(s.skill_slot, 2);
});

test("Unified HUD consolidates desktop & mobile onto bottom-center chat, large joystick, and right-of-chat large unique dock buttons", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");

  // 1. Unified HUD is enabled by default and legacy desktop-only menu bar + slide-out drawer are completely removed
  assert.match(html, /<body[^>]*class="[^"]*\bmobile-ui\b[^"]*"/, "<body> must default to unified mobile-ui HUD across desktop & mobile");
  assert.equal(html.includes('id="el-menu-bar"'), false, "Desktop-only #el-menu-bar must be removed");
  assert.equal(html.includes('id="btn-toggle-touch"'), false, "Desktop-only #btn-toggle-touch must be removed");
  assert.equal(html.includes('id="mob-btn-exit-touch"'), false, "Legacy #mob-btn-exit-touch desktop switch must be removed");
  assert.equal(css.includes("#el-menu-bar"), false, "Desktop-only #el-menu-bar CSS must be removed");
  assert.equal(css.includes(".el-menu-btn"), false, "Desktop-only .el-menu-btn CSS must be removed");
  assert.equal(html.includes('id="mob-menu-drawer"'), false, "Legacy #mob-menu-drawer must be removed");
  assert.equal(html.includes('id="mob-menu-backdrop"'), false, "Legacy #mob-menu-backdrop must be removed");
  assert.equal(html.includes('id="mob-btn-menu"'), false, "Legacy #mob-btn-menu drawer toggle must be removed");
  assert.equal(css.includes("#mob-menu-drawer"), false, "Legacy #mob-menu-drawer CSS must be removed");
  assert.ok(html.includes('id="mob-btn-cmd"'), "Unified top bar must expose Command Palette button (#mob-btn-cmd)");

  // 2. Unified chat interface must be anchored at bottom center (not top-left / column-reverse) with zero clipping
  const mobileChatMatch = css.match(/body\.mobile-ui\s+#el-chat\.imvu-chat\s*\{([^}]+)\}/);
  assert.ok(mobileChatMatch, "body.mobile-ui #el-chat.imvu-chat CSS rule must exist");
  const mobileChatBlock = mobileChatMatch[1];
  assert.match(mobileChatBlock, /top:\s*auto\s*!important/, "Mobile chat must not pin to top");
  assert.match(mobileChatBlock, /bottom:\s*var\(--mob-edge-b/, "Mobile chat must anchor to bottom using shared spacing token");
  assert.match(mobileChatBlock, /left:\s*50%\s*!important/, "Mobile chat must be horizontally centered");
  assert.match(mobileChatBlock, /transform:\s*translateX\(-50%\)\s*!important/, "Mobile chat must translateX(-50%) to center");
  assert.match(mobileChatBlock, /flex-direction:\s*column\b/, "Mobile chat must stack bubbles upward above bottom input bar");
  assert.equal(mobileChatBlock.includes("column-reverse"), false, "Mobile chat must not use column-reverse");
  assert.match(mobileChatBlock, /width:\s*var\(--mob-chat-w/, "Mobile chat must use responsive shared --mob-chat-w token");
  assert.match(css, /body\.mobile-ui\s*\{[^}]*--mob-gap:\s*clamp\(36px,\s*5\.5vw,\s*88px\)/, "Bottom HUD must keep wide >=36px..88px breathing space between chat input and right action icons");
  assert.match(css, /body\.mobile-ui\s*\{[^}]*--mob-joy-size:\s*min\(42dvh,\s*clamp\(152px,\s*20vw,\s*188px\)\)/, "Mobile joystick must be much larger and responsive");
  assert.match(css, /\.mob-joy-knob\s*\{[^}]*width:\s*42%;[\s\S]*?height:\s*42%;/, "Joystick knob must scale proportionally with large joystick");
  assert.match(css, /#el-chat\s+\.imvu-bubble-feed\s*\{[^}]*height:\s*auto\s*!important/, "Chat bubble feed must clear legacy fixed 104px #chat-log height so bubbles never clip");
  assert.match(css, /body\.mobile-ui\s+#el-chat\s+\.imvu-input-bar\s*\{[^}]*min-height:\s*clamp\(56px/, "Mobile chat input bar must be tall and responsive");
  assert.match(css, /body\.mobile-ui\s+#el-chat\s+\.imvu-input-bar\s+input\s*\{[^}]*height:\s*clamp\(42px[\s\S]*?font-size:\s*clamp\(16px/, "Mobile chat text input must be >=42px tall and >=16px font (no iOS zoom)");

  // 3. New right-of-chat large unique action dock must exist with unique themes & bespoke SVG icons
  assert.ok(html.includes('id="mob-action-dock"'), "#mob-action-dock must exist in index.html");
  assert.ok(html.includes('id="mob-dock-rail"'), "#mob-dock-rail must exist inside #mob-action-dock");
  const dockStart = html.indexOf('id="mob-action-dock"');
  const dockEnd = html.indexOf("</nav>", dockStart);
  assert.ok(dockStart > 0 && dockEnd > dockStart, "#mob-action-dock <nav> must be well-formed");
  const dockHtml = html.slice(dockStart, dockEnd);

  const themeMatches = [...dockHtml.matchAll(/data-dock-theme="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(themeMatches.length, 14, `Expected 14 large unique dock buttons, got ${themeMatches.length}`);
  assert.equal(
    new Set(themeMatches).size,
    themeMatches.length,
    "Every mobile dock button must have a unique data-dock-theme"
  );

  const svgCount = (dockHtml.match(/<svg\b/g) ?? []).length;
  assert.equal(svgCount, themeMatches.length, "Every mobile dock button must include a unique inline SVG icon");

  // Required feature hooks and PvP/Skill-Tree isolation attributes remain intact
  for (const requiredAttr of [
    'id="mob-btn-wish"',
    'id="mob-btn-pose"',
    'id="mob-btn-photo"',
    'id="mob-btn-lobby"',
    'data-mob-win="win-bag"',
    'data-mob-win="win-shop"',
    'data-mob-win="win-worlds"',
    'data-mob-win="win-companions"',
    'data-mob-win="win-sparring"',
    'data-mob-win="win-guild"',
    'data-mob-win="win-skill"',
    'data-mob-win="win-pvp"',
    'data-mob-win="win-server"',
    'data-mob-win="win-help"',
  ]) {
    assert.ok(dockHtml.includes(requiredAttr), `Mobile action dock must include ${requiredAttr}`);
  }

  // 4. Dock CSS must sit to the right of bottom-center chat, size large buttons, and hide in fullscreen overlays
  const dockRuleMatch = css.match(/#mob-action-dock\s*\{([^}]+)\}/);
  assert.ok(dockRuleMatch, "#mob-action-dock CSS rule must exist");
  assert.match(dockRuleMatch[1], /left:\s*calc\(50vw\s*\+\s*var\(--mob-chat-w/, "#mob-action-dock must anchor strictly to the right of bottom-center chat with shared gap");
  assert.match(dockRuleMatch[1], /bottom:\s*var\(--mob-edge-b/, "#mob-action-dock must anchor at bottom alongside chat");
  assert.match(dockRuleMatch[1], /align-items:\s*flex-end/, "#mob-action-dock must anchor to the far right edge to maximize breathing room from bottom-center chat");
  assert.match(css, /body\.lobby-mode\s+#mob-action-dock/, "#mob-action-dock must hide in lobby-mode");
  assert.match(css, /body\.boutique-open\s+#mob-action-dock/, "#mob-action-dock must hide in boutique-open");
  assert.match(css, /body\.bag-costume-preview\s+#mob-action-dock/, "#mob-action-dock must hide in bag-costume-preview");
  assert.match(css, /body\.photo-mode-active\s+#mob-action-dock/, "#mob-action-dock must hide in photo-mode-active");
  assert.match(css, /body\.sparring-open\s+#mob-action-dock/, "#mob-action-dock must hide in sparring-open");
  assert.match(css, /body\.sparring-open\s+#el-chat\.imvu-chat\s*\{[^}]*transform:\s*none\s*!important/, "Sparring chat override must clear mobile center transform");
});
