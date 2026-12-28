import { getWorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import { getNavigationItemById, type WorkspaceRouteId } from "@/lib/navigation";
import { ModuleFoundationView } from "@/components/layout/module-foundation-view";

/** Server Component rendering a route's Stage 1 foundation shell with live metadata anchor. */
export async function ModuleFoundationPage({ routeId }: { routeId: WorkspaceRouteId }) {
  const [metadata, navItem] = await Promise.all([
    getWorkspaceMetadata(),
    Promise.resolve(getNavigationItemById(routeId)),
  ]);
  return <ModuleFoundationView module={navItem} metadata={metadata} />;
}
