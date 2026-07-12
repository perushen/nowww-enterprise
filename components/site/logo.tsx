import Image from "next/image";
import Link from "next/link";

export function Logo({
  size = 36,
  showWordmark = true,
  href = "/",
}: {
  size?: number;
  showWordmark?: boolean;
  href?: string;
}) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <Image
        src="/nowww-icon.png"
        alt="nowww"
        width={size}
        height={size}
        className="rounded-xl object-cover"
        priority
      />
      {showWordmark && (
        <span className="text-xl font-bold tracking-tighter">nowww</span>
      )}
    </Link>
  );
}
