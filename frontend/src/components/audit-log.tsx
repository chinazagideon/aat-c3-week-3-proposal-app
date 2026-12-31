"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "@/components/signed-in";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { api, keys, type LogEntry, type LogKind } from "@/lib/api";
import { formatTime, logDetails, logTitle } from "@/lib/labels";

const KINDS: Record<LogKind, string> = {
  all: "Everything",
  proposals: "Proposals",
  accounts: "Accounts and roles",
  sign_in: "Signing in",
  settings: "AI settings and library",
};

export function AuditLog() {
  const { roles } = useUser();
  const everything = roles.includes("MANAGER");
  // Explains the page to anyone else. The server refuses them on its own.
  if (!everything && !roles.includes("ADMIN")) {
    return <Notice tone="warn" title="Only managers and admins can open this page" />;
  }
  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-muted">
          {everything
            ? "Everything that happened, newest first. Nobody can change or delete it here."
            : "What happened to accounts and settings, newest first. Managers also see proposals."}
        </p>
      </div>
      <Entries kinds={(Object.keys(KINDS) as LogKind[]).filter((kind) => everything || kind !== "proposals")} />
    </>
  );
}

function Entries({ kinds }: { kinds: LogKind[] }) {
  const [kind, setKind] = useState<LogKind>("all");
  const [person, setPerson] = useState("");
  const log = useInfiniteQuery({
    queryKey: keys.auditLog(kind, person),
    queryFn: ({ pageParam }) => api.auditLog(kind, person, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.next_before,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
  });
  const entries = log.data?.pages.flatMap((page) => page.items) ?? [];
  const people = log.data?.pages[0]?.people ?? [];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Show">
          {(control) => (
            <select {...control} value={kind} onChange={(event) => setKind(event.target.value as LogKind)}>
              {kinds.map((name) => (
                <option key={name} value={name}>
                  {KINDS[name]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Person">
          {(control) => (
            <select {...control} value={person} onChange={(event) => setPerson(event.target.value)}>
              <option value="">Anyone</option>
              {people.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {log.error && (
        <FailureNotice
          title="The log didn't load"
          error={log.error}
          action={<Button onClick={() => (log.data ? log.fetchNextPage() : log.refetch())}>Try again</Button>}
        />
      )}
      {log.isPending && <p className="text-muted">Loading…</p>}
      {log.data && entries.length === 0 && (
        <p role="status" className="rounded-md border border-line bg-surface px-4 py-10 text-center text-muted">
          Nothing here yet.
        </p>
      )}
      {entries.length > 0 && (
        <ol
          className={`divide-y divide-line rounded-md border border-line bg-surface ${log.isPlaceholderData ? "opacity-60" : ""}`}
        >
          {entries.map((entry) => (
            <Entry key={entry.id} entry={entry} />
          ))}
        </ol>
      )}
      {log.hasNextPage && (
        <Button
          variant="secondary"
          disabled={log.isFetchingNextPage || log.isPlaceholderData}
          onClick={() => log.fetchNextPage()}
        >
          {log.isFetchingNextPage ? "Loading…" : "Show older entries"}
        </Button>
      )}
    </>
  );
}

function Entry({ entry }: { entry: LogEntry }) {
  const details = logDetails(entry);
  return (
    <li className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
      <div className="wrap-anywhere min-w-0 space-y-0.5">
        <p>
          <span className="font-medium">{logTitle(entry)}</span>
          {entry.actor_name && <span className="text-muted">, by {entry.actor_name}</span>}
        </p>
        {entry.proposal && (
          <p>
            <Link href={`/proposals/${entry.proposal.id}`} className="text-brand underline-offset-4 hover:underline">
              {entry.proposal.company_name || "Untitled proposal"}
            </Link>
          </p>
        )}
        {entry.proposal_deleted && entry.event !== "proposal.deleted" && <p className="text-muted">A deleted proposal</p>}
        {details && <p className="text-muted">{details}</p>}
      </div>
      <time dateTime={entry.at} className="text-muted">
        {formatTime(entry.at)}
      </time>
    </li>
  );
}
