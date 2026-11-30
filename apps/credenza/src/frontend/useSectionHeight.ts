// How tall the part of a section under its pinned header may be, following the window: going full screen,
// leaving it, or resizing it changes the space there is (pinned-height.ts works it out).

import { useEffect, useState } from 'react';
import { pageHeight, pinnedHeight, windowSize } from './pinned-height';

const RESIZE_CHECK_MS = 1000;

/** `header` is what the pinned part above takes, in pixels. */
export function useSectionHeight(header: number): number {
  const current = () => pinnedHeight(pageHeight(windowSize())) - header;
  const [height, setHeight] = useState(current);
  useEffect(() => {
    const timer = setInterval(() => {
      const next = pinnedHeight(pageHeight(windowSize())) - header;
      setHeight((was) => (was === next ? was : next));
    }, RESIZE_CHECK_MS);
    return () => clearInterval(timer);
  }, [header]);
  return height;
}
