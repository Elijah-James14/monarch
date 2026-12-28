import { LoadingState } from "@/components/feedback/state-blocks";

export default function WorkspaceLoading() {
  return (
    <LoadingState
      title="Loading MONARCH module"
      description="Preparing deterministic reporting shell and dataset context."
    />
  );
}
