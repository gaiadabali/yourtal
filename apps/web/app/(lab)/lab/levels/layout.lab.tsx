import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** `/lab/levels`: the profile-level and participation screens on stand-in data. */
export default function LabLevelsLayout({ children }: { children: ReactNode }) {
  return (
    <ClientMessages namespaces={["profileLevels", "participation"]}>{children}</ClientMessages>
  );
}
