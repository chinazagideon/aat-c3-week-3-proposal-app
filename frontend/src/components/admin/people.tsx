"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AdminOnly } from "@/components/admin/admin-only";
import { useUser } from "@/components/signed-in";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, keys, type AccountState, type Person, type Role } from "@/lib/api";
import { formatTime, ROLE, roleNames } from "@/lib/labels";

const ROLES = Object.keys(ROLE) as Role[];
/** Getting one of these back takes a manager. */
const CONFIRMED_ROLES: Role[] = ["APPROVER", "MANAGER"];
const NOT_SENT = {
  email_off: "Email isn't set up yet.",
  address_refused: "We can't email this address. It's made up, or not on the approved list.",
};

export function People() {
  return (
    <AdminOnly>
      <h1 className="text-2xl font-semibold">People</h1>
      <Accounts />
    </AdminOnly>
  );
}

function Accounts() {
  const people = useQuery({ queryKey: keys.people, queryFn: api.people, refetchOnMount: "always" });
  if (people.error) {
    return (
      <FailureNotice
        title="The accounts didn't load"
        error={people.error}
        action={<Button onClick={() => people.refetch()}>Try again</Button>}
      />
    );
  }
  if (!people.data) return <p className="text-muted">Loading…</p>;
  return (
    <div className="space-y-8">
      <ul className="divide-y divide-line rounded-md border border-line bg-surface">
        {people.data.map((person) => (
          <PersonRow key={person.id} person={person} />
        ))}
      </ul>
      <AddPerson />
    </div>
  );
}

function PersonRow({ person }: { person: Person }) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const own = useUser().id === person.id;
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.people });
  const update = useMutation({ mutationFn: api.updatePerson, onSettled: refresh });
  const busy = update.isPending;
  const waiting = person.requests.filter((request) => request.state === "PENDING");
  const declined = person.requests.filter((request) => request.state === "DECLINED");
  // A role that waits for a manager counts as ticked, so other changes don't take the request back.
  const ticked = [...person.roles, ...waiting.map((request) => request.role)];

  const setState = (state: AccountState) => ({ ...person, roles: ticked, state });

  // Easy to reverse, so it doesn't ask.
  function turnOn() {
    update.mutate(setState("ACTIVE"), { onSuccess: () => toast(`${person.name} can sign in again`) });
  }
  function suspend() {
    void confirm({
      title: `Suspend ${person.name}?`,
      body: <p>They are signed out now and can&apos;t sign in. Links their clients have keep working.</p>,
      confirmLabel: "Suspend",
      workingLabel: "Suspending…",
      tone: "danger",
      failureTitle: "This wasn't changed",
      success: `${person.name} is suspended`,
      run: () => update.mutateAsync(setState("SUSPENDED")),
    });
  }
  function turnOff() {
    void confirm({
      title: `Turn off ${person.name}'s account?`,
      body: <p>They can&apos;t sign in after this.</p>,
      confirmLabel: "Turn off account",
      workingLabel: "Turning off…",
      tone: "danger",
      failureTitle: "This wasn't changed",
      success: `${person.name}'s account is off`,
      run: () => update.mutateAsync(setState("OFF")),
    });
  }
  function sendLink() {
    void confirm({
      title: `Email ${person.name} a password link?`,
      body: (
        <p className="wrap-anywhere">
          It goes to {person.email}, works once and lasts an hour.
          {person.has_password && " Their current password keeps working until they choose a new one."}
        </p>
      ),
      confirmLabel: "Send link",
      workingLabel: "Sending…",
      failureTitle: "No link was sent",
      success: `A link is on its way to ${person.name}`,
      run: () => api.sendPasswordLink(person.id),
    });
  }
  function changeRoles(roles: Role[]) {
    const lost = person.roles.find((role) => CONFIRMED_ROLES.includes(role) && !roles.includes(role));
    if (!lost) {
      update.mutate({ ...person, roles });
      return;
    }
    void confirm({
      title: `Remove the ${ROLE[lost]} role from ${person.name}?`,
      body: <p>This takes effect now. To give it back, a manager has to confirm it.</p>,
      confirmLabel: "Remove role",
      workingLabel: "Removing…",
      tone: "danger",
      failureTitle: "This wasn't changed",
      success: `${person.name} no longer has the ${ROLE[lost]} role`,
      run: () => update.mutateAsync({ ...person, roles }),
    });
  }

  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="break-words font-medium">
            {person.name}
            {own && <span className="font-normal text-muted"> (you)</span>}
            {person.state === "SUSPENDED" && <span className="font-normal text-warn"> (suspended)</span>}
            {person.state === "OFF" && <span className="font-normal text-muted"> (turned off)</span>}
            {person.state === "ACTIVE" && !person.has_password && (
              <span className="font-normal text-muted"> (no password yet)</span>
            )}
          </p>
          <p className="break-all text-sm text-muted">{person.email}</p>
        </div>
        {own ? (
          <span className="text-sm text-muted">{roleNames(person.roles) || "No role"}. Another admin can change your account.</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Roles
              legend={`Roles of ${person.name}`}
              legendHidden
              value={ticked}
              disabled={busy}
              onChange={changeRoles}
            />
            {person.state === "ACTIVE" && (
              <Button variant="quiet" disabled={busy} onClick={sendLink}>
                Send password link
              </Button>
            )}
            {person.state === "ACTIVE" ? (
              <Button variant="quiet" disabled={busy} onClick={suspend}>
                Suspend
              </Button>
            ) : (
              <Button variant="quiet" disabled={busy} onClick={turnOn}>
                Turn on
              </Button>
            )}
            {person.state !== "OFF" && (
              <Button variant="quiet" disabled={busy} onClick={turnOff}>
                Turn off
              </Button>
            )}
          </div>
        )}
      </div>
      {waiting.map((request) => (
        <p key={request.role} className="text-sm text-warn">
          {ROLE[request.role]} is waiting for a manager to confirm, until {formatTime(request.expires_at)}.
        </p>
      ))}
      {declined.map((request) => (
        <p key={request.role} className="break-words text-sm text-muted">
          {ROLE[request.role]} was declined by {request.decided_by}: {request.reason}
        </p>
      ))}
      {update.error && <FailureNotice title="This wasn't changed" error={update.error} />}
    </li>
  );
}

