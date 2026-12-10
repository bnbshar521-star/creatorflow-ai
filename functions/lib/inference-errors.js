// Normalize provider quota and rate-limit errors across wording variations.
// Keep this independent of Cloudflare runtime so it can be unit-tested in Node.
export function isInferenceQuotaError(error) {
  const message = String(error?.message || error || "");
  return /(?:\b4006\b|daily.{0,40}\b(?:free|fee|usage|quota)?\s*allocat(?:ion|ed)\b|\b(?:free|fee).{0,30}\ballocat(?:ion|ed)\b|\bquota.{0,30}\b(?:exceed|limit|exhaust)|\busage.{0,30}\b(?:limit|exceed|exhaust)|rate.?limit)/i.test(message);
}
