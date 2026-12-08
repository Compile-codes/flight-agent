import type { Metadata } from "next";
import { Geist_Mono, Host_Grotesk } from "next/font/google";
import { AccountMenu } from "@/components/Account";
import { NavLinks } from "@/components/NavLinks";
import Link from "next/link";
import "./globals.css";

const host = Host_Grotesk({ variable: "--font-host", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Flight Agent: search, compare and track flights",
  description: "Search flights with a form or in plain English, compare ranked offers and track prices.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${host.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="relative z-20 border-b border-line/70 bg-paper/70 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-5 sm:py-3.5">
            <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap text-lg font-semibold tracking-tight sm:text-xl">
              <span aria-hidden className="h-4 w-4 rounded-full bg-[radial-gradient(circle_closest-side,var(--color-cream),var(--color-amber)_45%,var(--color-ember))]" />
              flight agent
            </Link>
            <NavLinks />
            <a href="/site/index.html" className="ml-auto hidden whitespace-nowrap text-sm text-muted hover:text-ink lg:block">About the project</a>
            <AccountMenu />
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-muted">
            <p>Prices from Duffel test mode and the mock provider are demo data. Booking isn&apos;t available yet.</p>
            <a href="/site/index.html" className="underline-offset-4 hover:text-ink hover:underline">How it works</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
