/**
 * Automated unit tests for the Factory-Pattern Elsword HUD (`web/src/hud/`):
 *   1. `HudWidgetFactory` default widget registry (all 9 widgets), override, unregister & error safety
 *   2. `HudEventBus` typed pub/sub delivery, unsubscribe, and clear behavior
 *   3. `ElswordHud` facade lifecycle (`mount`, `update`, `dispose`, `getWidget`, event emission)
 *      using an injected custom `HudWidgetFactory` (proving zero DOM coupling in core orchestration)
 */
import assert from "node:assert/strict";
import test from "node:test";

import { HudEventBus } from "../src/hud/hudEventBus.ts";
import {
  createDefaultHudWidgetFactory,
  DEFAULT_HUD_WIDGET_ORDER,
  HudWidgetFactory,
} from "../src/hud/hudWidgetFactory.ts";
import { ElswordHud } from "../src/ui/elswordHud.ts";

test("HudWidgetFactory registers all 7 modular PvP HUD widgets by default (QuickSlots & QuestLog removed)", () => {
  const factory = createDefaultHudWidgetFactory();
  assert.deepEqual(factory.getRegisteredIds(), [...DEFAULT_HUD_WIDGET_ORDER]);
  assert.equal(factory.getRegisteredIds().length, 7);
  assert.equal(factory.has("quickSlotBar"), false, "QuickSlots must be removed for PvP client");
  assert.equal(factory.has("questLog"), false, "QuestLog must be removed for PvP client");

  for (const id of DEFAULT_HUD_WIDGET_ORDER) {
    assert.equal(factory.has(id), true);
    const widget = factory.create(id);
    assert.equal(widget.id, id);
    assert.equal(typeof widget.mount, "function");
  }

  assert.throws(() => factory.create("nonExistentWidget"), /unknown HUD widget/i);
});

test("HudWidgetFactory supports custom widget overrides, subset profiles, and deduplication", () => {
  const factory = new HudWidgetFactory(false);
  factory.register("alpha", () => ({ id: "alpha", mount() {} }));
  factory.register("beta", () => ({ id: "beta", mount() {} }));
  factory.register("gamma", () => ({ id: "gamma", mount() {} }));

  const subset = factory.createAll(["beta", "alpha", "beta"]);
  assert.deepEqual(
    subset.ordered.map((w) => w.id),
    ["beta", "alpha"]
  );
  assert.equal(subset.byId.size, 2);

  assert.equal(factory.unregister("gamma"), true);
  assert.equal(factory.has("gamma"), false);
});

test("HudEventBus delivers typed events, supports unsubscribe, and clears cleanly", () => {
  const bus = new HudEventBus();
  const received = [];

  const off = bus.on("chat:append", (payload) => received.push(payload));
  assert.equal(bus.listenerCount("chat:append"), 1);

  bus.emit("chat:append", { line: "Hello Ruben", category: "normal" });
  assert.equal(received.length, 1);
  assert.equal(received[0].line, "Hello Ruben");

  off();
  assert.equal(bus.listenerCount("chat:append"), 0);
  bus.emit("chat:append", { line: "Ignored", category: "system" });
  assert.equal(received.length, 1);

  bus.on("combo:updated", () => {});
  assert.equal(bus.listenerCount(), 1);
  bus.clear();
  assert.equal(bus.listenerCount(), 0);
});

test("ElswordHud facade delegates mount, events, update, and dispose to factory-created widgets", () => {
  const events = [];
  let mountedCount = 0;
  let updateTicks = 0;
  let disposedCount = 0;
  let lastWindowToggle = null;
  let lastIdentity = null;

  const customFactory = new HudWidgetFactory(false);
  customFactory
    .register("statusPlate", () => ({
      id: "statusPlate",
      mount(ctx) {
        mountedCount += 1;
        ctx.bus.on("stats:changed", ({ stats }) => events.push(`stats:${stats.maxHp}`));
        ctx.bus.on("chat:append", ({ line }) => events.push(`chat:${line}`));
      },
      applyCharacterProfile(profile, nick, cls, lv) {
        lastIdentity = `${profile.id}:${nick}:${cls}:${lv}`;
      },
      update(_pose, _dt) {
        updateTicks += 1;
      },
      dispose() {
        disposedCount += 1;
      },
    }))
    .register("windowManager", () => ({
      id: "windowManager",
      mount() {
        mountedCount += 1;
      },
      toggleWindow(id) {
        lastWindowToggle = id;
      },
      closeWindows() {
        lastWindowToggle = null;
      },
      dispose() {
        disposedCount += 1;
      },
    }));

  const noop = () => {};
  const hud = new ElswordHud(
    {
      onSkill: noop,
      onAwake: noop,
      onSwapSkillBar: noop,
      onRefillMp: noop,
      onMpDelta: noop,
      onToggleRail: noop,
    },
    customFactory
  );

  assert.equal(mountedCount, 2);
  assert.deepEqual(hud.getWidgetIds(), ["statusPlate", "windowManager"]);
  assert.ok(hud.getWidget("statusPlate"));

  hud.applyCharacterStats({
    maxHp: 14500,
    physAtk: 1800,
    physDef: 900,
    magAtk: 1100,
    magDef: 700,
    critPct: 22,
    speedPct: 108,
  });
  hud.appendChat("Factory online", "system");
  hud.toggleWindow("win-bag");
  hud.applyCharacterProfile(
    {
      id: "elesis",
      meshes: { portraitUrl: "/staging/assets/lobby/btn_elesis.png", cutinUrl: "/staging/assets/lobby/cutin_elesis.png" },
      skills: { clipToDisplayName: { SP2a_FlameGeyser: "Wild Shock" } },
      capabilities: { supportsArmageddonBuff: false, hasCustomCutinByClip: false },
    },
    "CrimsonRed",
    "Free Knight",
    1
  );
  hud.update({}, 0.016);

  assert.deepEqual(events, ["stats:14500", "chat:Factory online"]);
  assert.equal(lastWindowToggle, "win-bag");
  assert.equal(lastIdentity, "elesis:CrimsonRed:Free Knight:1");
  assert.equal(updateTicks, 1);

  hud.closeWindows();
  assert.equal(lastWindowToggle, null);

  hud.dispose();
  assert.equal(disposedCount, 2);
  assert.equal(hud.bus.listenerCount(), 0);
});
