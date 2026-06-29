import { Form, useLoaderData, useNavigation } from "react-router";
import {
  useForm,
  getFormProps,
  type FieldMetadata,
  type DefaultValue,
  type Submission,
} from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { IconDeviceFloppy, IconLoader2 } from "@tabler/icons-react";
import { toast } from "sonner";
import type { Route } from "./+types/settings";
import {
  SETTINGS,
  settingsFormSchema,
  buildDefaultValue,
  collectSubmission,
  getDef,
  type SettingsFormShape,
} from "~/settings/registry";
import { getAllSettingsForUI, setSetting } from "~/settings/server";
import { SettingsFields, CLEAR_SECRET_FIELD } from "~/settings/fields";
import { requireUser } from "~/auth/session.server";
import { PageContainer } from "~/components/PageContainer";
import { Button } from "~/components/ui/button";

export const meta: Route.MetaFunction = () => {
  return [{ title: "Settings | TM Records Checker" }];
};

export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  return {
    values: await getAllSettingsForUI(),
    lastResult: null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  await requireUser(request);
  const fd = await request.formData();
  const submission = parseWithZod(fd as unknown as FormData, { schema: settingsFormSchema });

  if (submission.status !== "success") {
    return submission.reply();
  }

  const cleared = new Set(fd.getAll(CLEAR_SECRET_FIELD).map(String));

  for (const [id, value] of collectSubmission(SETTINGS, submission.value)) {
    // Secrets are write-only in the UI: a blank field means "keep the stored
    // value", so it is skipped. Clearing one is an explicit opt-in via the
    // checkbox, which removes the stored value.
    if (getDef(id).kind === "secret") {
      if (cleared.has(id)) await setSetting(id, undefined);
      else if (value === undefined || value === "") continue;
      else await setSetting(id, value);
      continue;
    }
    await setSetting(id, value);
  }

  return submission.reply();
}

export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  const result = await serverAction();
  if (result && "status" in result && result.status === "success") {
    toast.success("Settings saved.");
  } else if (result && "status" in result && result.status !== "success") {
    toast.error("Please fix the errors below.");
  }
  return result;
}

export default function Settings() {
  const { values, lastResult } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isPending = navigation.state === "submitting";

  const [form, fields] = useForm<SettingsFormShape>({
    lastResult,
    defaultValue: buildDefaultValue(SETTINGS, values) as DefaultValue<SettingsFormShape>,
    onValidate: ({ formData }) =>
      parseWithZod(formData, { schema: settingsFormSchema }) as Submission<SettingsFormShape>,
  });

  return (
    <PageContainer>
      <Form method="post" {...getFormProps(form)} className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <h1 className="font-heading text-2xl font-semibold flex-1">Settings</h1>
          <Button type="submit" disabled={isPending}>
            {isPending ? <IconLoader2 className="animate-spin" /> : <IconDeviceFloppy />}
            Save
          </Button>
        </div>

        <SettingsFields
          tree={SETTINGS}
          fields={fields as unknown as Record<string, FieldMetadata<Record<string, unknown>>>}
          values={values}
          showSetupBadge
        />
      </Form>
    </PageContainer>
  );
}
