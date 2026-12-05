import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
// Crop the transparent padding with CSS; keep the original official logo asset.
function Wordmark({ height, className }: { height: number; className?: string }) {
  return <span role="img" aria-label="nowww" className={cn("inline-block shrink-0 bg-foreground", className)} style={{ width: height * 1199 / 180, height, maskImage: "url(/nowww-logo.png)", maskRepeat: "no-repeat", maskSize: `${height * 1250 / 180}px ${height * 1250 / 180}px`, maskPosition: `${-height * 30 / 180}px ${-height * 532 / 180}px` }} />;
}
export function Logo({ height = 24, href = "/", className, size }: { height?: number; href?: string; className?: string; showWordmark?: boolean; size?: number }) {
  return <Link href={href} className={cn("inline-flex items-center rounded-lg", className)} aria-label="nowww home"><Wordmark height={Math.min(size || height, 24)} /></Link>;
}
export function LogoHero({ className, height = 50 }: { className?: string; width?: number; height?: number; priority?: boolean }) { return <Wordmark height={Math.min(height, 50)} className={className} />; }
export function LogoMark({ size = 44, className, priority = false }: { size?: number; className?: string; priority?: boolean }) { return <Image src="/nowww-icon.png" alt="nowww" width={size} height={size} className={cn("shrink-0 rounded-[22%] object-cover", className)} priority={priority}/>; }
export function LogoLockup({ className }: { className?: string }) { return <div className={cn("flex justify-center",className)}><Wordmark height={36}/></div>; }
