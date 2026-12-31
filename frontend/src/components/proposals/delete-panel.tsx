import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { api, keys, type Proposal } from "@/lib/api";

/** For the owner of a proposal that was never submitted. */
export function DeletePanel({ proposal, busy }: { proposal: Proposal; busy: boolean }) {
  const { id, version, revision } = proposal;
  const confirm = useConfirm();
  const router = useRouter();
  const queryClient = useQueryClient();
  const deleted = useRef(false);
  const waiting = !proposal.actions.includes("delete");
  const what = revision > 1 ? "revision" : "proposal";
  const company = proposal.intake.company_name;

  // Only once the page has closed: until then it would ask the server for the proposal again.
  useEffect(
    () => () => {
      if (!deleted.current) return;
      const its = [keys.proposal(id), keys.history(id), keys.callNotes(id), keys.files(`/proposals/${id}/files`)];
      for (const queryKey of its) queryClient.removeQueries({ queryKey });
    },
    [id, queryClient],
  );

  async function remove() {
    const confirmed = await confirm({
      title: company ? `Delete the ${what} for ${company}?` : `Delete this ${what}?`,
      body: (
        <>
          <p>Its text, details, call notes and supporting files are erased. This can&apos;t be undone.</p>
          {revision > 1 && <p>Only revision {revision} is deleted. What the client was already sent stays.</p>}
        </>
      ),
      confirmLabel: `Delete ${what}`,
      cancelLabel: `Keep ${what}`,
      workingLabel: "Deleting…",
      tone: "danger",
      failureTitle: "It wasn't deleted",
      success: revision > 1 ? "Revision deleted" : "Proposal deleted",
      run: () => api.deleteProposal(id, version),
    });
    if (!confirmed) return;
    deleted.current = true;
    void queryClient.invalidateQueries({ queryKey: keys.proposals });
    // Not push: going back would open a proposal that no longer exists.
    router.replace("/");
  }

  return (
    <section aria-labelledby="delete" className="space-y-3 rounded-md border border-line bg-surface px-5 py-4">
      <h2 id="delete" className="text-lg font-semibold">
        Delete this {what}
      </h2>
      <p id="delete-hint" className="text-sm text-muted">
        {waiting
          ? "The AI is working on this. You can delete it when that's done."
          : "You can delete it until you submit it for approval. After that it's kept."}
      </p>
      <Button variant="secondary" aria-describedby="delete-hint" disabled={waiting || busy} onClick={remove}>
        Delete {what}
      </Button>
    </section>
  );
}
