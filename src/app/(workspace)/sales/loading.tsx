import { LoadingState } from "@/components/feedback/state-blocks";

export default function SalesLoading() {
  return (
    <LoadingState
      variant="overview"
      cards={4}
      rows={8}
      title="Loading MONARCH Sales Analytics"
      description="Retrieving deterministic revenue trends, gross-to-net bridge, state breakdown, shipping economics, and order explorer."
    />
  );
}
