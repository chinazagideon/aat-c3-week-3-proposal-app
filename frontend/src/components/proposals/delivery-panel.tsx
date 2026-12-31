import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { FailureNotice, Notice } from "@/components/ui/notice";
import { api, keys, type Delivery, type Proposal, type ProposalOutline, type Submission } from "@/lib/api";
import { accessLabel, DELIVERY_PROBLEMS, deliveryLabel, formatDate, formatTime } from "@/lib/labels";
import { useProposalAction } from "./use-proposal-action";

export function DeliveryPanel({ proposal, submission }: { proposal: Proposal; submission: Submission }) {
  const router = useRouter();
  const confirm = useConfirm();
  const action = useProposalAction<Proposal | ProposalOutline>((result) => {
    if (result.id !== proposal.id) router.push(`/proposals/${result.id}`);
  });
  const { id, version, status, failure } = proposal;
  const can = (name: Proposal["actions"][number]) => proposal.actions.includes(name);
  const latest = proposal.deliveries.at(0);
  const trouble = status === "SENT" && DELIVERY_PROBLEMS.includes(latest?.last_event ?? "");

  // It can't be recalled, so they check who gets it first.
  function askToSend(again: boolean) {
    void confirm({
      title: again ? "Send it to the client again?" : "Send this to the client?",
      body: (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">To</dt>
            <dd className="font-medium">{submission.recipient_email}</dd>
            <dt className="text-muted">Company</dt>
            <dd>{proposal.intake.company_name}</dd>
            {submission.valid_until && (
              <>
                <dt className="text-muted">Open until</dt>
                <dd>{formatDate(submission.valid_until)}</dd>
              </>
            )}
          </dl>
          <p>
            {again ? "If the first email did arrive, they'll have two. " : ""}An email can&apos;t be taken back once it&apos;s
            sent.
          </p>
        </>
      ),
      confirmLabel: again ? "Send again" : "Send to client",
      workingLabel: "Sending…",
      failureTitle: "It wasn't sent",
      run: () => action.runAsync(() => (again ? api.resolveDelivery(id, version, "resend") : api.send(id, version))),
    });
  }

  function askToWithdraw() {
    void confirm({
      title: "Take this back to edit?",
      body: <p>That cancels the approval, and it needs approving again.</p>,
      confirmLabel: "Take it back",
      workingLabel: "Taking it back…",
      failureTitle: "It wasn't taken back",
      success: "Approval cancelled. You can edit it again",
      run: () => action.runAsync(() => api.withdraw(id, version)),
    });
  }

  function askToRevoke(delivery: Delivery) {
    void confirm({
      title: "Turn off this link?",
      body: <p>The client won&apos;t be able to open the proposal with it again.</p>,
      confirmLabel: "Turn off link",
      cancelLabel: "Keep link",
      workingLabel: "Turning off…",
      tone: "danger",
      failureTitle: "The link still works",
      success: "Link turned off",
      run: () => action.runAsync(() => api.revokeLink(id, version, delivery.id)),
    });
  }

  return (
    <section aria-label="Delivery" className="space-y-4 rounded-md border border-line bg-surface px-5 py-4">
      <p>
        Approved by {submission.decided_by}
        {submission.decided_at && ` on ${formatTime(submission.decided_at)}`}
      </p>
      {submission.comment && <p className="whitespace-pre-wrap break-words text-sm">{submission.comment}</p>}

      {status === "DELIVERING" && (
        <Notice tone="info" title="Sending…">
          <p>
            {latest?.error_code
              ? "The email service isn't answering properly. We keep trying, and the client won't get it twice."
              : "You can leave this page."}
          </p>
        </Notice>
      )}
      {failure && (status === "DELIVERY_FAILED" || status === "DELIVERY_UNCERTAIN") && (
        <FailureNotice title={status === "DELIVERY_FAILED" ? "It wasn't sent" : "We're not sure it arrived"} error={failure} />
      )}
      {status === "SENT" && latest && (
        <Notice tone={trouble ? "danger" : "info"} title={`Sent to ${latest.recipient_email}`}>
          <p>{deliveryLabel(latest.last_event)}</p>
          {latest.provider === "simulated" && <p>This is a simulated email. Nothing really left the app.</p>}
        </Notice>
      )}
      {action.error && <FailureNotice title="That didn't work" error={action.error} />}

      {can("send") && (
        <div className="space-y-3">
          <p className="text-sm">
            We&apos;ll email <span className="wrap-anywhere font-medium">{submission.recipient_email}</span> a private link to
            the approved proposal.{" "}
            {submission.valid_until && `The offer is open until ${formatDate(submission.valid_until)}. `}
            Editing the proposal now cancels the approval.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={action.busy} onClick={() => askToSend(false)}>
              {status === "DELIVERY_FAILED" ? "Try sending again" : "Send to client"}
            </Button>
            {can("withdraw") && (
              <Button
                variant="secondary"
                disabled={action.busy}
                onClick={askToWithdraw}
              >
                Take it back to edit
              </Button>
            )}
          </div>
        </div>
      )}
      {can("resolve") && (
        <div className="flex flex-wrap gap-3">
          <Button disabled={action.busy} onClick={() => action.run(() => api.resolveDelivery(id, version, "sent"))}>
            The client has it
          </Button>
          <Button
            variant="secondary"
            disabled={action.busy}
            onClick={() => askToSend(true)}
          >
            They don&apos;t, send it again
          </Button>
        </div>
      )}
      {can("revise") && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={action.busy} onClick={() => action.run(() => api.revise(id, version))}>
            Make a revision
          </Button>
          <span className="text-sm text-muted">What was sent stays as it is. A revision needs its own approval.</span>
        </div>
      )}

      {proposal.deliveries.some((delivery) => delivery.state !== "FAILED") && (
        <ClientLinks
          proposal={proposal}
          busy={action.busy}
          onRevoke={askToRevoke}
        />
      )}
    </section>
  );
}

