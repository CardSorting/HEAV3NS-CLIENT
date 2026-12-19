import assert from "node:assert/strict";
import test from "node:test";

import { InputController } from "../src/input/inputController.ts";
import {
  INITIAL_RELEASE_POLICY,
  resolveEffectiveCombatEnabled,
  resolveEffectivePvpEligible,
  resolveEffectivePvpRestrictionReason,
} from "../src/releaseConfig.ts";

test("ADR-0009 INITIAL_RELEASE_POLICY disables PvP, Z/X attacks, and skills across all heroes", () => {
  assert.equal(INITIAL_RELEASE_POLICY.initialReleasePvpDisabled, true);
  assert.equal(INITIAL_RELEASE_POLICY.combatActionsEnabled, false);
  assert.equal(INITIAL_RELEASE_POLICY.pvpQueueEnabled, false);

  // Even heroes whose individual profile allows combat/PvP MUST resolve to disabled under initial release
  assert.equal(resolveEffectiveCombatEnabled(true), false);
  assert.equal(resolveEffectiveCombatEnabled(false), false);
  assert.equal(resolveEffectivePvpEligible(true), false);
  assert.equal(resolveEffectivePvpEligible(false), false);

  const reason = resolveEffectivePvpRestrictionReason(null);
  assert.ok(reason && /ADR-0009/i.test(reason), `Expected ADR-0009 restriction reason, got: ${reason}`);
});

test("InputController enforces ADR-0009 lock: blocks Z/X, skills, and awakening while preserving walk/dash/jump", () => {
  const input = new InputController();
  input.setAttacksAndSkillsDisabled(!INITIAL_RELEASE_POLICY.combatActionsEnabled);
  input.setSlotBindings([0, 0, 0, 0, 0, 0, 0, 0]);

  input.setVirtualMove(1, false, 100);
  input.queueJump();
  input.queueAttack("z");
  input.queueAttack("x");
  input.triggerHudSlot(1);
  input.triggerHudSlot(5);
  input.queueAwake();

  const frame = input.sample(1 / 60, 0);
  assert.equal(frame.move_x, 1, "Village walk locomotion must remain enabled");
  assert.equal(frame.jump, true, "Village jump locomotion must remain enabled");
  assert.equal(frame.attack_z, false, "Z attack must be strictly blocked on initial release");
  assert.equal(frame.attack_x, false, "X attack must be strictly blocked on initial release");
  assert.equal(frame.skill_slot, 0, "Skill activation must be strictly blocked on initial release");
  assert.equal(frame.awake, false, "Awakening must be strictly blocked on initial release");
});
