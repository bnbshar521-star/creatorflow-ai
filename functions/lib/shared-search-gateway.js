export class SharedProviderCapacityError extends Error {
  constructor(message = "Shared provider capacity is busy or unavailable.") {
    super(message); this.name = "SharedProviderCapacityError"; this.code = "PROVIDER_CAPACITY";
  }
}
export async function withSharedProviderLease(gateway, provider, run, ttlMs = 15000) {
  if (!gateway) return run();
  let lease;
  try {
    const response = await gateway.fetch("https://search-gateway.internal/lease", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, ttlMs })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok) throw new SharedProviderCapacityError();
    lease = data;
  } catch (error) {
    if (error?.code === "PROVIDER_CAPACITY") throw error;
    throw new SharedProviderCapacityError();
  }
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
