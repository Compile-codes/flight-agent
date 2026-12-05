"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Flights" },
  { href: "/trips", label: "Saved trips" },
  { href: "/trackers", label: "Price alerts" },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-0.5 text-[0.8125rem] sm:gap-1 sm:text-sm">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors sm:px-3 ${active ? "bg-raised text-ink ring-1 ring-line" : "text-muted hover:text-ink"}`}>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
