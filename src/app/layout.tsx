import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "../components/logout-button.tsx";
import type { Role } from "../server/db.ts";
import { currentUser } from "../server/page.ts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Linden Street Clinic", template: "%s | Linden Street Clinic" },
  description: "Book a visit online. A demonstration project; the clinic is fictional.",
};

const OWN_PAGE: Record<Role, { href: string; label: string }> = {
  patient: { href: "/appointments", label: "My appointments" },
  doctor: { href: "/schedule", label: "My schedule" },
  admin: { href: "/admin", label: "Administration" },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <header className="site-header">
          <Link className="brand" href="/">
            Linden Street Clinic
          </Link>
          <nav aria-label="Main">
            {user ? (
              <>
                <Link href={OWN_PAGE[user.role].href}>{OWN_PAGE[user.role].label}</Link>
                <LogoutButton />
              </>
            ) : (
              <>
                <Link href="/login">Sign in</Link>
                <Link href="/register">Register</Link>
              </>
            )}
          </nav>
        </header>
        <main id="content" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          Demonstration project. The clinic, doctors and patients are fictional, and no money is taken.
        </footer>
      </body>
    </html>
  );
}
