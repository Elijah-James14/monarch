import { Skeleton } from "@/components/ui/skeleton";

export default function AnalystLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading MONARCH AI Business Analyst"
      className="mx-auto flex min-h-[calc(100dvh-7.5rem)] w-full max-w-[780px] flex-col justify-between py-2"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/75 pb-3">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-32" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>

      <div className="my-auto flex flex-col items-center space-y-4 py-10">
        <Skeleton className="size-10 rounded-full" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <div className="mt-4 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>

      <Skeleton className="h-24 w-full rounded-xl" />
    </div>
  );
}
