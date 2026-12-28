import { LoadingState } from "@/components/feedback/state-blocks";

export default function DashboardLoading() {
  return (
    <LoadingState
      variant="overview"
      cards={4}
      rows={6}
      title="Loading MONARCH Business Overview"
      description="Retrieving deterministic revenue, P&L, inventory, marketing, and risk signals."
    />
  );
}
