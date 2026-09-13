/**
 * A merchant's logo, or their initial when they have none.
 *
 * The logo is shown exactly as the brand publishes it: contained, never cropped
 * or stretched. White logos sit on a dark tile, because on a light one they are
 * simply invisible. The image is decorative here — the merchant's name is always
 * written beside it — so it carries no alt text of its own.
 */
export function MerchantLogo({
  name,
  logoUrl,
  onDark,
  size = "md",
}: {
  name: string;
  logoUrl?: string | null;
  onDark?: boolean;
  size?: "md" | "lg";
}) {
  if (!logoUrl) {
    return (
      <span className={"merchant-logo merchant-logo-" + size + " is-empty"} aria-hidden>
        {name.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  return (
    <span className={"merchant-logo merchant-logo-" + size + (onDark ? " on-dark" : "")} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- next/image would proxy and cache the brand's logo onto our infrastructure; referencing it leaves it under their control */}
      <img src={logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </span>
  );
}
