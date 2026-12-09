"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { CompetitionJurisdiction } from "@yourtal/contracts/competition/competition";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Text } from "@yourtal/ui/text";
import { Textarea } from "@yourtal/ui/textarea";
import { formText } from "@/features/offers/offers-form";
import {
  readCompetitionForm,
  type CompetitionField,
} from "@/features/studio/competitions/competition-form-values";
import type { StaffCompetitionErrorKey } from "./competition-errors";
import { createGodDrawAction } from "./staff-competitions-actions";

export interface StaffGodDrawFormProps {
  /** Passed in by the server screen so the contracts' zod schemas stay out of the client bundle. */
  readonly jurisdictions: readonly CompetitionJurisdiction[];
}

/** Create GOD's draw for one state. Shown to admins while GOD's draw is on; the API enforces both. */
export function StaffGodDrawForm({ jurisdictions }: StaffGodDrawFormProps) {
  const t = useTranslations("staff.competitions");
  const router = useRouter();
  const [invalid, setInvalid] = useState<readonly CompetitionField[]>([]);
  const [errorKey, setErrorKey] = useState<StaffCompetitionErrorKey | null>(null);
  const [created, setCreated] = useState(false);
  const [pending, startTransition] = useTransition();
  const flag = (field: CompetitionField) =>
    invalid.includes(field) ? ({ "aria-invalid": true } as const) : {};

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const raw = Object.fromEntries([...data.keys()].map((key) => [key, formText(data, key)]));
    const parsed = readCompetitionForm(raw, raw["jurisdiction"] ?? "");
    setCreated(false);
    setErrorKey(null);
    if (!parsed.ok) {
      setInvalid(parsed.invalid);
      return;
    }
    setInvalid([]);
    startTransition(() => {
      void createGodDrawAction(parsed.body).then((result) => {
        if (result.ok) {
          form.reset();
          setCreated(true);
          router.refresh();
        } else {
          setErrorKey(result.errorKey);
        }
      });
    });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex max-w-2xl flex-col gap-4 rounded-card border border-border-subtle bg-surface p-4"
    >
      <Input name="title" label={t("godDraw.title")} maxLength={80} required {...flag("title")} />
      <Input
        name="prizeTitle"
        label={t("godDraw.prizeTitle")}
        helpText={t("godDraw.prizeHelp")}
        maxLength={80}
        required
        {...flag("prizeTitle")}
      />
      <Textarea
        name="prizeDescription"
        label={t("godDraw.prizeDescription")}
        maxLength={500}
        rows={3}
        {...flag("prizeDescription")}
      />
      <Input
        name="prizeValidDays"
        type="number"
        label={t("godDraw.prizeValidDays")}
        min={1}
        max={365}
        step={1}
        defaultValue={30}
        {...flag("prizeValidDays")}
      />
      <Textarea
        name="terms"
        label={t("godDraw.terms")}
        helpText={t("godDraw.termsHelp")}
        maxLength={5000}
        required
        {...flag("terms")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          name="opensAt"
          type="datetime-local"
          label={t("godDraw.opensAt")}
          required
          {...flag("opensAt")}
        />
        <Input
          name="closesAt"
          type="datetime-local"
          label={t("godDraw.closesAt")}
          helpText={t("godDraw.timeHelp")}
          required
          {...flag("closesAt")}
        />
      </div>
      <NativeSelect
        name="jurisdiction"
        label={t("godDraw.jurisdiction")}
        helpText={t("godDraw.jurisdictionHelp")}
      >
        {jurisdictions.map((code) => (
          <option key={code} value={code}>
            {t(`jurisdiction.${code}`)}
          </option>
        ))}
      </NativeSelect>
      <Button type="submit" className="self-start" loading={pending}>
        {t("godDraw.submit")}
      </Button>
      {invalid.length > 0 ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t("godDraw.invalid")}
        </Text>
      ) : null}
      {errorKey === null ? null : (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`errors.${errorKey}`)}
        </Text>
      )}
      {created ? (
        <Text size="body-sm" tone="success" role="status">
          {t("godDraw.created")}
        </Text>
      ) : null}
    </form>
  );
}
