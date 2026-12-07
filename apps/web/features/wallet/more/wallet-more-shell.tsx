import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { PageContainer } from "@yourtal/ui/page-container";

export interface WalletMoreShellProps {
  title: string;
  intro: string;
  children: ReactNode;
}

/** The frame the wallet's cash, outlet, trade and prize pages share: a way back, one h1, a line of intro. */
export async function WalletMoreShell({ title, intro, children }: WalletMoreShellProps) {
  const t = await getTranslations("walletExtras.common");
  return (
    <PageContainer width="narrow" className="flex flex-col gap-6 py-6">
      <a
        href="/wallet"
        className="w-fit text-label font-sans font-semibold text-accent-text hover:underline"
      >
        {t("back")}
      </a>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-headline font-bold text-fg">{title}</h1>
        <p className="max-w-prose text-body font-sans text-fg-muted">{intro}</p>
      </div>
      {children}
    </PageContainer>
  );
}
