import type { ReactNode } from "react";

/** The frame around signing in and choosing a password. */
export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4 py-12">
      <div className="space-y-1">
        <p className="text-sm font-medium text-brand">Koya Talent</p>
        <h1 className="text-2xl font-semibold">{title}</h1>
      </div>
      {children}
    </main>
  );
}

export const authLinkClass = "inline-flex min-h-10 items-center text-sm font-medium text-brand underline-offset-4 hover:underline";
