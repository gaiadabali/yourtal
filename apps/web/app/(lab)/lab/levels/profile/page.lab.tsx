import { ProfileLab } from "@/features/participation/levels-lab";

/** `/lab/levels/profile?variant=no-god|teen`: the Me profile section. */
export default async function LabProfilePage(props: {
  searchParams: Promise<{ variant?: string }>;
}) {
  const { variant } = await props.searchParams;
  return <ProfileLab variant={variant === "teen" || variant === "no-god" ? variant : "adult"} />;
}
