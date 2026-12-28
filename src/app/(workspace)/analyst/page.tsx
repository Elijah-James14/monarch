import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Info } from "lucide-react";
import { AnalystWorkspace } from "@/components/analyst/analyst-workspace";
import { MONARCH_AI_SESSION_COOKIE } from "@/lib/ai/session";
import { getAnalystWorkspaceData } from "@/lib/analyst/get-analyst-data";
import type { RawSearchParams } from "@/lib/dashboard/overview-params";

export const metadata: Metadata = {
  title: "AI Business Analyst",
  description:
    "MONARCH AI Business Analyst workbench combining validated read-only financial tool contracts with deterministic MONARCH MENSWEAR figures.",
};

export const dynamic = "force-dynamic";

export default async function AnalystPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const [resolvedParams, cookieStore] = await Promise.all([
    searchParams,
    cookies(),
  ]);
  const rawSessionCookie =
    cookieStore.get(MONARCH_AI_SESSION_COOKIE)?.value ?? null;
  const data = await getAnalystWorkspaceData(resolvedParams, rawSessionCookie);

  return (
    <div className="flex min-h-[calc(100dvh-7.5rem)] flex-col space-y-4">
      {data.params.paramNotices.length > 0 && (
        <aside
          aria-label="Period parameter notices"
          className="mx-auto flex w-full max-w-[780px] items-start gap-2.5 rounded-md border border-info-border bg-info-bg/45 px-4 py-2.5 text-xs text-ink-secondary"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
          <ul className="space-y-1">
            {data.params.paramNotices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        </aside>
      )}

      <AnalystWorkspace data={data} />
    </div>
  );
}
