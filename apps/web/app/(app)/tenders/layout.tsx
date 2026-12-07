import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** This section's client strings (post form, accept step), on top of the app's base set. */
export default function TendersLayout({ children }: { children: ReactNode }) {
  return <ClientMessages namespaces={["tender"]}>{children}</ClientMessages>;
}
