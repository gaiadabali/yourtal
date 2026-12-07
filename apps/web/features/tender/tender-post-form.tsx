"use client";

import { useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { PostTender } from "@yourtal/contracts/tender/tender";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Text } from "@yourtal/ui/text";
import { formText } from "@/features/offers/offers-form";
import { parseTypedAmount } from "@/features/offers/offers-amount";
import { postTenderAction } from "./tender-actions";

export interface TenderPostFormProps {
  /** The member's region currency: AUD types dollars (cents inside), IDR whole rupiah. */
  currency: "AUD" | "IDR";
  /** From `TENDER_CATEGORIES`; passed in so this island never imports the Zod contract. */
  categories: readonly string[];
  defaultDays: number;
  maxDays: number;
  /** The member's own area, when they have set one. */
  defaultDistrict?: string;
}

type Problem = "title" | "budget" | "days" | null;

/** Post a tender: what they want, a budget range, an optional area and how long it stays open. */
export function TenderPostForm({
  currency,
  categories,
  defaultDays,
  maxDays,
  defaultDistrict = "",
}: TenderPostFormProps) {
  const t = useTranslations("tender");
  const router = useRouter();
  const [problem, setProblem] = useState<Problem>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => formText(data, name).trim();
    const title = field("title");
    const min = parseTypedAmount(field("budgetMin"), currency);
    const max = parseTypedAmount(field("budgetMax"), currency);
    const days = Number(field("closesInDays"));
    const district = field("district");
    setErrorKey(null);
    const invalid: Problem =
      title.length < 3
        ? "title"
        : min === null || max === null || max < min
          ? "budget"
          : !Number.isInteger(days) || days < 1 || days > maxDays
            ? "days"
            : null;
    setProblem(invalid);
    if (invalid !== null || min === null || max === null) return;
    const body = {
      title,
      category: field("category"),
      budgetMinMinor: min,
      budgetMaxMinor: max,
      closesInDays: days,
      ...(district === "" ? {} : { district }),
    } as PostTender;
    startTransition(() => {
      void postTenderAction(body).then((result) => {
        if (result.ok) {
          router.push(`/tenders/${result.value.tenderId}` as Route);
          return;
        }
        setErrorKey(t.has(`form.errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-label={t("newTitle")}>
      <Input
        name="title"
        label={t("form.title")}
        maxLength={80}
        required
        {...(problem === "title" ? { errorMessage: t("form.invalidTitle") } : {})}
      />
      <NativeSelect name="category" label={t("form.category")} defaultValue={categories[0]}>
        {categories.map((category) => (
          <option key={category} value={category}>
            {t(`category.${category}`)}
          </option>
        ))}
      </NativeSelect>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          name="budgetMin"
          label={t("form.budgetMin", { currency })}
          inputMode="decimal"
          required
          helpText={currency === "AUD" ? t("form.budgetHelp") : t("form.budgetHelpWhole")}
        />
        <Input
          name="budgetMax"
          label={t("form.budgetMax", { currency })}
          inputMode="decimal"
          required
          {...(problem === "budget" ? { errorMessage: t("form.invalidBudget") } : {})}
        />
      </div>
      <Input
        name="district"
        label={t("form.area")}
        maxLength={80}
        defaultValue={defaultDistrict}
        helpText={t("form.areaHelp")}
      />
      <Input
        name="closesInDays"
        type="number"
        label={t("form.closesIn")}
        min={1}
        max={maxDays}
        step={1}
        defaultValue={defaultDays}
        helpText={t("form.closesInHelp", { max: maxDays })}
        {...(problem === "days" ? { errorMessage: t("form.invalidDays", { max: maxDays }) } : {})}
      />
      <Button type="submit" className="self-start" loading={pending}>
        {pending ? t("form.submitting") : t("form.submit")}
      </Button>
      {errorKey ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t(`form.errors.${errorKey}`)}
        </Text>
      ) : null}
    </form>
  );
}
