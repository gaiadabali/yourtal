import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** This section's client strings (the one-tap entry), on top of the app's base set. */
export default function CompetitionsLayout({ children }: { children: ReactNode }) {
  return <ClientMessages namespaces={["competitions"]}>{children}</ClientMessages>;
}
