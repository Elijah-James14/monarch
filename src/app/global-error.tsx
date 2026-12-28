"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("Root application error:", error);
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          backgroundColor: "#0b0f13",
          color: "#f1f5f9",
          fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, sans-serif",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
        }}
      >
        <title>Application Error · MONARCH Intelligence</title>
        <main
          style={{
            width: "100%",
            maxWidth: "32rem",
            backgroundColor: "#141b24",
            border: "1px solid #232d3b",
            borderRadius: "8px",
            padding: "1.5rem",
            boxShadow: "0 4px 12px 0 rgb(0 0 0 / 0.36)",
          }}
        >
          <div role="alert">
            <h1 style={{ margin: "0 0 0.5rem", fontSize: "1.25rem", fontWeight: 600 }}>
              MONARCH Intelligence encountered a system error
            </h1>
            <p
              style={{
                margin: "0 0 1rem",
                fontSize: "0.875rem",
                lineHeight: 1.6,
                color: "#cbd5e1",
              }}
            >
              An unexpected application error interrupted rendering. No financial records or ledger data were modified.
            </p>
            {digest ? (
              <p
                style={{
                  margin: "0 0 1rem",
                  fontSize: "0.75rem",
                  fontFamily: "IBM Plex Mono, ui-monospace, monospace",
                  color: "#94a3b8",
                }}
              >
                Reference: {digest}
              </p>
            ) : null}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => retry()}
                style={{
                  minHeight: "44px",
                  padding: "0 1rem",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#10b981",
                  color: "#031d14",
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reload workspace
              </button>
              <Link
                href="/dashboard"
                style={{
                  minHeight: "44px",
                  padding: "0 1rem",
                  borderRadius: "6px",
                  border: "1px solid #475569",
                  backgroundColor: "#10161d",
                  color: "#f1f5f9",
                  fontSize: "0.875rem",
                  fontWeight: 500,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                Return to Overview
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
