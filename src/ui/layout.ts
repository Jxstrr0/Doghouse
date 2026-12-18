// Which cab the screen shows: the portrait panel, or the landscape cab
// (milestone 9, plan v2.1 "Landscape and desktop").
//
// The landscape cab needs a screen wider than it is tall, at least 37.5
// lines of text wide and 18.75 tall: a phone on its side (640 x 300 or
// more at normal text) or a computer. An em in a media query is the
// browser's own text size, so with big text a phone on its side keeps the
// portrait panel, which scrolls and never clips, and a computer's window
// still gets the cab. Keep this query in step with the cab rules in
// style.css (`.screen[data-layout='cab']`), which only apply once the screen
// has been told.

export type Layout = 'portrait' | 'cab';

export const CAB_QUERY = '(orientation: landscape) and (min-width: 37.5em) and (min-height: 18.75em)';

/** The layout for the screen as it is now. */
export function currentLayout(): Layout {
  return window.matchMedia(CAB_QUERY).matches ? 'cab' : 'portrait';
}

/** Calls `onChange` whenever the phone turns or the window changes shape across the line. */
export function watchLayout(onChange: (layout: Layout) => void): () => void {
  const query = window.matchMedia(CAB_QUERY);
  const listener = (): void => onChange(query.matches ? 'cab' : 'portrait');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
