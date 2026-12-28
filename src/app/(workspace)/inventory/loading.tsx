import { LoadingState } from "@/components/feedback/state-blocks";

export default function InventoryLoading() {
  return (
    <LoadingState
      variant="overview"
      cards={4}
      rows={8}
      title="Loading MONARCH Inventory Intelligence"
      description="Retrieving point-in-time MWAC stock valuations, category margins, SKU velocity, and stock alerts."
    />
  );
}
