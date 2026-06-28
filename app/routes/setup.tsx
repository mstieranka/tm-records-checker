import { redirect, Form, useLoaderData } from "react-router";
import {
  useForm,
  getFormProps,
  type FieldMetadata,
  type DefaultValue,
  type Submission,
} from "@conform-to/react";
import { parseWithZod } from "@conform-to/zod/v4";
import { IconSettings } from "@tabler/icons-react";
import type { Route } from "./+types/setup";
import {
  SETUP_TREE,
  setupFormSchema,
  buildDefaultValue,
  collectSubmission,
  getDef,
  type SettingsFormShape,
} from "~/settings/registry";
import { getAllSettingsForUI, isSetupComplete, setSetting } from "~/settings/server";
import { SettingsFields } from "~/settings/fields";
import { PageContainer } from "~/components/PageContainer";
import { Button } from "~/components/ui/button";

export const meta: Route.MetaFunction = () => {
  return [{ title: "Setup | TM Records Checker" }];
};

export async function loader() {
  if (await isSetupComplete()) throw redirect("/");
  return {
    values: await getAllSettingsForUI(),
    lastResult: null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  if (await isSetupComplete()) throw redirect("/");
  const fd = await request.formData();
  const submission = parseWithZod(fd as unknown as FormData, { schema: setupFormSchema });

  if (submission.status !== "success") {
    return submission.reply();
  }

  for (const [id, value] of collectSubmission(SETUP_TREE, submission.value)) {
    if (getDef(id).kind === "secret" && (value === undefined || value === "")) continue;
    await setSetting(id, value);
  }

  throw redirect("/");
}

export default function Setup() {
  const { values, lastResult } = useLoaderData<typeof loader>();

  const [form, fields] = useForm<SettingsFormShape>({
    lastResult,
    defaultValue: buildDefaultValue(SETUP_TREE, values) as DefaultValue<SettingsFormShape>,
    onValidate: ({ formData }) =>
      parseWithZod(formData, { schema: setupFormSchema }) as Submission<SettingsFormShape>,
  });

  return (
    <PageContainer>
      <div className="max-w-xl mx-auto flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <IconSettings className="h-6 w-6" />
            <h1 className="font-heading text-2xl font-semibold">Initial Setup</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Configure the required settings to get started. You can update these later from the
            Settings page.
          </p>
        </div>

        <Form method="post" {...getFormProps(form)} className="flex flex-col gap-6">
          <SettingsFields
            tree={SETUP_TREE}
            fields={fields as unknown as Record<string, FieldMetadata<Record<string, unknown>>>}
            values={values}
          />

          <Button type="submit" className="mt-2">
            Complete setup
          </Button>
        </Form>
      </div>
    </PageContainer>
  );
}