interface ClientLinksProps {
  proposal: Proposal;
  busy: boolean;
  onRevoke: (delivery: Delivery) => void;
}

function ClientLinks({ proposal, busy, onRevoke }: ClientLinksProps) {
  const accesses = useQuery({
    queryKey: keys.accesses(proposal.id),
    queryFn: () => api.accesses(proposal.id),
    refetchOnMount: "always",
  });
  const canRevoke = proposal.actions.includes("revoke_link");
  const live = proposal.deliveries.filter((delivery) => delivery.state !== "FAILED");
  return (
    <div className="space-y-3 border-t border-line pt-4 text-sm">
      <h2 className="font-medium">Client link</h2>
      {live.map((delivery) => (
        <div key={delivery.id} className="flex flex-wrap items-center justify-between gap-x-4">
          <p>
            {delivery.link_active
              ? `Works until ${formatDate(delivery.link_expires_at)}`
              : delivery.link_revoked_at
                ? `Turned off ${formatTime(delivery.link_revoked_at)}`
                : `Expired ${formatDate(delivery.link_expires_at)}`}
          </p>
          {delivery.link_active && canRevoke && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => onRevoke(delivery)}
            >
              Turn off link
            </Button>
          )}
        </div>
      ))}
      {accesses.error && <FailureNotice title="The visits didn't load" error={accesses.error} />}
      {accesses.data?.length === 0 && <p className="text-muted">Not opened yet.</p>}
      {accesses.data && accesses.data.length > 0 && (
        <>
          <ul className="space-y-1">
            {accesses.data.map((visit) => (
              <li key={visit.id} className="flex flex-wrap justify-between gap-x-4">
                <span>{accessLabel(visit.kind)}</span>
                <span className="text-muted">
                  {visit.browser}, {visit.ip}, {formatTime(visit.at)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted">Email security scanners also open links, so a visit may not be the client.</p>
        </>
      )}
    </div>
  );
}
