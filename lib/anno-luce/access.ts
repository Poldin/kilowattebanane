export type SnapshotAccess =
  | { kind: "anonymous" }
  | { kind: "owner"; forecastId: string; userId: string }
  | { kind: "denied" };

export type ShareAccess =
  | { kind: "public"; forecastId: string; snapshotId: string }
  | { kind: "missing" };

/** Owner pages are private. Anonymous snapshots stay readable by URL. */
export function decideSnapshotAccess(options: {
  owned: { forecastId: string; userId: string } | null;
  viewerUserId: string | null;
}): SnapshotAccess {
  if (!options.owned) return { kind: "anonymous" };
  if (options.viewerUserId && options.viewerUserId === options.owned.userId) {
    return { kind: "owner", forecastId: options.owned.forecastId, userId: options.owned.userId };
  }
  return { kind: "denied" };
}

export function decideShareAccess(options: {
  shareId: string;
  row: { forecastId: string; snapshotId: string; publicShareId: string | null } | null;
}): ShareAccess {
  if (!options.row || !options.row.publicShareId) return { kind: "missing" };
  if (options.row.publicShareId !== options.shareId) return { kind: "missing" };
  return { kind: "public", forecastId: options.row.forecastId, snapshotId: options.row.snapshotId };
}

export function canWriteOwnedForecast(options: {
  ownerUserId: string;
  viewerUserId: string | null;
}) {
  return Boolean(options.viewerUserId && options.viewerUserId === options.ownerUserId);
}

const PUBLIC_FORBIDDEN = [
  "email",
  "user_id",
  "account_id",
  "update_token",
  "webhook_url",
  "webhook",
  "link_code",
  "unsubscribe_token",
];

function collectKeys(value: unknown, keys: Set<string>) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    keys.add(key.toLowerCase());
    collectKeys(child, keys);
  }
}

/** Public share payload must not carry account or secret fields. */
export function publicSharePayloadSafe(payload: unknown) {
  const keys = new Set<string>();
  collectKeys(payload, keys);
  return PUBLIC_FORBIDDEN.every((key) => !keys.has(key));
}
