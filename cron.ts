import cron from "node-cron";
import { tasks } from "~/core/tasks.server.js";
import { validateEncryptionKey } from "~/settings/server";

// Fail fast on a missing/incorrect SETTINGS_ENC_KEY before scheduling tasks that
// read encrypted settings.
await validateEncryptionKey();

for (const task of tasks) {
  console.log(`Scheduling task ${task.name}`);
  cron.schedule(
    task.cron,
    () => {
      task.task();
    },
    {
      timezone: "Europe/Prague",
      name: task.name,
    },
  );
}
