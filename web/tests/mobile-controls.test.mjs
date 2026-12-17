/**
 * Automated Node unit tests for Mobile-First Multi-Touch Desktop Keymapping parity:
 *   - Virtual ←/→ walk & authentic ←←/→→ double-tap Dash
 *   - Dedicated SHIFT Dash hold & ↑ Jump queueing
 *   - Simultaneous touch movement + Z/X attacks + A/S/D/C ↔ Q/W/E/R Space bar swap
 *   - Dynamic Skill Tree slot rebinding through mobile primary 1..4 slots
 */
import assert from "node:assert/strict";
import test from "node:test";
import { InputController } from "../src/input/inputController.ts";
import { evaluateJoystickVector } from "../src/input/touchControls.ts";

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
