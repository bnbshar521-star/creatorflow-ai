// Bounded provider fan-out and per-isolate circuit breakers for Cloudflare Workers.
export function createSearchProviderGateway({
  concurrency = 2,
  failureLimit = 3,
  cooldownMs = 30000,
  now = () => Date.now()
} = {}) {
  const states = new Map();

  async function run(tasks, options = {}) {
    const requested = Number(options.concurrency || concurrency);
    const limit = Math.max(1, Math.min(16, Math.floor(requested) || 1));
    const results = new Array(tasks.length);
    let cursor = 0;

    async function worker() {
      while (true) {
        const index = cursor++;
        if (index >= tasks.length) return;
        const task = tasks[index];
        const name = String(task?.name || "unnamed-provider");
        const previous = states.get(name) || { failures: 0, openUntil: 0 };
        if (previous.openUntil > now()) {
          results[index] = { status: "rejected", reason: new Error("provider circuit open") };
          continue;
        }
        try {
          if (typeof task?.run !== "function") throw new Error("provider task missing run function");
          const value = await task.run();
          if (value == null || (Array.isArray(value) && value.length === 0)) {
            throw new Error("provider returned no usable candidates");
          }
          states.set(name, { failures: 0, openUntil: 0 });
          results[index] = { status: "fulfilled", value };
        } catch (error) {
          // Shared capacity pressure is not an upstream provider outage.
          if (error?.code === "PROVIDER_CAPACITY") {
            results[index] = { status: "rejected", reason: error };
            continue;
          }
          const failures = previous.failures + 1;
          states.set(name, {
            failures,
            openUntil: failures >= failureLimit ? now() + cooldownMs : 0
          });
          results[index] = { status: "rejected", reason: error };
        }
      }
    }

    const workerCount = Math.min(limit, Math.max(1, tasks.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  function snapshot() {
    return [...states.entries()].map(([name, state]) => ({
      name,
      failures: state.failures,
      circuitOpen: state.openUntil > now(),
      retryAfterMs: Math.max(0, state.openUntil - now())
    }));
  }

  return { run, snapshot };
}
