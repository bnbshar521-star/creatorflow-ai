import test from "node:test";
import assert from "node:assert/strict";
import { createSearchProviderGateway } from "../functions/lib/search-provider-gateway.js";

test("provider gateway never exceeds configured concurrency", async () => {
  let active = 0;
  let peak = 0;
  const gateway = createSearchProviderGateway({ concurrency: 2 });
  const tasks = Array.from({ length: 8 }, (_, index) => ({
    name: "provider-" + index,
    run: async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active -= 1;
      return ["ok"];
    }
  }));
  const results = await gateway.run(tasks);
  assert.equal(peak, 2);
  assert.equal(results.filter(item => item.status === "fulfilled").length, 8);
});

test("provider circuit opens after repeated failures and skips calls during cooldown", async () => {
  let now = 1000;
  let calls = 0;
  const gateway = createSearchProviderGateway({ failureLimit: 2, cooldownMs: 5000, now: () => now });
  const failing = [{ name: "flaky", run: async () => { calls += 1; throw new Error("unavailable"); } }];
  await gateway.run(failing);
  await gateway.run(failing);
  assert.equal(calls, 2);
  assert.equal(gateway.snapshot()[0].circuitOpen, true);
  await gateway.run(failing);
  assert.equal(calls, 2);
  now += 5001;
  await gateway.run(failing);
  assert.equal(calls, 3);
});

test("successful provider call resets its circuit failure count", async () => {
  let fail = true;
  const gateway = createSearchProviderGateway({ failureLimit: 3 });
  const task = { name: "recovering", run: async () => {
    if (fail) throw new Error("temporary outage");
    return ["result"];
  } };
  await gateway.run([task]);
  fail = false;
  await gateway.run([task]);
  assert.equal(gateway.snapshot()[0].failures, 0);
  assert.equal(gateway.snapshot()[0].circuitOpen, false);
});
