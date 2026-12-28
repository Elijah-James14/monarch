"use client";

import * as React from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { WorkspaceMetadata } from "@/lib/db/queries/workspace-meta";
import { WorkspaceHeader } from "@/components/layout/workspace-header";
import { WorkspaceSidebarContent } from "@/components/layout/workspace-sidebar";

export interface WorkspaceShellProps {
  metadata: WorkspaceMetadata;
  children: React.ReactNode;
}

export function WorkspaceShell({ metadata, children }: WorkspaceShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-canvas text-ink">
        <a
          href="#main-content"
          className="fixed left-4 top-3 z-50 -translate-y-24 rounded-md bg-brand px-4 py-2.5 text-sm font-medium text-brand-ink shadow-sm transition-transform motion-reduce:transition-none focus:translate-y-0 focus:outline-none focus:ring-2 focus:ring-bronze focus:ring-offset-2 print:hidden"
        >
          Skip to main content
        </a>

        {/* Desktop Persistent Sidebar — distinct subtle chrome plane */}
        <aside
          aria-label="Workspace navigation"
          className="hidden w-64 shrink-0 border-r border-border bg-surface-subtle lg:sticky lg:top-0 lg:block lg:h-screen print:hidden"
        >
          <WorkspaceSidebarContent metadata={metadata} />
        </aside>

        {/* Mobile Navigation Drawer */}
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent
            side="left"
            size="sm"
            closeLabel="Close navigation menu"
            className="bg-surface-subtle p-0"
          >
            <SheetTitle className="sr-only">MONARCH Workspace Navigation</SheetTitle>
            <SheetDescription className="sr-only">
              Navigate between MONARCH Intelligence reporting and analytics modules.
            </SheetDescription>
            <WorkspaceSidebarContent
              metadata={metadata}
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </SheetContent>
        </Sheet>

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <WorkspaceHeader
            metadata={metadata}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 outline-none sm:px-6 lg:py-6 print:max-w-none print:px-0 print:py-0"
          >
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
