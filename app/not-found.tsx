import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-bg px-6 text-center text-white">
      <p className="text-sm font-semibold uppercase tracking-widest text-primary">
        404
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-3 text-gray-400">
        That route does not exist on nowww.
      </p>
      <div className="mt-8 flex gap-3">
        <Link href="/">
          <Button>Home</Button>
        </Link>
        <Link href="/order">
          <Button variant="outline">Order</Button>
        </Link>
      </div>
    </div>
  );
}
