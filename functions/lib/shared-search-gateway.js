export class SharedProviderCapacityError extends Error {
  constructor(message = "Shared provider capacity is busy or unavailable.") {
    super(message); this.name = "SharedProviderCapacityError"; this.code = "PROVIDER_CAPACITY";
  }
}
export async function withSharedProviderLease(gateway, provider, run, ttlMs = 15000) {
  if (!gateway) return run();
  let lease;
  let lastCapacityError;
  // A short retry absorbs brief shard contention without bypassing the
  // shared quota or sending uncontrolled traffic directly to search providers.
  for (let attempt = 0; attempt < 3 && !lease; attempt++) {
    try {
      const response = await gateway.fetch("https://search-gateway.internal/lease", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, ttlMs })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.ok) {
        lease = data;
        break;
      }
      lastCapacityError = new SharedProviderCapacityError();
      if (attempt < 2) {
        const retryAfter = Math.max(100, Math.min(500, Number(data?.retryAfterMs) || 250));
        await new Promise(resolve => setTimeout(resolve, retryAfter));
      }
    } catch (error) {
      if (error?.code === "PROVIDER_CAPACITY") {
        lastCapacityError = error;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250));
      } else {
        lastCapacityError = new SharedProviderCapacityError();
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
  }
  if (!lease) throw lastCapacityError || new SharedProviderCapacityError();
  try { return await run(); }
  finally {
    if (lease?.leaseId) {
      try {
        await gateway.fetch("https://search-gateway.internal/release", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, shard: lease.shard, leaseId: lease.leaseId })
        });
      } catch { /* Durable Object lease expiry is the recovery safety net. */ }
    }
  }
}
