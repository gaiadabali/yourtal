"use client";

import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useTranslations } from "next-intl";
import type { MemberReachOverview } from "@yourtal/contracts/spambank/reach";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { MailNotice, useMailLocale } from "../mail-ui";
import { checkPriceInput, currencyExponent, minorToInput } from "./reach-format";
import { setReachPriceAction } from "./reach-actions";

/** The member's price to open: typed in major units, sent as integer minor units. */
export function ReachPrice({
  overview,
  onOverview,
}: {
  overview: MemberReachOverview;
  onOverview: (next: MemberReachOverview) => void;
}) {
  const t = useTranslations("spambank.reach");
  const locale = useMailLocale();
  const { rule } = overview;
  const money = (minor: number) => formatMoneyAmount(minor, rule.currency, locale);
  const [text, setText] = useState(minorToInput(overview.priceMinor, rule.currency));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);

  const checked = checkPriceInput(text, rule);
  const unchanged = checked.ok && checked.amountMinor === overview.priceMinor;
  const problem = !checked.ok && text.trim() !== "" ? checked.problem : null;
  const fieldError =
    problem === "invalid"
      ? t("priceInvalid", {
          example: minorToInput(rule.defaultMinor, rule.currency),
        })
      : problem === "below"
        ? t("priceBelow", { min: money(rule.minMinor) })
        : problem === "above"
          ? t("priceAbove", { max: money(rule.maxMinor) })
          : undefined;

  async function save(e: SyntheticEvent) {
    e.preventDefault();
    if (!checked.ok) return;
    setPending(true);
    setMessage(null);
    const result = await setReachPriceAction(checked.amountMinor).catch(() => null);
    setPending(false);
    if (!result?.ok) return setMessage({ tone: "error", text: t("priceFailed") });
    onOverview(result.data);
    setText(minorToInput(result.data.priceMinor, rule.currency));
    setMessage({ tone: "neutral", text: t("priceSaved") });
  }

  return (
    <Section title={t("priceHeading")} description={t("priceIntro")} level={2}>
      <div className="flex flex-wrap items-center gap-2" data-testid="reach-current-price">
        <Text as="span" className="font-semibold tabular-nums">
          {t("priceCurrent", { price: money(overview.priceMinor) })}
        </Text>
        {overview.priceIsDefault ? <Badge variant="secondary">{t("priceDefaultTag")}</Badge> : null}
      </div>
      <form onSubmit={(e) => void save(e)} className="flex flex-wrap items-start gap-3">
        <Input
          wrapperClassName="w-full max-w-[14rem]"
          label={t("priceLabel", { currency: rule.currency })}
          type="text"
          inputMode={currencyExponent(rule.currency) === 0 ? "numeric" : "decimal"}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setMessage(null);
          }}
          helpText={t("priceRange", {
            min: money(rule.minMinor),
            max: money(rule.maxMinor),
            default: money(rule.defaultMinor),
          })}
          {...(fieldError === undefined ? {} : { errorMessage: fieldError })}
        />
        <Button
          type="submit"
          variant="secondary"
          className="mt-[1.65rem]"
          disabled={pending || !checked.ok || unchanged}
        >
          {pending ? t("saving") : t("priceSave")}
        </Button>
      </form>
      {message ? <MailNotice tone={message.tone}>{message.text}</MailNotice> : null}
    </Section>
  );
}
