import Link from "next/link";
import { Compass, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10"
    >
      <Card className="w-full max-w-lg">
        <CardHeader className="gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Workspace route not found (404)
          </h1>
          <p className="text-xs font-medium text-ink-muted">
            MONARCH Intelligence · MONARCH MENSWEAR
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm leading-relaxed text-ink-secondary">
            The requested address does not match an active reporting module. Return to Business Overview or open Financial Reports to inspect deterministic NGN ledger statements.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="default">
              <Link href="/dashboard">
                <Compass className="size-4" aria-hidden="true" />
                Return to Overview
              </Link>
            </Button>
            <Button asChild variant="outline" size="default">
              <Link href="/reports">
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                Financial Reports
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
