"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session";

const NAV: { href: string; label: string; signedIn?: boolean; admin?: boolean }[] = [
  { href: "/", label: "Flights" },
  { href: "/trips", label: "Saved trips" },
  { href: "/trackers", label: "Price alerts" },
  { href: "/history", label: "History", signedIn: true },
  { href: "/admin", label: "Admin", admin: true },
];

export function NavLinks() {
  const path = usePathname();
  const { session } = useSession();
  const links = NAV.filter((n) => (!n.signedIn || session) && (!n.admin || session?.user.is_admin));
  return (
    <nav aria-label="Main" className="order-last -mx-1 flex w-full min-w-0 gap-0.5 sm:order-none sm:w-auto overflow-x-auto px-1 text-[0.8125rem] [scrollbar-width:none] sm:gap-1 sm:text-sm">
      {links.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-full px-2 py-1.5 transition-colors sm:px-3 ${active ? "bg-raised text-ink ring-1 ring-line" : "text-muted hover:text-ink"}`}>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
