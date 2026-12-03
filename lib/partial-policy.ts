/** Reviewable draft policy stays off until the owner enables it after approval. */
export function partialFulfilmentEnabled() {
  return process.env.NOWWW_PARTIAL_FULFILMENT_ENABLED === "true";
}
