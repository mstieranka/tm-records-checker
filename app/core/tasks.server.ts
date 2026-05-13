import { db } from "~/models/database";
import { maps, players, records } from "~/models/schema";
import { getSetting } from "~/settings/server";
import { getTmxMaps } from "./tmxApi";
import { getPlayerNames } from "./oauthApi";
import { getRecords } from "./basicApi";
import { eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { sendRecordsNotification } from "./notifier";
import { sleep } from "~/utils";

export async function refetchTmxMaps() {
  const [tmxUserId, userAgent] = await Promise.all([
    getSetting("api.tmx.userId"),
    getSetting("api.userAgent"),
  ]);
  const tmxMaps = await getTmxMaps({ userId: tmxUserId ?? 0 }, userAgent ?? "tm-records-checker");
  await db
    .insert(maps)
    .values(
      tmxMaps.map((map) => ({
        tmxId: map.MapId,
        tmxName: map.Name,
        ingameId: map.MapUid,
        ingameName: map.GbxMapName,
        authorTimeMs: map.Medals.Author,
        uploadedAt: map.UploadedAt,
        updatedAt: map.UpdatedAt,
      })),
    )
    .onConflictDoUpdate({
      target: maps.tmxId,
      set: {
        tmxName: sql`excluded.tmx_name`,
        ingameId: sql`excluded.ingame_id`,
        ingameName: sql`excluded.ingame_name`,
        authorTimeMs: sql`excluded.author_time_ms`,
        uploadedAt: sql`excluded.uploaded_at`,
        updatedAt: sql`excluded.updated_at`,
      },
      where: sql`${maps.updatedAt} > excluded.updated_at`,
    });
}

export interface RecordUpdate {
  playerName: string;
  timeMs: number;
  timestamp: string;
  position: number;
}

export type UpdatedRecords = {
  [mapName: string]: RecordUpdate[];
};

export async function refetchRecords() {
  const updatedRecords: UpdatedRecords = {};
  const mapList = await db.select({ id: maps.ingameId, name: maps.tmxName }).from(maps);
  const now = new Date().toISOString();

  const [tmBasicUsername, tmBasicPassword, userAgent] = await Promise.all([
    getSetting("api.tmBasic.username"),
    getSetting("api.tmBasic.password"),
    getSetting("api.userAgent"),
  ]);
  const tmBasic = {
    username: tmBasicUsername ?? "",
    password: tmBasicPassword ?? "",
  };

  for await (const map of mapList) {
    try {
      const apiRecords = await getRecords(map.id, tmBasic, userAgent ?? "tm-records-checker");
      await db.transaction(async (tx) => {
        // Ensure the players referenced by these records exist before inserting
        // the records themselves, otherwise the FK constraint rejects the insert.
        const validPlayerIds = await ensurePlayersExist(
          apiRecords.map((record) => record.accountId),
          tx,
        );

        const rows = apiRecords
          .filter((record) => validPlayerIds.has(record.accountId))
          .map((record) => ({
            mapId: map.id,
            playerId: record.accountId,
            timeMs: record.score,
            timestamp: now,
          }));

        if (rows.length > 0) {
          await tx
            .insert(records)
            .values(rows)
            .onConflictDoUpdate({
              target: [records.mapId, records.playerId],
              set: {
                timeMs: sql`excluded.time_ms`,
                timestamp: sql`excluded.timestamp`,
              },
              where: sql`${records.timeMs} > excluded.time_ms`,
            });
        }

        const newRecords = await tx
          .select({
            playerName: players.name,
            timeMs: records.timeMs,
            timestamp: records.timestamp,
            position: sql<number>`(select count(*) from records rc where rc.map_id = ${records.mapId} and rc.time_ms <= ${records.timeMs})`,
          })
          .from(records)
          .innerJoin(players, eq(records.playerId, players.id))
          .where(sql`${records.mapId} = ${map.id} and ${records.timestamp} = ${now}`);
        if (newRecords.length > 0) {
          updatedRecords[map.name] = newRecords;
        }
      });
    } catch (e: any) {
      if (e instanceof Error) {
        console.error(`Failed to refetch records for ${map.id}: ${e.message}`);
      } else if (e instanceof Response) {
        console.error(`Failed to refetch records for ${map.id}: ${e.statusText}`);
      }
      continue;
    }
  }
  sendRecordsNotification(updatedRecords);
}

async function ensurePlayersExist(
  accountIds: string[],
  tx: PgDatabase<PostgresJsQueryResultHKT>,
): Promise<Set<string>> {
  const uniqueIds = [...new Set(accountIds)];
  if (uniqueIds.length === 0) return new Set();

  const [tmOauthClientId, tmOauthClientSecret] = await Promise.all([
    getSetting("api.tmOauth.clientId"),
    getSetting("api.tmOauth.clientSecret"),
  ]);

  const existing = await tx
    .select({ id: players.id })
    .from(players)
    .where(inArray(players.id, uniqueIds));
  const present = new Set(existing.map((p) => p.id));

  const missing = uniqueIds.filter((id) => !present.has(id));
  for await (const playerList of getPlayerNames(missing, {
    clientId: tmOauthClientId ?? "",
    clientSecret: tmOauthClientSecret ?? "",
  })) {
    if (playerList.length === 0) continue;
    await tx
      .insert(players)
      .values(playerList)
      .onConflictDoUpdate({
        target: players.id,
        set: {
          name: sql`excluded.name`,
        },
      });
    for (const p of playerList) present.add(p.id);
  }
  return present;
}

export async function refetchPlayers() {
  const [tmOauthClientId, tmOauthClientSecret] = await Promise.all([
    getSetting("api.tmOauth.clientId"),
    getSetting("api.tmOauth.clientSecret"),
  ]);
  const tmOauth = {
    clientId: tmOauthClientId ?? "",
    clientSecret: tmOauthClientSecret ?? "",
  };

  const accountList = await db.select({ id: players.id }).from(players);
  await db.transaction(async (tx) => {
    for await (const playerList of getPlayerNames(
      accountList.map((p) => p.id),
      tmOauth,
    )) {
      await tx
        .insert(players)
        .values(playerList)
        .onConflictDoUpdate({
          target: players.id,
          set: {
            name: sql`excluded.name`,
          },
        });
    }
  });
}

export interface Task {
  name: string;
  task: () => Promise<void>;
  cron: string;
  polling: boolean;
}

export const tasks: Task[] = [
  {
    name: "RefetchMaps",
    task: refetchTmxMaps,
    cron: "0 23 * * *", // every day at 11pm
    polling: false,
  },
  {
    name: "RefetchRecords",
    task: refetchRecords,
    cron: "0 6,12,18,0 * * *", // every day every 6 hours
    polling: false,
  },
  {
    name: "RefetchPlayers",
    task: refetchPlayers,
    cron: "0 0 * * 5", // every Friday at midnight
    polling: false,
  },
];

export async function pollTask(task: Task, pollPeriod: number) {
  while (true) {
    await task.task();
    if (!task.polling) {
      console.log("Polling end detected for", task.name);
      break;
    }
    await sleep(pollPeriod);
  }
}
