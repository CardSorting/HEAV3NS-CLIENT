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
