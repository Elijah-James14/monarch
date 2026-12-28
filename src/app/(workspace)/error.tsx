"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("Workspace segment error:", error);
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <div className="py-4">
      <ErrorState
        as="h2"
        title="Unable to render workspace view"
        description="A recoverable runtime issue occurred while loading this module. Retry the request or return to Business Overview."
        errorDigest={digest}
        onRetry={retry}
        action={
          <Button variant="ghost" size="sm" asChild>
            <Link href="/dashboard">Return to Overview</Link>
          </Button>
        }
      />
    </div>
  );
}
