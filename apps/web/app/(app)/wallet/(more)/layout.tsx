import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** The wallet's cash, outlet, trade and prize pages: their client strings, kept off `/wallet` itself. */
export default function WalletMoreLayout({ children }: { children: ReactNode }) {
  return <ClientMessages namespaces={["walletExtras"]}>{children}</ClientMessages>;
}
