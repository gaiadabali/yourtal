"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { CompetitionJurisdiction } from "@yourtal/contracts/competition/competition";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Text } from "@yourtal/ui/text";
import { formText } from "@/features/offers/offers-form";
import type { StaffCompetitionErrorKey } from "./competition-errors";
import { setCompetitionPermitAction } from "./staff-competitions-actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StaffPermitFormProps {
  /**
   * Passed in by the server screen: importing the list here would pull the contracts' zod
   * schemas into this route's first-load JS.
   */
  readonly jurisdictions: readonly CompetitionJurisdiction[];
}

/** Record or revoke one business's permit for one jurisdiction. Shown to admins; the API enforces. */
export function StaffPermitForm({ jurisdictions }: StaffPermitFormProps) {
  const t = useTranslations("staff.competitions");
  const router = useRouter();
  const [status, setStatus] = useState<"granted" | "revoked">("granted");
  const [invalid, setInvalid] = useState(false);
  const [errorKey, setErrorKey] = useState<StaffCompetitionErrorKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const businessId = formText(data, "businessId").trim();
    const permitRef = formText(data, "permitRef").trim();
    const jurisdiction = formText(data, "jurisdiction");
    setSaved(false);
    setErrorKey(null);
    // A permit number is required to grant and ignored to revoke; the API checks the same.
    if (!UUID.test(businessId) || (status === "granted" && permitRef === "")) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    startTransition(() => {
      void setCompetitionPermitAction({
        businessId,
        jurisdiction: jurisdiction as CompetitionJurisdiction,
        status,
        ...(status === "granted" ? { permitRef } : {}),
      }).then((result) => {
        if (result.ok) {
          setSaved(true);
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
      className="flex max-w-xl flex-col gap-4 rounded-card border border-border-subtle bg-surface p-4"
    >
      <Input
        name="businessId"
        label={t("permits.businessId")}
        helpText={t("permits.businessIdHelp")}
        required
        {...(invalid ? { "aria-invalid": true } : {})}
      />
      <NativeSelect name="jurisdiction" label={t("permits.jurisdiction")}>
        {jurisdictions.map((code) => (
          <option key={code} value={code}>
            {t(`jurisdiction.${code}`)}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        name="status"
        label={t("permits.status")}
        value={status}
        onChange={(event) => setStatus(event.target.value as "granted" | "revoked")}
      >
        <option value="granted">{t("permits.granted")}</option>
        <option value="revoked">{t("permits.revoked")}</option>
      </NativeSelect>
      {status === "granted" ? (
        <Input
          name="permitRef"
          label={t("permits.permitRef")}
          maxLength={80}
          required
          {...(invalid ? { "aria-invalid": true } : {})}
        />
      ) : null}
      <Button type="submit" className="self-start" loading={pending}>
        {t("permits.submit")}
      </Button>
      {invalid ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t("permits.invalid")}
        </Text>
      ) : null}
      {errorKey === null ? null : (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`errors.${errorKey}`)}
        </Text>
      )}
      {saved ? (
        <Text size="body-sm" tone="success" role="status">
          {t("permits.saved")}
        </Text>
      ) : null}
    </form>
  );
}
