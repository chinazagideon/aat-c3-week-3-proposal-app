"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { AuthPage, authLinkClass } from "@/components/auth-page";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const ask = useMutation({ mutationFn: () => api.forgotPassword(email) });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    ask.mutate();
  }

  return (
    <AuthPage title="Choose a new password">
      {ask.isSuccess ? (
        <Notice tone="info" title="Check your email">
          <p className="wrap-anywhere">
            If {email} has an account, we&apos;ve emailed it a link. It works once, for an hour. If it doesn&apos;t arrive, look in
            your spam folder or ask an admin.
          </p>
        </Notice>
      ) : (
        <>
          <p className="text-muted">Enter the email you sign in with, and we&apos;ll send you a link.</p>
          {ask.error && <FailureNotice title="No link was sent" error={ask.error} />}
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
            <Button type="submit" disabled={ask.isPending}>
              {ask.isPending ? "Sending…" : "Email me a link"}
            </Button>
          </form>
        </>
      )}
      <Link href="/login" className={authLinkClass}>
        Back to sign in
      </Link>
    </AuthPage>
  );
}
