"use client";

import { useQuery } from "@tanstack/react-query";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { FailureNotice } from "@/components/ui/notice";
import { api, ApiError, keys, type User } from "@/lib/api";
import { leaveTo, useConfirmLeaving } from "@/lib/unsaved";

const UserContext = createContext<User | null>(null);

export function useUser(): User {
  const user = use(UserContext);
  if (!user) throw new Error("useUser must be used inside SignedIn");
  return user;
}

export function SignedIn({ children }: { children: ReactNode }) {
  // Checked once per load. Re-checking later could redirect away from unsaved typing.
  const me = useQuery({ queryKey: keys.me, queryFn: api.me, staleTime: Infinity, refetchOnReconnect: false });
  const confirmLeaving = useConfirmLeaving();
  const [signOutError, setSignOutError] = useState<Error | null>(null);
  const signedOut = me.error instanceof ApiError && me.error.status === 401;

  useEffect(() => {
    if (signedOut) window.location.replace("/login");
  }, [signedOut]);

  async function signOut() {
    // Before the session ends, so staying really means staying.
    if (!(await confirmLeaving())) return;
    try {
      await api.logout();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setSignOutError(error instanceof Error ? error : new Error("Try again."));
        return;
      }
    }
    leaveTo("/login"); // A full load, which drops all in-memory data.
  }

  if (me.error && !signedOut) {
    return (
      <main className="mx-auto max-w-2xl p-6">
        <FailureNotice
          title="The app didn't load"
          error={me.error}
          action={<Button onClick={() => me.refetch()}>Try again</Button>}
        />
      </main>
    );
  }
  if (!me.data) return <p className="p-6 text-muted">Loading…</p>;

  return (
    <UserContext value={me.data}>
      <AppHeader user={me.data} onSignOut={signOut} />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        {signOutError && <FailureNotice title="You're still signed in" error={signOutError} />}
        {children}
      </main>
    </UserContext>
  );
}
