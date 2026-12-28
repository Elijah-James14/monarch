import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { getWorkspaceMetadata } from "@/lib/db/queries/workspace-meta";

export const dynamic = "force-dynamic";

export default async function WorkspaceGroupLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const metadata = await getWorkspaceMetadata();
  return <WorkspaceShell metadata={metadata}>{children}</WorkspaceShell>;
}
