"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import type { Role, User } from "@/lib/api";
import { roleNames } from "@/lib/labels";
import { hasUnsaved, useConfirmLeaving } from "@/lib/unsaved";

const PAGES: { href: string; label: string; roles: Role[] }[] = [
  { href: "/", label: "Proposals", roles: ["SALESPERSON", "APPROVER", "MANAGER"] },
  { href: "/role-requests", label: "Role requests", roles: ["MANAGER"] },
  { href: "/library", label: "Company library", roles: ["ADMIN"] },
  { href: "/ai-settings", label: "AI settings", roles: ["ADMIN"] },
  { href: "/people", label: "People", roles: ["ADMIN"] },
  { href: "/audit-log", label: "Audit log", roles: ["MANAGER", "ADMIN"] },
];

/** A proposal belongs to the home page, which lists them all. */
function isCurrent(href: string, pathname: string) {
  const within = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return href === "/" ? pathname === "/" || within("/proposals") : within(href);
}

/** One row on wide screens. On narrow ones everything but the name of the app is behind a Menu button. */
export function AppHeader({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const confirmLeaving = useConfirmLeaving();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const pages = PAGES.filter((page) => page.roles.some((role) => user.roles.includes(role)));
  const roles = roleNames(user.roles);

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    menuButton.current?.focus();
  }

  /** For a link's onNavigate, which can't wait for an answer: stop it, ask, then go. */
  async function askFirst(event: { preventDefault: () => void }, href: string) {
    if (!hasUnsaved()) return;
    event.preventDefault();
    if (await confirmLeaving()) router.push(href);
    // On a narrow screen the link they pressed is hidden again with the menu, so it can't have focus back.
    else menuButton.current?.focus();
  }

  return (
    <header className="border-b border-line bg-surface" onKeyDown={closeOnEscape}>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-8 px-4 lg:flex-nowrap">
        <Link
          href="/"
          onClick={() => setOpen(false)}
          onNavigate={(event) => askFirst(event, "/")}
          className="flex min-h-14 shrink-0 items-center gap-1.5 font-semibold hover:text-brand"
        >
          Koya Talent <span className="font-normal text-muted">Proposals</span>
        </Link>
        <button
          ref={menuButton}
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen(!open)}
          className="-mr-3 inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium hover:bg-canvas lg:hidden"
        >
          <MenuIcon open={open} />
          Menu
        </button>
        <div
          id={menuId}
          className={`${open ? "flex" : "hidden"} w-full min-w-0 flex-col gap-3 border-t border-line py-3 lg:flex lg:w-auto lg:flex-1 lg:flex-row lg:items-center lg:justify-between lg:gap-6 lg:border-t-0 lg:py-0`}
        >
          {pages.length > 0 && (
            <nav aria-label="Main" className="lg:shrink-0">
              <ul className="flex flex-col gap-1 lg:flex-row">
                {pages.map(({ href, label }) => {
                  const current = isCurrent(href, pathname);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={current ? (pathname === href ? "page" : "true") : undefined}
                        onClick={() => setOpen(false)}
                        onNavigate={(event) => askFirst(event, href)}
                        className={`flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors lg:min-h-9 ${
                          current ? "bg-brand-soft text-brand-strong" : "text-muted hover:bg-canvas hover:text-ink"
                        }`}
                      >
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          )}
          <div className="flex min-w-0 items-center justify-between gap-2 border-line text-sm not-first:border-t not-first:pt-3 lg:ml-auto lg:not-first:border-t-0 lg:not-first:pt-0">
            <div className="min-w-0 px-3 leading-tight lg:px-0 lg:text-right">
              <p className="truncate font-medium" title={user.name}>
                {user.name}
              </p>
              {roles && (
                <p className="truncate text-xs text-muted" title={roles}>
                  {roles}
                </p>
              )}
            </div>
            <div className="shrink-0 lg:-mr-4">
              <Button variant="quiet" onClick={onSignOut}>
                Sign out
              </Button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path d={open ? "m5 5 10 10M15 5 5 15" : "M3 5.5h14M3 10h14M3 14.5h14"} />
    </svg>
  );
}
