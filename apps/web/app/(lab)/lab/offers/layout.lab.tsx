import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** `/lab/offers/*`: competitions, the tender and the discount library on fixture data (no API). */
export default function LabOffersLayout({ children }: { children: ReactNode }) {
  return (
    <ClientMessages namespaces={["competitions", "tender", "library"]}>
      <main className="mx-auto w-full max-w-5xl px-gutter-sm py-6 md:px-gutter-md">{children}</main>
    </ClientMessages>
  );
}
