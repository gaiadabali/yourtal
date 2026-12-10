"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { Textarea } from "@yourtal/ui/textarea";
import { HandoverMethodsField } from "../handover-methods-field-lazy";
import type { HandoverMethod } from "@yourtal/contracts/reward/handover-method";
import { formText } from "@/features/offers/offers-form";
import { createCompetitionAction } from "./competitions-actions";
import { readCompetitionForm, type CompetitionField } from "./competition-form-values";

export interface CompetitionCreateFormProps {
  businessId: string;
  /** The jurisdictions this business may use: its region's, and permitted ones when permits apply. */
  jurisdictions: readonly string[];
  /** From the competition list: show the prize handover picker. */
  handoversAvailable?: boolean;
}

/** New competition: prize, terms, opening and closing, and the permit jurisdiction it runs under. */
export function CompetitionCreateForm({
  businessId,
  jurisdictions,
  handoversAvailable = false,
}: CompetitionCreateFormProps) {
  const t = useTranslations("competitions.studio");
  const router = useRouter();
  const [invalid, setInvalid] = useState<readonly CompetitionField[]>([]);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  const [methods, setMethods] = useState<HandoverMethod[]>(["counter"]);
  const [pending, startTransition] = useTransition();
  const flag = (field: CompetitionField) =>
    invalid.includes(field) ? ({ "aria-invalid": true } as const) : {};

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const raw = Object.fromEntries([...data.keys()].map((key) => [key, formText(data, key)]));
    const parsed = readCompetitionForm(raw, raw["jurisdiction"] ?? "", methods);
    setCreated(false);
    setErrorKey(null);
    if (!parsed.ok) {
      setInvalid(parsed.invalid);
      return;
    }
    setInvalid([]);
    startTransition(() => {
      void createCompetitionAction(businessId, parsed.body).then((result) => {
        if (result.ok) {
          form.reset();
          setMethods(["counter"]);
          setCreated(true);
          router.refresh();
          return;
        }
        setErrorKey(t.has(`create.errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <Section title={t("create.heading")} description={t("create.intro")} level={2}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input name="title" label={t("create.title")} maxLength={80} required {...flag("title")} />
        <Input
          name="prizeTitle"
          label={t("create.prizeTitle")}
          maxLength={80}
          required
          {...flag("prizeTitle")}
        />
        <Textarea
          name="prizeDescription"
          label={t("create.prizeDescription")}
          maxLength={500}
          rows={3}
          {...flag("prizeDescription")}
        />
        <Input
          name="prizeValidDays"
          type="number"
          label={t("create.prizeValidDays")}
          min={1}
          max={365}
          step={1}
          defaultValue={30}
          {...flag("prizeValidDays")}
        />
        <Textarea
          name="terms"
          label={t("create.terms")}
          helpText={t("create.termsHelp")}
          maxLength={5000}
          required
          {...flag("terms")}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            name="opensAt"
            type="datetime-local"
            label={t("create.opensAt")}
            required
            {...flag("opensAt")}
          />
          <Input
            name="closesAt"
            type="datetime-local"
            label={t("create.closesAt")}
            helpText={t("create.timeHelp")}
            required
            {...flag("closesAt")}
          />
        </div>
        <NativeSelect
          name="jurisdiction"
          label={t("create.jurisdiction")}
          helpText={t("create.jurisdictionHelp")}
        >
          {jurisdictions.map((code) => (
            <option key={code} value={code}>
              {t(`jurisdiction.${code}`)}
            </option>
          ))}
        </NativeSelect>
        {handoversAvailable ? (
          <HandoverMethodsField
            legend={t("create.handover.legend")}
            hint={t("create.handover.hint")}
            labels={{
              counter: t("create.handover.counter"),
              post: t("create.handover.post"),
              email: t("create.handover.email"),
            }}
            selected={methods}
            disabled={pending}
            onChange={setMethods}
            errorMessage={
              invalid.includes("prizeHandoverMethods") ? t("create.handover.none") : undefined
            }
          />
        ) : null}
        <Button type="submit" className="self-start" loading={pending}>
          {pending ? t("create.creating") : t("create.submit")}
        </Button>
        {invalid.length > 0 ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t("create.invalid")}
          </Text>
        ) : null}
        {errorKey ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t(`create.errors.${errorKey}`)}
          </Text>
        ) : null}
        {created ? (
          <Text size="body-sm" tone="success" role="status">
            {t("create.created")}
          </Text>
        ) : null}
      </form>
    </Section>
  );
}
