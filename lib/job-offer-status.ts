/** Recheck the deadline at click time as well as during the visual countdown. */
export function jobOfferStatus(expiresAt: string | undefined, claimable: boolean, fresh: boolean, now: number) {
  const secondsLeft = expiresAt === undefined ? null : Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  const expired = secondsLeft !== null && (!Number.isFinite(secondsLeft) || secondsLeft === 0);
  return { secondsLeft: expired ? 0 : secondsLeft, expired, canAccept: claimable && fresh && !expired };
}
