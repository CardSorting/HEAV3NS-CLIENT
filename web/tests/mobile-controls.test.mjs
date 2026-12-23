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
import {
  computeDockPageMetrics,
  evaluateJoystickVector,
} from "../src/input/touchControls.ts";
import {
  resolveEffectiveCombatEnabled,
  resolveSparringStageCombatEnabled,
} from "../src/releaseConfig.ts";
import {
  DynamicSkillRotator,
  formatCompactSkillLabel,
  partitionSkillsIntoDynamicLanes,
} from "../src/skills/dynamicSkillRotator.ts";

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

  // 3. Compact bottom-right quick dock shows ONLY the 3 most useful daily icons + 1 Full-Window Hub launcher
  assert.ok(html.includes('id="mob-action-dock"'), "#mob-action-dock must exist in index.html");
  assert.ok(html.includes('id="mob-dock-rail"'), "#mob-dock-rail must exist inside #mob-action-dock");
  const dockStart = html.indexOf('id="mob-action-dock"');
  const dockEnd = html.indexOf("</nav>", dockStart);
  assert.ok(dockStart > 0 && dockEnd > dockStart, "#mob-action-dock <nav> must be well-formed");
  const dockHtml = html.slice(dockStart, dockEnd);

  const dockThemes = [...dockHtml.matchAll(/data-dock-theme="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    dockThemes,
    ["wish", "bag", "rooms", "hub"],
    `Expected compact 3+1 dock [wish, bag, rooms, hub], got [${dockThemes.join(", ")}]`
  );
  assert.equal((dockHtml.match(/<svg\b/g) ?? []).length, 4, "Each of the 4 compact dock buttons must include a bespoke inline SVG icon");
  assert.ok(dockHtml.includes('id="mob-btn-wish"'), "Quick dock must include #mob-btn-wish");
  assert.ok(dockHtml.includes('data-mob-win="win-bag"'), "Quick dock must include Wardrobe/Bag");
  assert.ok(dockHtml.includes('data-mob-win="win-sparring"'), "Quick dock must include Story Rooms");
  assert.ok(dockHtml.includes('id="mob-btn-hub"') && dockHtml.includes('data-mob-win="win-hub"'), "Quick dock must include #mob-btn-hub launching #win-hub");

  // 3b. Full-Window Neopets-Style Illustrated Icon Showcase (#win-hub) houses all 15 unique feature tiles (incl. Singular Dungeons)
  const hubStart = html.indexOf('id="win-hub"');
  const hubEnd = html.indexOf('id="win-worlds"', hubStart);
  assert.ok(hubStart > 0 && hubEnd > hubStart, "#win-hub showcase modal must exist in index.html");
  const hubHtml = html.slice(hubStart, hubEnd);

  const hubThemes = [...hubHtml.matchAll(/data-dock-theme="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(hubThemes.length, 14, `Expected 14 illustrated tiles in #win-hub showcase, got ${hubThemes.length}`);
  assert.equal(new Set(hubThemes).size, 14, "Every #win-hub tile must have a unique data-dock-theme");
  assert.equal((hubHtml.match(/<svg\b/g) ?? []).length, 14, "Every #win-hub tile must include a unique inline SVG illustration");
  assert.ok(hubHtml.includes('data-mob-win="win-dungeons"'), "#win-hub must include Singular Dungeons tile");

  // Required feature hooks and PvP/Skill-Tree isolation attributes remain intact across dock + #win-hub
  const combinedNavHtml = `${dockHtml}\n${hubHtml}`;
  for (const requiredAttr of [
    'id="mob-btn-wish"',
    'data-hub-action="wish"',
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
    'data-mob-win="win-help"',
  ]) {
    assert.ok(combinedNavHtml.includes(requiredAttr), `Quick dock + #win-hub must include ${requiredAttr}`);
  }
  assert.equal(html.includes('id="win-server"'), false, "custom server connection modal #win-server must be removed");
  assert.equal(combinedNavHtml.includes('data-mob-win="win-server"'), false, "Server Network hub tile must be removed");
  // Strict zero duplicate DOM IDs between dock and #win-hub
  const allIds = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(allIds).size, allIds.length, "index.html must contain zero duplicate element/SVG IDs");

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
  assert.match(css, /body\.sparring-stage-active\s+#mob-action-dock/, "#mob-action-dock must hide when inside a live 3D Sparring/Roleplay scene");
  assert.match(css, /body\.sparring-open\s+#el-chat\.imvu-chat\s*\{[^}]*transform:\s*none\s*!important/, "Sparring chat override must clear mobile center transform");
});

test("DynamicSkillRotator partitions full hero kits into 3 MP-tiered auto-rotating lanes with post-cast & cooldown rotation", () => {
  const mkSlot = (idx, playable, name, mp, cd, clip, recovered = true) => ({
    hudSlotIndex: idx,
    skillId: 1000 + playable,
    playableSlot: playable,
    name,
    iconUrl: `/staging/assets/ui/icon_${playable}.png`,
    mpCost: mp,
    cooldown: cd,
    recovered,
    recoveredClip: clip,
  });

  const fullDeck = [
    mkSlot(0, 1, "Mega Slash", 100, 6, "SP1_MegaSlash"),
    mkSlot(1, 2, "Assault Slash", 70, 5, "SP1a_AssaultSlash"),
    mkSlot(2, 3, "Flame Geyser", 150, 10, "SP2_FlameGeyser"),
    mkSlot(3, 4, "Roll", 30, 4, "ACT_Roll"),
    mkSlot(4, 5, "Unlimited Blade", 200, 14, "SP2b_UnlimitedBlade"),
    mkSlot(5, 6, "Spiral Blast", 180, 12, "SP2a_SpiralBlast"),
    mkSlot(6, 7, "Armageddon Blade", 300, 22, "SP3a_ArmageddonBlade"),
    mkSlot(7, 8, "Double Slash", 280, 20, "SP3_DoubleSlash"),
  ];

  // Partitioning distributes all 8 skills across 3 MP-ordered lanes with zero empty lanes
  const [flow, burst, ult] = partitionSkillsIntoDynamicLanes(fullDeck);
  assert.equal(flow.length + burst.length + ult.length, 8);
  assert.ok(flow.length >= 2 && burst.length >= 2 && ult.length >= 2);
  assert.ok(Math.max(...flow.map((s) => s.mpCost)) <= Math.min(...burst.map((s) => s.mpCost)));
  assert.ok(Math.max(...burst.map((s) => s.mpCost)) <= Math.min(...ult.map((s) => s.mpCost)));
  assert.equal(ult[0].name, "Armageddon Blade", "Highest-MP iconic finisher leads ULT lane");

  // Sparse kits (1..3 skills) never leave empty lanes and ignore unrecovered skills
  const sparse = partitionSkillsIntoDynamicLanes([
    mkSlot(0, 1, "Quick Strike", 50, 4, "SK_1", true),
    mkSlot(1, 2, "Broken Skill", 100, 8, null, false),
  ]);
  assert.equal(sparse[0].length, 1);
  assert.equal(sparse[1].length, 1);
  assert.equal(sparse[2].length, 1);
  assert.equal(sparse[0][0].name, "Quick Strike");

  const rotator = new DynamicSkillRotator();
  rotator.setDeck(fullDeck);

  const mkPose = (overrides = {}) => ({
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    line_index: 0,
    is_right: true,
    on_ground: true,
    anim_clip: "Wait",
    anim_time: 0,
    anim_speed: 1,
    anim_loop: true,
    udp_state: 0,
    mp: 300,
    max_mp: 300,
    cooldowns: [0, 0, 0, 0, 0, 0, 0, 0],
    hit_count: 0,
    hit_triggered: false,
    attack_active: false,
    is_special_active: false,
    active_action_name: "",
    action_seq: 1,
    awakened_secs: 0,
    armageddon_secs: 0,
    in_hitstun: false,
    ground_slammed: false,
    ...overrides,
  });

  // Initial sync at 300 MP: all 3 lanes ready at 100% charge
  rotator.syncPose(mkPose({ mp: 300 }), 0.016);
  let snaps = rotator.getSnapshots();
  assert.equal(snaps[0].keyLabel, "A");
  assert.equal(snaps[1].keyLabel, "S");
  assert.equal(snaps[2].keyLabel, "D");
  assert.equal(snaps[0].canCast, true);
  assert.equal(snaps[2].active.name, "Armageddon Blade");
  assert.equal(snaps[2].next.name, "Double Slash");

  // Triggering Lane 2 (ULT) returns Armageddon Blade (slot 7); once WASM starts slot 7's cooldown,
  // Lane 2 automatically rotates to Double Slash (slot 8) with incremented rotationSeq!
  const trig = rotator.resolveLaneTrigger(2);
  assert.equal(trig?.playableSlot, 7);
  const prevRotSeq = snaps[2].rotationSeq;
  const rotated = rotator.syncPose(
    mkPose({
      mp: 0,
      action_seq: 2,
      anim_clip: "SP3a_ArmageddonBlade",
      active_action_name: "Armageddon Blade",
      cooldowns: [0, 0, 0, 0, 0, 0, 22, 0],
    }),
    0.016
  );
  assert.equal(rotated, true, "Confirmed cast must rotate lane automatically");
  snaps = rotator.getSnapshots();
  assert.equal(snaps[2].active.name, "Double Slash", "ULT lane must auto-rotate to next finisher");
  assert.equal(snaps[2].rotationSeq, prevRotSeq + 1);
  assert.equal(snaps[2].mpChargePct, 0);
  assert.equal(snaps[2].canCast, false);

  // As MP builds to 140, Double Slash (280 MP) charges smoothly to 50%
  rotator.syncPose(mkPose({ mp: 140, action_seq: 2, cooldowns: [0, 0, 0, 0, 0, 0, 18, 0] }), 0.6);
  snaps = rotator.getSnapshots();
  assert.equal(Math.round(snaps[2].mpChargePct), 50);

  // Cooldown-aware auto-promotion: if Lane 0's active skill is cooling down while another is ready, promote ready skill!
  const lane0Before = snaps[0].active;
  const cdArr = [0, 0, 0, 0, 0, 0, 15, 0];
  cdArr[lane0Before.playableSlot - 1] = 5.0;
  rotator.syncPose(mkPose({ mp: 200, action_seq: 3, cooldowns: cdArr }), 0.6);
  snaps = rotator.getSnapshots();
  assert.notEqual(snaps[0].active.playableSlot, lane0Before.playableSlot, "Ready skill in lane must auto-promote past cooling skill");

  // Compact skill label formatting
  assert.equal(formatCompactSkillLabel("Armageddon Blade"), "Armageddon");
  assert.equal(formatCompactSkillLabel("Flame Geyser"), "Flame Geyser");
  assert.equal(formatCompactSkillLabel("Wind Blade (Lv.20)"), "Wind Blade");
});

test("3D Sparring Room hides town menu dock, restores Avatar + HP/MP status plate & combat arc, and respects hero combat parity", () => {
  // Policy check: Sparring stages enable combat ONLY for combat-parity heroes while keeping Town ADR-0009 lock intact
  assert.equal(resolveEffectiveCombatEnabled(true), false, "Town ADR-0009 lock must stay intact");
  assert.equal(resolveSparringStageCombatEnabled(true), true, "Sparring 3D stage enables combat for combat-parity heroes");
  assert.equal(resolveSparringStageCombatEnabled(false), false, "Town-only showcase heroes (Aisha/Chung/Eve) stay locked");

  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");

  // 1. Combat Status Plate (#el-status) with Hero Avatar, HP/MP bars, Awakening beads & Combo/Cut-in overlays restored
  for (const requiredId of [
    'id="el-status"',
    'class="el-portrait-img"',
    'id="el-char-name"',
    'id="el-hp-fill"',
    'id="el-hp-text"',
    'id="mp-fill"',
    'id="mp-text"',
    'id="el-beads"',
    'id="el-combo"',
    'id="el-cutin"',
  ]) {
    assert.ok(html.includes(requiredId), `Combat status HUD must include ${requiredId}`);
  }

  // 2. Right-hand Combat Arc with Basic Attacks (Z/X), 3 Dynamic Auto-Rotating Skills & Awakening restored
  for (const combatId of [
    'class="mob-right-cluster"',
    'id="touch-z"',
    'id="touch-x"',
    'id="touch-dyn-1"',
    'id="touch-dyn-2"',
    'id="touch-dyn-3"',
    'id="touch-awake"',
  ]) {
    assert.ok(html.includes(combatId), `Sparring combat arc must include ${combatId}`);
  }

  // 3. CSS strictly swaps Town Menu Dock out and Combat HUD in during body.sparring-stage-active
  assert.match(css, /body\.sparring-stage-active\s+#mob-action-dock[\s\S]*?display:\s*none\s*!important/);
  assert.match(css, /body\.sparring-stage-active\s+#el-status[\s\S]*?display:\s*flex/);
  assert.match(css, /body\.sparring-stage-active\s+\.mob-right-cluster[\s\S]*?display:\s*block/);

  // 4. main.ts wires syncSparringStageMode on entry & all exit paths + DynamicSkillRotator
  assert.match(mainSrc, /syncSparringStageMode\(true\)/);
  const disableCalls = mainSrc.match(/syncSparringStageMode\(false\)/g) ?? [];
  assert.ok(disableCalls.length >= 4, `Expected >=4 syncSparringStageMode(false) exit guards, got ${disableCalls.length}`);
  assert.match(mainSrc, /dynamicSkillRotator\.syncPose\(/);
  assert.match(mainSrc, /touchControls\.updateDynamicSkills\(/);
});

test("3-Icon + Full-Window Hub Showcase eliminates mobile dock saturation, fixes quirks doctype, and guarantees collision-free 3D RP Scene header", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  const wmSrc = fs.readFileSync(path.resolve(__dirname, "../src/hud/widgets/utilityWidgets.ts"), "utf8");

  // 0. Strict Standards Mode: index.html must begin cleanly with <!doctype html> (zero stray prefix!)
  assert.ok(html.startsWith("<!doctype html>"), "index.html must start cleanly at byte 0 with <!doctype html>");

  // 1. Single-row 3+1 compact quick dock (zero 2-row 10-icon wall!) + Full-Window Hub Showcase (#win-hub)
  const railMatch = css.match(/\.mob-dock-rail\s*\{([^}]+)\}/);
  assert.ok(railMatch, ".mob-dock-rail rule must exist");
  assert.match(railMatch[1], /display:\s*flex/, ".mob-dock-rail must be single-row flex");
  assert.match(railMatch[1], /flex-wrap:\s*nowrap/, ".mob-dock-rail must not wrap into multiple rows");
  assert.equal(/grid-template-rows:\s*repeat\(2/.test(railMatch[1]), false, ".mob-dock-rail must not stack 2 rows of icons");

  // Full-Window Hub Showcase modal CSS regression guard: .hub-window must NEVER declare display:flex/block (only .hub-window.open)
  const hubWinMatch = css.match(/\.hub-window\s*\{([^}]+)\}/);
  assert.ok(hubWinMatch, ".hub-window CSS rule must exist");
  assert.equal(/\bdisplay\s*:/i.test(hubWinMatch[1]), false, ".hub-window must stay hidden until .open");
  assert.match(css, /\.hub-window\.open\s*\{[^}]*display:\s*flex/, ".hub-window.open must display as flex column");
  assert.match(wmSrc, /"win-hub"/, "WindowManagerWidget must register win-hub");

  // Pure dock paging math helper still works cleanly when a narrow rail overflows
  const flat = computeDockPageMetrics(0, 260, 240);
  assert.equal(flat.scrollable, false);
  assert.equal(flat.currentPage, 1);
  assert.equal(flat.totalPages, 1);

  const page1 = computeDockPageMetrics(0, 180, 740);
  assert.equal(page1.scrollable, true);
  assert.equal(page1.canScrollLeft, false);
  assert.equal(page1.canScrollRight, true);
  assert.equal(page1.currentPage, 1);
  assert.ok(page1.totalPages >= 4);

  const pageLast = computeDockPageMetrics(560, 180, 740);
  assert.equal(pageLast.canScrollLeft, true);
  assert.equal(pageLast.canScrollRight, false);
  assert.equal(pageLast.currentPage, pageLast.totalPages);

  // 2. Collision-free 3D RP/Sparring Scene Header (.sparring-hud-bar) + redundant map pill suppression
  assert.match(css, /body\.sparring-stage-active\s+#mob-top-actions\s+#mob-btn-map\s*\{[^}]*display:\s*none\s*!important/, "3D RP scene must hide redundant top-right map pill");
  assert.match(css, /\.sparring-hud-bar\s*\{[^}]*max-width:\s*calc\(100vw\s*-\s*500px/, "Desktop 3D RP scene banner must be strictly bounded between #el-status and #mob-top-actions");
  assert.match(css, /@media\s*\(max-width:\s*960px\),\s*\(max-height:\s*540px\)\s*\{[\s\S]*?\.sparring-hud-bar\s*\{[^}]*top:\s*calc\(44px[\s\S]*?max-width:\s*calc\(100vw\s*-\s*264px/, "Mobile 3D RP scene banner must sit on Row 2 top-right with zero overlap against #el-status and #mob-top-actions");
  assert.match(css, /body\.lobby-mode\s+#el-sparring-banner[\s\S]*?body\.photo-mode-active\s+#el-sparring-banner[\s\S]*?display:\s*none\s*!important/, "3D RP scene banner must stay hidden in Lobby, RP Room modal, Boutique, Wish Hall & Photo Mode");
});
