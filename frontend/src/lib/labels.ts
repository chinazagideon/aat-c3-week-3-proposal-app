import type { AccountState, AiTask, Intake, LogEntry, Outcome, Origin, Role, Status } from "./api";
import { MAX_VALID_DAYS } from "./offer";

type Tone = "neutral" | "busy" | "warn" | "danger" | "good";

export const STATUS: Record<Status, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  EXTRACTING: { label: "Reading notes", tone: "busy" },
  AWAITING_VERIFICATION: { label: "Check details", tone: "warn" },
  GENERATING: { label: "Generating", tone: "busy" },
  GENERATION_FAILED: { label: "Generation failed", tone: "danger" },
  IN_REVIEW: { label: "In review", tone: "neutral" },
  PENDING_APPROVAL: { label: "Waiting for approval", tone: "warn" },
  APPROVED: { label: "Approved", tone: "good" },
  DELIVERING: { label: "Sending", tone: "busy" },
  DELIVERY_FAILED: { label: "Sending failed", tone: "danger" },
  DELIVERY_UNCERTAIN: { label: "Check delivery", tone: "warn" },
  SENT: { label: "Sent", tone: "good" },
};

export const ROLE: Record<Role, string> = {
  SALESPERSON: "Salesperson",
  APPROVER: "Approver",
  MANAGER: "Manager",
  ADMIN: "Admin",
};

export const roleNames = (roles: Role[]) => roles.map((role) => ROLE[role]).join(", ");

export const PROVIDER: Record<string, string> = { anthropic: "Anthropic (Claude)", openai: "OpenAI" };

export const ORIGIN: Record<Origin, string> = {
  ai: "Written by AI",
  ai_proposed: "Suggested by AI, check closely",
  entered: "Exactly as you entered it",
  copied: "Copied from the form, check closely",
  template: "Standard text",
  missing: "Missing",
  edited: "Edited by hand",
};

export const OUTCOME: Record<Outcome, { label: string; tone: Tone }> = {
  WON: { label: "Won", tone: "good" },
  LOST: { label: "Lost", tone: "neutral" },
  NO_DECISION: { label: "No decision", tone: "neutral" },
};

/** Why a proposal is on the "needs attention" list, and how pressing that is. */
export const REASON: Record<string, { label: string; tone: Tone }> = {
  delivery_failed: { label: "The email wasn't sent", tone: "danger" },
  delivery_uncertain: { label: "Check whether the client got it", tone: "danger" },
  bounced: { label: "The email didn't reach the client", tone: "danger" },
  no_approver: { label: "Nobody can approve this", tone: "danger" },
  owner_away: { label: "Its owner can't work on it. Move it", tone: "danger" },
  changes_requested: { label: "The approver asked for changes", tone: "warn" },
  generation_failed: { label: "The draft wasn't generated", tone: "warn" },
  notes_failed: { label: "The call notes weren't read", tone: "warn" },
  check_details: { label: "Check the details from your call notes", tone: "warn" },
  ready_to_send: { label: "Approved and ready to send", tone: "good" },
  expired_unsent: { label: "The offer ended before it was sent", tone: "warn" },
  expiring: { label: "The offer ends soon", tone: "warn" },
  expired: { label: "The offer ended. What did the client decide?", tone: "neutral" },
  approval_overdue: { label: "Waiting more than a working day", tone: "danger" },
  approval_waiting: { label: "Waiting for your decision", tone: "warn" },
};

/** Suggested by the AI, so the salesperson must say they checked it. */
export const NEEDS_CHECK = ["project_scope", "recommended_approach", "client_needs"];
/** May be blank, and is then left out of the proposal. */
export const OPTIONAL_SECTIONS = ["success_measures"];

const EVENTS: Record<string, string> = {
  "proposal.created": "Proposal created",
  "proposal.received": "Created from a call transcript",
  "proposal.transferred": "Moved to another salesperson",
  "proposal.deleted": "Proposal deleted",
  "proposal.details_changed": "Details changed",
  "file.added": "File added",
  "file.removed": "File removed",
  "extraction.requested": "Reading call notes started",
  "extraction.succeeded": "Details filled in from call notes",
  "extraction.failed": "Call notes weren't read",
  "extraction.conflict_resolved": "Difference with call notes settled",
  "generation.requested": "Draft requested",
  "generation.succeeded": "Draft generated",
  "generation.failed": "Generation failed",
  "template.started": "Draft started from a template, without AI",
  "draft.unlocked": "Earlier draft unlocked after a failed generation",
  "content.section_edited": "Section edited",
  "content.section_rewritten": "Section rewritten by AI",
  "content.details_synced": "Price or timeline updated in the draft",
  "content.section_checked": "Section checked",
  "content.section_unchecked": "Section check taken back",
  "outcome.recorded": "Outcome recorded",
  "rewrite.requested": "Section rewrite requested",
  "rewrite.succeeded": "Section rewrite finished",
  "rewrite.failed": "Section rewrite failed",
  "approval.requested": "Submitted for approval",
  "approval.withdrawn": "Taken back from approval",
  "approval.approved": "Approved",
  "approval.rejected": "Changes requested",
  "approval.cancelled": "Approval cancelled",
  "delivery.requested": "Sending started",
  "delivery.resent_by_person": "Sent again after checking",
  "delivery.accepted": "Email accepted for delivery",
  "delivery.confirmed_by_person": "Confirmed as received",
  "delivery.failed": "Sending failed",
  "delivery.uncertain": "Delivery unclear",
  "email.accepted": "Email on its way",
  "email.delivered": "Email delivered",
  "email.delayed": "Email delayed",
  "email.bounced": "Email bounced",
  "email.complained": "Email marked as spam",
  "email.failed": "Email failed",
  "link.revoked": "Client link turned off",
  "revision.created": "Revision started",
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.login_failed": "Failed sign-in",
  "auth.link_requested": "Password link asked for on the sign-in page",
  "auth.password_chosen": "New password chosen",
  "auth.link_made_on_server": "Password link made on the server",
  "people.added": "Account added",
  "people.changed": "Account changed",
  "people.link_sent": "Password link sent",
  "people.password_reset": "Password set by an admin",
  "role.requested": "Role asked for",
  "role.request_cancelled": "Role request taken back",
  "role.confirmed": "Role confirmed",
  "role.declined": "Role declined",
  "role.granted_on_server": "Role given on the server",
  "settings.model_changed": "AI model changed",
};

