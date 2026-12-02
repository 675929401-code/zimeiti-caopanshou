import { notFound } from "next/navigation";
import { MemberWorkspaceAccess } from "@/components/member-access-prompt";
import { getPrimaryNavigationItem, supportsMemberFeaturePreview } from "@/lib/marketplace-navigation";

export default async function WorkspaceAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ featureDenied?: string; unavailable?: string }>;
}) {
  const { featureDenied, unavailable } = await searchParams;
  if (typeof featureDenied !== "string" || !supportsMemberFeaturePreview(featureDenied)) notFound();
  const item = getPrimaryNavigationItem(featureDenied);
  if (!item) notFound();
  return <MemberWorkspaceAccess name={item.label} description={item.description} unavailable={unavailable === "1"} />;
}
