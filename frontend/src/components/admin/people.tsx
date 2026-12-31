"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type FormEvent } from "react";
import { AdminOnly } from "@/components/admin/admin-only";
import { useUser } from "@/components/signed-in";
import { Button } from "@/components/ui/button";
import { Chevron } from "@/components/ui/chevron";
import { useConfirm } from "@/components/ui/confirm";
import { Field } from "@/components/ui/field";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { Badge } from "@/components/ui/status-badge";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, keys, type AccountState, type Person, type Role } from "@/lib/api";
import { formatTime, ROLE, roleNames } from "@/lib/labels";
import { useUnsavedWarning } from "@/lib/unsaved";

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
      <AddPerson />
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
  const off = people.data.filter((person) => person.state === "OFF");
  return (
    <>
      <PersonList people={people.data.filter((person) => person.state !== "OFF")} />
      {off.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">Turned off ({off.length})</summary>
          <div className="mt-3">
            <PersonList people={off} />
          </div>
        </details>
      )}
    </>
  );
}

function PersonList({ people }: { people: Person[] }) {
  return (
    <ul className="divide-y divide-line rounded-md border border-line bg-surface">
      {people.map((person) => (
        <PersonRow key={person.id} person={person} />
      ))}
    </ul>
  );
}

/** One line each. The rest opens when it's wanted. */

