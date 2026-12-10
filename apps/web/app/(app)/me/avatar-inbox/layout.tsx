import type { ReactNode } from "react";
import { ClientMessages } from "@/features/shell/client-messages";

/** 13.4.a: the inbox's client strings (and the demo lines) on top of the app's base set. */
export default function AvatarInboxLayout({ children }: { children: ReactNode }) {
  return <ClientMessages namespaces={["avatarInbox", "demo"]}>{children}</ClientMessages>;
}