interface RolesProps {
  legend: string;
  legendHidden?: boolean;
  value: Role[];
  disabled?: boolean;
  onChange: (roles: Role[]) => void;
}

/** Any mix of roles, but never none: the last one ticked stays ticked. */
function Roles({ legend, legendHidden, value, disabled, onChange }: RolesProps) {
  return (
    <fieldset className="space-y-1">
      <legend className={legendHidden ? "sr-only" : "text-sm font-medium"}>{legend}</legend>
      <div className="flex flex-wrap gap-x-4">
        {ROLES.map((role) => {
          const held = value.includes(role);
          return (
            <label key={role} className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-brand"
                checked={held}
                disabled={disabled || (held && value.length === 1)}
                onChange={() => onChange(held ? value.filter((other) => other !== role) : [...value, role])}
              />
              {ROLE[role]}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const BLANK = { name: "", email: "", roles: ["SALESPERSON"] as Role[] };

function AddPerson() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [details, setDetails] = useState(BLANK);
  const add = useMutation({
    mutationFn: () => api.addPerson(details),
    onSuccess: ({ person, not_sent }) => {
      setDetails(BLANK);
      if (!not_sent) toast(`${person.name} was added. A link to choose a password is on its way`);
      void queryClient.invalidateQueries({ queryKey: keys.people });
    },
  });
  const wrong = add.error instanceof ApiError ? (add.error.detail.fields ?? []) : [];
  const errorFor = (field: string) => (wrong.some((item) => item.field === field) ? "Check this." : undefined);

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h2 className="text-lg font-semibold">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" error={errorFor("name")}>
          {(control) => (
            <input
              {...control}
              required
              maxLength={200}
              autoComplete="off"
              value={details.name}
              onChange={(event) => setDetails({ ...details, name: event.target.value })}
            />
          )}
        </Field>
        <Field label="Email" error={errorFor("email")}>
          {(control) => (
            <input
              {...control}
              type="email"
              required
              maxLength={254}
              autoComplete="off"
              value={details.email}
              onChange={(event) => setDetails({ ...details, email: event.target.value })}
            />
          )}
        </Field>
        <Roles legend="Roles" value={details.roles} onChange={(roles) => setDetails({ ...details, roles })} />
      </div>
      <p className="text-sm text-muted">They get an email with a link to choose their password. Approver and Manager start once a manager confirms them. Taking a role away is immediate.</p>
      {add.data?.not_sent && (
        <Notice tone="warn" title={`${add.data.person.name} was added, but no password link was sent`}>
          <p>{NOT_SENT[add.data.not_sent]} Someone with server access can make a link instead.</p>
        </Notice>
      )}
      {add.error && <FailureNotice title="The account wasn't added" error={add.error} />}
      <Button type="submit" disabled={add.isPending}>
        {add.isPending ? "Adding…" : "Add person"}
      </Button>
    </form>
  );
}
