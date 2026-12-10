"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type { StudioOutlet } from "@yourtal/contracts/reward/studio-outlet";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Switch } from "@yourtal/ui/switch";
import { Text } from "@yourtal/ui/text";
import { AreaPicker } from "@/features/areas/area-picker";
import { createOutletAction, updateOutletAction } from "./outlets-actions";
import { bpsFromPercent, percentFromBps, worthAmount } from "./outlet-worth";

export interface OutletFormProps {
  businessId: string;
  /** Set to edit this outlet; absent to add a new one. */
  outlet?: StudioOutlet | undefined;
  /** How the outlet's saved district reads, when one is already chosen. */
  districtLabel?: string | undefined;
  onDone: () => void;
  onCancel: () => void;
}

/** Add or change one outlet: name, district from the area list, the extra as a percentage, open or not. */
export function OutletForm({
  businessId,
  outlet,
  districtLabel,
  onDone,
  onCancel,
}: OutletFormProps) {
  const t = useTranslations("studio.outlets");
  const [name, setName] = useState(outlet?.name ?? "");
  const [district, setDistrict] = useState<{ postcode: string; label: string } | null>(
    outlet && /^[0-9]{4}$/.test(outlet.district)
      ? { postcode: outlet.district, label: districtLabel ?? outlet.district }
      : null,
  );
  const [percent, setPercent] = useState(outlet ? percentFromBps(outlet.upliftBps) : "50");
  const [active, setActive] = useState(outlet?.active ?? true);
  const [invalid, setInvalid] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const bps = bpsFromPercent(percent);

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorKey(null);
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 80 || district === null || bps === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const body = { name: trimmed, district: district.postcode, upliftBps: bps, active };
    startTransition(() => {
      const request = outlet
        ? updateOutletAction(businessId, outlet.outletId, body)
        : createOutletAction(businessId, body);
      void request.then((result) => {
        if (result.ok) return onDone();
        setErrorKey(t.has(`errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4"
      aria-label={t(outlet ? "form.editTitle" : "form.addTitle")}
    >
      <Input
        name="name"
        label={t("form.name")}
        helpText={t("form.nameHelp")}
        maxLength={80}
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
        {...(invalid && name.trim().length === 0 ? { "aria-invalid": true } : {})}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-body-sm font-sans font-semibold text-fg">
          {t("form.district")}
        </legend>
        <Text size="body-sm" tone="muted">
          {t("form.districtHelp")}
        </Text>
        <Text size="body-sm" tone={invalid && district === null ? "danger" : "muted"}>
          {district ? t("form.districtChosen", { label: district.label }) : t("form.districtNone")}
        </Text>
        <AreaPicker
          chosen={district ? [district.postcode] : []}
          disabled={pending}
          onPick={(place) =>
            setDistrict({ postcode: place.postcode, label: `${place.name} ${place.postcode}` })
          }
        />
      </fieldset>
      <Input
        name="uplift"
        type="number"
        inputMode="decimal"
        label={t("form.uplift")}
        helpText={t("form.upliftHelp")}
        min={0}
        max={100}
        step={0.01}
        required
        value={percent}
        onChange={(event) => setPercent(event.target.value)}
        {...(invalid && bps === null ? { "aria-invalid": true } : {})}
      />
      <Text size="body-sm" tone="muted" data-testid="outlet-worth">
        {bps === null ? "" : t("worth", { amount: worthAmount(bps) })}
      </Text>
      <Switch
        label={t("form.active")}
        checked={active}
        onCheckedChange={setActive}
        disabled={pending}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </Button>
      </div>
      {invalid ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t("form.invalid")}
        </Text>
      ) : null}
      {errorKey ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`errors.${errorKey}`)}
        </Text>
      ) : null}
    </form>
  );
}
