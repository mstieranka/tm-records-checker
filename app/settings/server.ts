import { eq } from "drizzle-orm";
import { db } from "~/models/database";
import { settings as settingsTable } from "~/models/schema";
import { FLAT_SETTINGS, SETUP_LEAVES, getDef, type SettingId, type SettingValue } from "./registry";
import { encrypt, decrypt, getEncryptionKey } from "./crypto";

let cache: Map<string, unknown> | null = null;
let cacheLoadedAt = 0;
let loading: Promise<void> | null = null;

/**
 * How long an in-memory settings cache is trusted before it is reloaded from
 * the database. Writes invalidate the cache immediately within the writing
 * process, but other processes (notably the cron worker, which never writes)
 * have no way to learn about UI edits — the TTL bounds how stale their view can
 * get.
 */
const CACHE_TTL_MS = 30_000;

async function ensureCache() {
  if (cache && Date.now() - cacheLoadedAt < CACHE_TTL_MS) return;
  loading ??= (async () => {
    const rows = await db.select().from(settingsTable);
    cache = new Map(rows.map((r) => [r.id, r.value]));
    cacheLoadedAt = Date.now();
  })().finally(() => {
    loading = null;
  });
  await loading;
}

export function invalidateSettings() {
  cache = null;
}

export async function getSetting<Id extends SettingId>(
  id: Id,
): Promise<SettingValue<Id> | undefined> {
  await ensureCache();
  const def = getDef(id);
  const raw = cache!.has(id) ? cache!.get(id) : (def as { default?: unknown }).default;
  const decoded = def.kind === "secret" && typeof raw === "string" ? decrypt(raw) : raw;
  const parsed = def.schema.safeParse(decoded);
  return (parsed.success ? parsed.data : (def as { default?: unknown }).default) as
    | SettingValue<Id>
    | undefined;
}

export async function getAllSettings(): Promise<Record<SettingId, unknown>> {
  await ensureCache();
  return Object.fromEntries(
    FLAT_SETTINGS.map(({ id, def }) => [
      id,
      cache!.has(id) ? cache!.get(id) : (def as { default?: unknown }).default,
    ]),
  ) as Record<SettingId, unknown>;
}

export async function getAllSettingsForUI(): Promise<Record<SettingId, unknown>> {
  const all = await getAllSettings();
  return Object.fromEntries(
    FLAT_SETTINGS.map(({ id, def }) => [
      id,
      def.kind === "secret" ? { isSet: Boolean(all[id]) } : all[id],
    ]),
  ) as Record<SettingId, unknown>;
}

export async function setSetting<Id extends SettingId>(id: Id, value: unknown) {
  const def = getDef(id);
  const parsed = def.schema.parse(value);
  // An optional setting that parses to undefined/null means "no value". The
  // value column is jsonb NOT NULL, so persisting that as a row would fail —
  // remove any existing row instead and let reads fall back to the default.
  if (parsed === undefined || parsed === null) {
    await db.delete(settingsTable).where(eq(settingsTable.id, id));
    invalidateSettings();
    return;
  }
  const toStore = def.kind === "secret" ? encrypt(parsed as string) : parsed;
  await db
    .insert(settingsTable)
    .values({ id, value: toStore as string })
    .onConflictDoUpdate({
      target: settingsTable.id,
      set: { value: toStore as string, updatedAt: new Date() },
    });
  invalidateSettings();
}

/** Returns true when every setup-required setting has a value stored in the database. */
export async function isSetupComplete(): Promise<boolean> {
  await ensureCache();
  return SETUP_LEAVES.every(({ id }) => cache!.has(id));
}

/**
 * Boot-time guard against encryption-key problems. Asserts the key is present
 * and well-formed, then verifies it can decrypt every already-stored secret so a
 * wrong (but valid-length) key is caught before it silently corrupts data.
 * Checking all secrets — not just the first — catches partial key rotations or
 * re-seeds that left some secrets encrypted under a different key; otherwise the
 * mismatch would surface only as an unhandled throw on first read at runtime.
 *
 * A missing/malformed key or a decrypt mismatch throws — the caller should treat
 * that as fatal. A database outage is tolerated (the decrypt check is skipped),
 * since that failure mode surfaces elsewhere and shouldn't block startup.
 */
export async function validateEncryptionKey(): Promise<void> {
  // Hard fail: missing or wrong-length key.
  getEncryptionKey();

  try {
    await ensureCache();
  } catch (err) {
    console.warn(
      "Could not load settings to verify the encryption key (database unavailable?). Skipping decrypt check.",
      err,
    );
    return;
  }

  for (const { id, def } of FLAT_SETTINGS) {
    if (def.kind !== "secret") continue;
    const raw = cache!.get(id);
    if (typeof raw !== "string") continue;
    try {
      decrypt(raw);
    } catch {
      throw new Error(
        `SETTINGS_ENC_KEY does not match the key used to encrypt stored secret "${id}". ` +
          "Refusing to start to avoid corrupting data — restore the correct key or re-seed secrets.",
      );
    }
  }
}
