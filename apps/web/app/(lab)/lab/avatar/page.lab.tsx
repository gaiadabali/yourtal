import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import { AvatarCard } from "@/features/avatar/avatar-card";
import { ClientMessages } from "@/features/shell/client-messages";

/** `/lab/avatar`: the avatar card from /me with every contact issued, for the rendered gate. */
const AVATAR: Avatar = {
  name: "Brave Otter",
  email: { state: "issued", value: "braveotter@yourtal.gaiada.com", simulated: false },
  phone: { state: "issued", value: "+61491570110", simulated: true },
  poBox: { state: "not_issued" },
  regenerations: { remaining: 3, resetsAt: null },
};

export default function LabAvatarPage() {
  return (
    <ClientMessages namespaces={["avatar"]}>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
        <h1 className="font-display text-headline text-fg">Me</h1>
        <div data-testid="avatar-card">
          <AvatarCard initialAvatar={AVATAR} />
        </div>
      </main>
    </ClientMessages>
  );
}
