const P: Record<string, string> = {
  count: "M3 7.5h18v9H3z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M6 10v0M18 14v0",
  history: "M12 7v5l3 2 M20.5 12a8.5 8.5 0 1 1-2.6-6.1 M20.5 3.5v3.8h-3.8",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9 M15 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z M9 19.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z",
  torch: "M13 3 6 13.5h5L10.5 21 18 10h-5.2z", photo: "M4 5h16v14H4z M4 16l4.5-4.5 4 4L15.5 13l4.500 3.500 M15.500 9v0",
  cameraOff: "M4 4l16 16 M8.500 6.500H14v5.500 M14 10.500l6-3.500v10l-3-1.750 M14 14.500v3H4v-11h1.500",
  close: "M6 6l12 12M18 6 6 18", undo: "M8 5 4 9l4 4 M4 9h10a5.500 5.500 0 0 1 0 11h-4", plus: "M12 5v14M5 12h14", minus: "M5 12h14", trash: "M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7", right: "M9 5l7 7-7 7", check: "M5 12.500l4.500 4.500L19 7.500", share: "M12 15V4M8 7.500 12 3.500l4 4M5 13v6.500h14V13",
};
export const Icon = ({ n, s = 24 }: { n: keyof typeof P | string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {P[n].split(/(?<=[\dzv]) ?(?=M)/).map(d => <path d={d} />)}
  </svg>
);
