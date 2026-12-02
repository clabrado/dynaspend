// The one link component for Dynatrace deep links. A null href renders a disabled label with the reason,
// never a dead link. Links open in a new tab and carry a visible arrow. A click does not also open the row.
import React from "react";

export const DtLink = ({ href, children, className = "kit-link", testId }: { href: string | null; children: React.ReactNode; className?: string; testId?: string }) =>
  href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer" data-testid={testId}
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {children}<span className="kit-ext" aria-hidden="true"> ↗</span>
    </a>
  ) : (
    <span className={`${className} is-disabled`} data-testid={testId ? `${testId}-na` : undefined} title="Available inside Dynatrace">{children}</span>
  );
