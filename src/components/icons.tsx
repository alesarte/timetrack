// Line icons drawn for Timetrack. Decorative: put the label on the button or link.
const paths = {
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  cash: <><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M15 9.2C14.6 8.3 13.5 7.9 12 7.9c-1.7 0-3 .7-3 2s1.3 1.8 3 2.1 3 .8 3 2.1-1.3 2-3 2c-1.5 0-2.6-.4-3-1.3M12 6.2v11.6" /></>,
  team: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5c1.9.9 3 2.9 3 5.5" /></>,
  building: <path d="M4 20.5V9l5-3v14.500M9 20.500V3.500h6v17M15 10h5v10.500M2.5 20.500h19" />,
  folder: <path d="M3 6.500a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  task: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m8 12 3 3 5-6" /></>,
  document: <path d="M6 3h9l4 4v14H6zM9.5 11h6M9.5 15h6" />,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  chart: <path d="M5 20v-7M12 20V4M19 20V9" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2.500v3M12 18.500v3M2.5 12h3M18.5 12h3M5.3 5.300l2.1 2.100M16.6 16.600l2.1 2.100M18.7 5.300l-2.1 2.100M7.4 16.600l-2.1 2.1" /></>,
  sidebar: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>,
  stopwatch: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.500v4M9.5 2.500h5M12 2.500V6" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />,
  plus: <path d="M12 5v14M5 12h14" />,
  moon: <path d="M20 14.500A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.500z" />,
  clip: <path d="m20 11-8.5 8.500a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.700l-8.4 8.400a1.6 1.6 0 0 1-2.3-2.300L14.5 7" />,
  sparkle: <path d="M12 3.500 14 10l6.500 2L14 14l-2 6.500L10 14l-6.500-2L10 10z" />,
  star: <path d="m12 3.500 2.6 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.800l-5.300 2.900 1.100-5.900L3.500 9.700l5.900-.8z" />,
  search: <><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 5.500 8.500 12l6.500 6.500" />,
  play: <path d="M8 5.200v13.600a.6.6 0 0 0 .9.500l11-6.800a.6.6 0 0 0 0-1l-11-6.800a.6.6 0 0 0-.9.500z" fill="currentColor" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.500v5.500M12 16.300v.1" /></>,
  next: <path d="m9 5.500 6.500 6.500L9 18.500" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  exit: <path d="M10 4H5v16h5M9 12h11M16 8l4 4-4 4" />,
};
export type IconName = keyof typeof paths;

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 fill-none stroke-current ${className}`} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}