const LAST_EVENT: Record<string, string> = {
  accepted: "On its way to the client's inbox.",
  delivered: "Delivered to the client's inbox.",
  delayed: "Delayed. The client's mail server hasn't taken it yet.",
  bounced: "Bounced. It didn't reach the client, so check the address.",
  complained: "The client marked it as spam.",
  failed: "It didn't reach the client.",
};
export const DELIVERY_PROBLEMS = ["bounced", "complained", "failed"];

export const deliveryLabel = (event: string | null) =>
  (event && LAST_EVENT[event]) || "Accepted for delivery. We don't know yet whether it arrived.";

const ACCESS: Record<string, string> = { page: "Opened the page", pdf: "Loaded the PDF", download: "Downloaded the PDF" };
export const accessLabel = (kind: string) => ACCESS[kind] ?? kind;

export const eventLabel = (event: string) => EVENTS[event] ?? event;

const ACCOUNT_STATE: Record<AccountState, string> = { ACTIVE: "Active", SUSPENDED: "Suspended", OFF: "Turned off" };
export const AI_TASK: Record<AiTask, string> = {
  extraction: "Reading call notes",
  generation: "Writing drafts",
  regeneration: "Rewriting one section",
};

export function logTitle({ event, about_name, proposal, proposal_deleted, moved_from, moved_to }: LogEntry): string {
  if (moved_to) return `Moved from ${moved_from} to ${moved_to}`;
  if (event === "auth.login_failed") return `Failed sign-in, ${about_name ?? "with an email that has no account"}`;
  // Files outside a proposal belong to the company library.
  if (!proposal && !proposal_deleted && event.startsWith("file.")) return `Company library: ${eventLabel(event).toLowerCase()}`;
  return about_name ? `${eventLabel(event)}, ${about_name}` : eventLabel(event);
}

/** What the entry adds to its title, if anything. */
export function logDetails({ event, details }: LogEntry): string {
  const { role, roles, changed, state, by, reason, task, before, after, outcome } = details;
  const parts: string[] = [];
  if (role) parts.push(ROLE[role]);
  if (event === "people.added" && roles) parts.push(`Roles: ${roleNames(roles) || "none yet"}`);
  if (changed?.includes("name")) parts.push("New name");
  if (changed?.includes("roles") && roles) parts.push(`Roles now: ${roleNames(roles) || "none"}`);
  if (changed?.includes("state") && state) parts.push(ACCOUNT_STATE[state]);
  if (task) parts.push(AI_TASK[task]);
  if (before?.model && after?.model && before.model !== after.model) parts.push(`${before.model} to ${after.model}`);
  if (before && after && before.fallback_model !== after.fallback_model) {
    parts.push(`Backup: ${after.fallback_model ?? "none"}`);
  }
  if (event === "outcome.recorded") parts.push(outcome ? OUTCOME[outcome].label : "Cleared");
  // Typed on the server, so it shows who they said they were.
  if (by) parts.push(`Name given: ${by}`);
  if (reason) parts.push(`Reason: ${reason}`);
  return parts.join(". ");
}

export const EMPTY_INTAKE: Intake = {
  client_name: "",
  client_email: "",
  company_name: "",
  date_of_call: null,
  salesperson_name: "",
  client_needs_summary: "",
  project_scope: "",
  goals_and_objectives: "",
  recommended_services: "",
  milestones: [],
  proposed_timeline: "",
  currency: "",
  price_items: [],
  payments: [],
  support_items: [],
  estimated_pricing: "",
  valid_days: MAX_VALID_DAYS,
};

export type IntakeField = keyof Intake;
/** Fields that are one piece of text. */
export type TextField = Exclude<
  IntakeField,
  "milestones" | "currency" | "price_items" | "payments" | "support_items" | "valid_days"
>;

export const REQUIRED: readonly TextField[] = [
  "client_name",
  "client_email",
  "company_name",
  "salesperson_name",
  "client_needs_summary",
];

/** What must be known before any text goes to a provider, so it can be hidden. */
export const IDENTITY: readonly TextField[] = ["client_name", "client_email", "company_name", "salesperson_name"];

export const formatTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** Median waits. Nobody plans around minutes, or tenths of a long wait. */
export function formatHours(hours: number): string {
  if (hours < 1) return "Under 1 hour";
  const [amount, unit] = hours < 48 ? [Math.round(hours), "hour"] : [Math.round(hours / 24), "day"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

/** Short enough for a table. */
export const formatDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date(iso));

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(new Date(iso));
