const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const TakeoffIcon = () => (
  <svg {...base}><path d="M2.5 19h19" /><path d="m3.6 11.4 2.6 3.3c.4.5 1 .7 1.6.5L20 11.6c1-.3 1.6-1.3 1.3-2.3-.3-1-1.4-1.5-2.4-1.2l-4.4 1.3L8.6 4.6l-2 .6 3.3 5.2-4 1.2-2-1.6-1.4.4 1.1 1Z" /></svg>
);
export const LandingIcon = () => (
  <svg {...base}><path d="M2.5 19h19" /><path d="M3.8 6.4 4 10.6c0 .6.5 1.2 1.1 1.4l12.4 3.4c1 .3 2.1-.3 2.3-1.3.3-1-.3-2.1-1.3-2.3l-4.4-1.2-2.6-6.8-2-.6.6 6.1-4-1.1-.9-2.4-1.4-.4Z" /></svg>
);
export const CalendarIcon = () => (
  <svg {...base}><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
);
export const PersonIcon = () => (
  <svg {...base}><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5" /></svg>
);
export const SwapIcon = () => (
  <svg {...base}><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" /></svg>
);
export const SparkIcon = () => (
  <svg {...base}><path d="M12 3c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7Z" /><path d="M19 15.5c.3 1.6 1 2.3 2.5 2.5-1.6.3-2.3 1-2.5 2.5-.3-1.6-1-2.3-2.5-2.5 1.6-.3 2.3-1 2.5-2.5Z" /></svg>
);
export const BellIcon = () => (
  <svg {...base}><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
);
export const FilterIcon = () => (
  <svg {...base}><path d="M4 6h16M7 12h10M10 18h4" /></svg>
);
export const ReturnIcon = () => (
  <svg {...base}><path d="M4 8.5h14l-3.5-3.5M20 15.5H6l3.5 3.5" /></svg>
);
export const MicIcon = () => (
  <svg {...base}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
);
export const SendIcon = () => (
  <svg {...base}><path d="M5 12h13M13 6l6 6-6 6" /></svg>
);
export const StopIcon = () => (
  <svg {...base}><rect x="7" y="7" width="10" height="10" rx="2" /></svg>
);
