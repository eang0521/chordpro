import { useEffect } from 'react';

// The title index.html gives the page: the home page's, which search results show.
const DEFAULT_TITLE = document.title;

/**
 * Names the browser tab for the screen showing: "Abide · R4E Worship", so tabs, history and
 * bookmarks say which song or set they are. null (or blank) is the home page's title; undefined
 * leaves the tab to another screen's call, so a page App doesn't name can name itself.
 */
export function usePageTitle(name: string | null | undefined) {
  const part = name?.trim();
  const owns = name !== undefined;
  useEffect(() => {
    if (!owns) return;
    document.title = part ? `${part} · R4E Worship` : DEFAULT_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [owns, part]);
}
