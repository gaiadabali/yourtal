import { PageContainer } from "@yourtal/ui/page-container";
import { Skeleton } from "@yourtal/ui/skeleton";

/** Loading state for the avatar inbox, layout-stable per docs/13b section 8. */
export default function AvatarInboxLoading() {
  return (
    <PageContainer width="narrow" className="flex flex-col gap-4 py-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-28 w-full rounded-card" />
    </PageContainer>
  );
}