function PersonRow({ person }: { person: Person }) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  // Null until they tick something, so it follows what is saved.
  const [draft, setDraft] = useState<Role[] | null>(null);
  const own = useUser().id === person.id;
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.people });
  const update = useMutation({ mutationFn: api.updatePerson, onSettled: refresh });
  const busy = update.isPending;
  const waiting = person.requests.filter((request) => request.state === "PENDING");
  const declined = person.requests.filter((request) => request.state === "DECLINED");
  // A role that waits for a manager counts as ticked, so other changes don't take the request back.
  const ticked = [...person.roles, ...waiting.map((request) => request.role)];

  const chosen = draft ?? ticked;
  const changed = chosen.length !== ticked.length || chosen.some((role) => !ticked.includes(role));
  useUnsavedWarning(changed);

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
  function saveRoles() {
    const roles = chosen;
    const lost = person.roles.filter((role) => CONFIRMED_ROLES.includes(role) && !roles.includes(role));
    const asked = roles.some((role) => CONFIRMED_ROLES.includes(role) && !ticked.includes(role));
    const saved = asked ? `Saved. ${person.name}'s new role waits for a manager` : `${person.name}'s roles are saved`;
    if (lost.length === 0) {
      update.mutate(
        { ...person, roles },
        {
          onSuccess: () => {
            setDraft(null);
            toast(saved);
          },
        },
      );
      return;
    }
    const names = lost.map((role) => ROLE[role]).join(" and ");
    void confirm({
      title: `Remove ${names} from ${person.name}?`,
      body: <p>This takes effect now. To give it back, a manager has to confirm it.</p>,
      confirmLabel: "Save roles",
      workingLabel: "Saving…",
      tone: "danger",
      failureTitle: "This wasn't changed",
      success: saved,
      run: async () => {
        await update.mutateAsync({ ...person, roles });
        setDraft(null);
      },
    });
  }

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas"
      >
        <span className="grid min-w-0 flex-1 items-center gap-x-6 gap-y-1 sm:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_minmax(0,2fr)]">
          <span className="min-w-0">
            <span className="wrap-anywhere block font-medium">
              {person.name}
              {own && <span className="font-normal text-muted"> (you)</span>}
            </span>
            <span className="wrap-anywhere block text-sm text-muted">{person.email}</span>
          </span>
          <span className="text-sm">{roleNames(person.roles) || "No role yet"}</span>
          <span className="flex flex-wrap gap-1.5 max-sm:empty:hidden sm:justify-end">
            {changed && !open && <Badge label="Not saved" tone="warn" />}
            {person.state === "SUSPENDED" && <Badge label="Suspended" tone="danger" />}
            {person.state === "ACTIVE" && !person.has_password && <Badge label="No password yet" tone="neutral" />}
            {waiting.length > 0 && <Badge label="Waiting for a manager" tone="warn" />}
          </span>
        </span>
        <Chevron open={open} />
      </button>
      <div id={panelId} hidden={!open} className="space-y-4 border-t border-line px-4 py-4">
        {waiting.map((request) => (
          <p key={request.role} className="text-sm text-warn">
            {ROLE[request.role]} is waiting for a manager to confirm, until {formatTime(request.expires_at)}.
          </p>
        ))}
        {declined.map((request) => (
          <p key={request.role} className="wrap-anywhere text-sm text-muted">
            {ROLE[request.role]} was declined by {request.decided_by}: {request.reason}
          </p>
        ))}
        {own ? (
          <p className="text-sm text-muted">Another admin can change your account.</p>
        ) : (
          <>
            <Roles legend="Roles" value={chosen} disabled={busy} onChange={setDraft} />
            {changed && (
              <div className="space-y-2">
                <p className="text-sm text-muted">
                  Approver and Manager start once a manager confirms them. Other changes are immediate, and sign them out.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={saveRoles}>
                    {busy ? "Saving…" : "Save roles"}
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {update.error && <FailureNotice title="This wasn't changed" error={update.error} />}
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {person.state === "ACTIVE" ? (
                <>
                  <Button variant="secondary" disabled={busy} onClick={sendLink}>
                    Send password link
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={suspend}>
                    Suspend
                  </Button>
                </>
              ) : (
                <Button variant="secondary" disabled={busy} onClick={turnOn}>
                  Turn on
                </Button>
              )}
              {person.state !== "OFF" && (
                <Button variant="secondary" disabled={busy} onClick={turnOff}>
                  Turn off account
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

interface RolesProps {
  legend: string;
  value: Role[];
  disabled?: boolean;
  onChange: (roles: Role[]) => void;
}

/** Any mix of roles, but never none: the last one ticked stays ticked. */
function Roles({ legend, value, disabled, onChange }: RolesProps) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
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
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(BLANK);
  const headingId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const add = useMutation({
    mutationFn: () => api.addPerson(details),
    onSuccess: ({ person, not_sent }) => {
      close();
      if (!not_sent) toast(`${person.name} was added. A link to choose a password is on its way`);
      void queryClient.invalidateQueries({ queryKey: keys.people });
    },
  });

  function close() {
    setOpen(false);
    setDetails(BLANK);
    // The form that had focus is gone.
    requestAnimationFrame(() => opener.current?.focus());
  }

  const wrong = add.error instanceof ApiError ? (add.error.detail.fields ?? []) : [];
  const errorFor = (field: string) => (wrong.some((item) => item.field === field) ? "Check this." : undefined);

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">People</h1>
        {!open && (
          <Button
            ref={opener}
            onClick={() => {
              add.reset();
              setOpen(true);
            }}
          >
            Add person
          </Button>
        )}
      </div>
      {add.data?.not_sent && (
        <Notice tone="warn" title={`${add.data.person.name} was added, but no password link was sent`}>
          <p>{NOT_SENT[add.data.not_sent]} Someone with server access can make a link instead.</p>
        </Notice>
      )}
      {open && (
        <form onSubmit={submit} aria-labelledby={headingId} className="space-y-4 rounded-md border border-line bg-surface px-5 py-4">
          <h2 id={headingId} className="text-lg font-semibold">
            Add a person
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errorFor("name")}>
              {(control) => (
                <input
                  {...control}
                  autoFocus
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
          </div>
          <Roles legend="Roles" value={details.roles} onChange={(roles) => setDetails({ ...details, roles })} />
          <p className="text-sm text-muted">They get an email with a link to choose their password. Approver and Manager start once a manager confirms them.</p>
          {add.error && <FailureNotice title="The account wasn't added" error={add.error} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Adding…" : "Add person"}
            </Button>
            <Button variant="secondary" disabled={add.isPending} onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
