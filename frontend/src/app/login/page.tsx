"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { AuthPage, authLinkClass } from "@/components/auth-page";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FailureNotice } from "@/components/ui/notice";
import { PasswordInput } from "@/components/ui/password-input";
import { api } from "@/lib/api";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => api.login(email, password),
    // A full load, so nothing from an earlier session stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- drops all in-memory data
    onSuccess: () => window.location.assign("/"),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    login.mutate();
  }

  return (
    <AuthPage title="Sign in to Proposals">
      {login.error && <FailureNotice title="You're not signed in" error={login.error} />}
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          {(control) => (
            <input
              {...control}
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label="Password">
          {(control) => (
            <PasswordInput
              {...control}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" disabled={login.isPending || login.isSuccess}>
          {login.isPending || login.isSuccess ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <Link href="/forgot-password" className={authLinkClass}>
        Forgot your password?
      </Link>
    </AuthPage>
  );
}
