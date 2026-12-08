import type { ReactNode } from "react";

/** 13.22.d: every auction page's frame. */
export function AuctionPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-gutter-sm py-6 md:px-gutter-md">
      {children}
    </div>
  );
}
