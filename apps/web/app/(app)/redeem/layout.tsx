import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** This section's client strings, on top of the app's base set. */
export default function RedeemLayout({ children }: { children: ReactNode }) {
  return <ClientMessages namespaces={["participation"]}>{children}</ClientMessages>;
}
