/**
 * Who runs this RoomFit and the services it uses, as shown on the privacy page.
 * Fill these in before anyone else uses the site: while any of the operator's
 * details is missing, the page says it is a draft and shows the gaps.
 */
export const OPERATOR = {
  /** The person or company responsible for the data, e.g. "Example Ltd". */
  name: null as string | null,
  /** Where to send privacy questions and deletion requests. */
  contact: null as string | null,
  /** Postal address, as privacy law in many countries requires. */
  address: null as string | null,
  /** When this policy took effect, e.g. "1 January 2027". */
  effectiveDate: null as string | null,
  /** How long the database backups keep deleted data, e.g. "7 days". */
  backupRetention: null as string | null,
  /** How long the hosting provider keeps server logs, e.g. "7 days". */
  logRetention: null as string | null,
};

/** The services that handle data for RoomFit (docs/07-deployment.md). Change with the hosting. */
export const PROCESSORS: { name: string; does: string; where: string }[] = [
  { name: "Render", does: "Runs the website and the API, and keeps their server logs", where: "Frankfurt, Germany" },
  { name: "Neon", does: "Hosts the database: your account, rooms, history and saved pieces", where: "The region chosen for the database" },
  { name: "Cloudflare R2", does: "Stores photos, after location and camera details are removed", where: "Chosen automatically by Cloudflare" },
  { name: "Auth0 (Okta)", does: "Handles sign-in, including your password if you use one", where: "Your Auth0 tenant's region" },
];

export const isDraft = () => Object.values(OPERATOR).some((value) => value === null);
