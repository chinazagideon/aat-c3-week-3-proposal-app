"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, useSyncExternalStore, type SubmitEvent } from "react";
import { AuthPage, authLinkClass } from "@/components/auth-page";
import { Button, buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { api, ApiError } from "@/lib/api";

const MIN_LENGTH = 12;

function onHashChange(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

/** The link's secret comes after the "#", which browsers never send to a server. Null until the page has loaded. */
function useLinkToken() {
  return useSyncExternalStore(
    onHashChange,
    () => window.location.hash.slice(1),
    () => null,
  );
}

export function SetPassword() {
  const token = useLinkToken();
  return (
    <AuthPage title="Choose a password">
      {token === null ? <p className="text-muted">Loading…</p> : token ? <Choose key={token} token={token} /> : <DeadLink />}
    </AuthPage>
  );
}

function DeadLink() {
  return (
    <>
      <Notice tone="warn" title="This link doesn't work">
        <p>It has expired, was already used, or wasn&apos;t copied in full.</p>
      </Notice>
      <Link href="/forgot-password" className={authLinkClass}>
        Get a new link
      </Link>
    </>
  );
}

const isDead = (error: Error | null) => error instanceof ApiError && error.detail.code === "LINK_NOT_ACTIVE";

function Choose({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  // Checked once, so nobody thinks up a password for a link that is already dead.
  const link = useQuery({
    queryKey: ["password-link", token],
    queryFn: () => api.passwordLink(token),
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
  const save = useMutation({ mutationFn: () => api.choosePassword(token, password) });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  if (save.isSuccess) {
    return (
      <>
        <Notice tone="info" title="Your password is saved">
          <p>You were signed out everywhere else.</p>
        </Notice>
        <Link href="/login" className={buttonClass()}>
          Sign in
        </Link>
      </>
    );
  }
  if (isDead(link.error) || isDead(save.error)) return <DeadLink />;
  if (link.error) {
    return (
      <FailureNotice
        title="The link wasn't checked"
        error={link.error}
        action={<Button onClick={() => link.refetch()}>Try again</Button>}
      />
    );
  }
  if (!link.data) return <p className="text-muted">Loading…</p>;
  return (
    <>
      {save.error && <FailureNotice title="Your password wasn't saved" error={save.error} />}
      <form onSubmit={submit} className="space-y-4">
        {/* Shown so password managers save the right account, and so people see whose it is. */}
        <Field label="Email">
          {(control) => <input {...control} type="email" autoComplete="username" readOnly value={link.data.email} />}
        </Field>
        <Field label="New password" hint={`At least ${MIN_LENGTH} characters. A few random words work well.`}>
          {(control) => (
            <input
              {...control}
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={MIN_LENGTH}
              maxLength={256}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand"
            checked={visible}
            onChange={(e) => setVisible(e.target.checked)}
          />
          Show password
        </label>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save password"}
        </Button>
      </form>
    </>
  );
}
