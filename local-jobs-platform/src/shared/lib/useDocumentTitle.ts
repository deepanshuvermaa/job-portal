import { useEffect } from 'react';

/** "Pricing | LocalJobs" in the tab and search results while the page is shown; the previous title comes back after. */
export function useDocumentTitle(heading: string): void {
  useEffect(() => {
    const before = document.title;
    document.title = `${heading} | LocalJobs`;
    return () => {
      document.title = before;
    };
  }, [heading]);
}
