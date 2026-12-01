import type { ReactNode } from "react";
export { Brand } from "./brand";

const paths = {
  star: "m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9L12 3Z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  key: "M14 7a5 5 0 1 1-3 9L5 22H2v-3l7-7 M17 7h.01",
  moon: "M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z",
  sun: "M12 2v2 M12 20v2 M2 12h2 M20 12h2 M4.9 4.9l1.4 1.4 m11.4 11.4 1.4 1.4 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2",
  database: "M20 5c0 2-3.6 3.5-8 3.5S4 7 4 5s3.6-3.5 8-3.5 8 1.6 8 3.5Z M4 5v7c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V5 M4 12v6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5v-6",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  server: "M3 3h18v7H3z M3 14h18v7H3z M7 6.5h.1 M7 17.5h.1 M11 6.5h6 M11 17.5h6",
  archive: "M3 4h18v4H3z M5 8v12h14V8 M10 12h4",
  trash: "M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  users: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M21 21v-2a4 4 0 0 0-3-3.9 M17 3.3a4 4 0 0 1 0 7.4",
  settings: "M4 6h16 M4 12h16 M4 18h16 M8 4v4 M16 10v4 M10 16v4",
  search: "M15.5 15.5 21 21 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
  plus: "M12 5v14 M5 12h14",
  chevron: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  hide: "m3 3 18 18 M10 6c.6-.1 1.3-.2 2-.2 6.5 0 10 6.2 10 6.2a15 15 0 0 1-3 3.4 M6.1 7.7A14 14 0 0 0 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.5-.6",
  edit: "m4 16-1 5 5-1L20 8l-4-4L4 16Z M14 6l4 4",
  note: "M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6",
  clock: "M12 7v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  logout: "M10 3H4v18h6 M9 12h12 m-4-4 4 4-4 4",
  shield: "m12 22-2-1.4C5.5 17.6 4 14.5 4 9V5l8-3 8 3v4c0 5.5-1.5 8.6-6 11.6L12 22Z M8.5 12l2.2 2.2 4.8-4.8",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  close: "m6 6 12 12 M18 6 6 18",
  back: "m15 6-6 6 6 6",
  check: "m5 12 4 4L19 6",
  loader: "M21 12a9 9 0 1 1-9-9",
  more: "M12 5h.01 M12 12h.01 M12 19h.01",
  alert: "M12 3 2 21h20L12 3Z M12 9v5 M12 17h.01",
  info: "M12 11v6 M12 7h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  upload: "M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5",
};

export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Select({ label, value, options, onChange, hideLabel = false }: {
  label: string; value: string; options: readonly string[]; onChange: (value: string) => void; hideLabel?: boolean;
}) {
  return <label className="select-wrap"><span className={hideLabel ? "sr-only" : undefined}>{label}</span><span className="select-field"><select value={value} onChange={event => onChange(event.target.value)}>
    {options.map(option => <option key={option}>{option}</option>)}
  </select><Icon name="down" size={13} /></span></label>;
}

export function Empty({ icon = "search", title, children }: { icon?: IconName; title: string; children: ReactNode }) {
  return <div className="empty"><span className="tile"><Icon name={icon} size={22} /></span><strong>{title}</strong><p>{children}</p></div>;
}
