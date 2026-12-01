import { useId } from "react";

export function VaultLogo({ size = 44 }: { size?: number }) {
  return <svg className="vault-logo" aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 64 64" fill="none">
    <rect x="2" y="2" width="60" height="60" rx="18" fill="currentColor" opacity=".1" />
    <rect x="10" y="10" width="44" height="44" rx="12" stroke="currentColor" strokeWidth="2" />
    <circle cx="32" cy="32" r="12" stroke="currentColor" strokeWidth="2" />
    <path d="M32 15v5m0 24v5M15 32h5m24 0h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="32" cy="30" r="3" fill="currentColor" />
    <path d="M32 33v5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}

export function Brand() {
  return <div className="brand"><span className="brand-mark"><VaultLogo /></span><span className="brand-name">Inno<span>Vault</span></span></div>;
}

export function VaultIllustration() {
  const id = useId().replaceAll(":", "");
  const paint = (name: string) => `url(#${id}-${name})`;
  return <svg className="account-vault" aria-hidden="true" focusable="false" viewBox="0 0 460 280" fill="none">
    <defs>
      <linearGradient id={`${id}-metal`} x1="0" y1="0" x2="170" y2="180" gradientUnits="userSpaceOnUse"><stop stopColor="#49658a" /><stop offset=".45" stopColor="#2a405e" /><stop offset="1" stopColor="#1c2d46" /></linearGradient>
      <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="130" y2="170" gradientUnits="userSpaceOnUse"><stop stopColor="#a3c1e8" stopOpacity=".9" /><stop offset=".5" stopColor="#627fa3" /><stop offset="1" stopColor="#354e6e" /></linearGradient>
      <linearGradient id={`${id}-side`} x1="0" y1="0" x2="30" y2="150" gradientUnits="userSpaceOnUse"><stop stopColor="#415a7b" /><stop offset="1" stopColor="#14243b" /></linearGradient>
      <linearGradient id={`${id}-shackle`} x1="20" y1="-35" x2="85" y2="45" gradientUnits="userSpaceOnUse"><stop stopColor="#d1e4ff" /><stop offset=".45" stopColor="#809fc7" /><stop offset="1" stopColor="#4b688d" /></linearGradient>
      <linearGradient id={`${id}-card`} x1="0" y1="0" x2="110" y2="120" gradientUnits="userSpaceOnUse"><stop stopColor="#354f72" /><stop offset="1" stopColor="#1b2d46" /></linearGradient>
      <radialGradient id={`${id}-glow`}><stop stopColor="#6d9ee3" stopOpacity=".16" /><stop offset="1" stopColor="#6d9ee3" stopOpacity="0" /></radialGradient>
      <filter id={`${id}-shadow`} x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="7" /></filter>
    </defs>
    <ellipse cx="236" cy="143" rx="212" ry="127" fill={paint("glow")} />
    <path d="M28 253h404M54 266h352" stroke="#4d6c96" strokeOpacity=".16" strokeLinecap="round" />
    <g filter={paint("shadow")} fill="#080e19"><ellipse cx="226" cy="252" rx="100" ry="11" opacity=".65" /><ellipse cx="95" cy="252" rx="62" ry="10" opacity=".65" /><ellipse cx="359" cy="252" rx="57" ry="9" opacity=".4" /></g>

    {/* Identity is the furthest layer, partly concealed by the vault. */}
    <g transform="translate(299 121)">
      <rect x="10" y="-9" width="108" height="124" rx="14" fill="#19283e" stroke="#4b6689" strokeOpacity=".6" />
      <path d="m105 1 10-10c3 2 3 6 3 11v99c0 8-4 12-13 16V1Z" fill={paint("side")} />
      <rect width="108" height="124" rx="14" fill={paint("card")} stroke="#7896bd" strokeOpacity=".7" />
      <path d="M14 1h79c7 0 12 4 14 11" stroke="#c1d8f8" strokeOpacity=".5" strokeLinecap="round" />
      <path d="M1 29h106" stroke="#718db4" strokeOpacity=".4" />
      <rect x="15" y="12" width="19" height="5" rx="2.5" fill="#a8c9f2" fillOpacity=".65" />
      <circle cx="84" cy="15" r="2" fill="#a8c9f2" fillOpacity=".5" />
      <rect x="13" y="43" width="35" height="41" rx="8" fill="#7e9bc0" fillOpacity=".12" stroke="#7795ba" strokeOpacity=".35" />
      <circle cx="30.5" cy="57" r="7" fill="#a5c1e5" fillOpacity=".8" />
      <path d="M20 77c0-6 4-10 10.5-10S41 71 41 77" fill="#a5c1e5" fillOpacity=".65" />
      <path d="M59 50h34m-34 12h25m-25 12h29M15 102h43" stroke="#9bb9df" strokeWidth="3" strokeLinecap="round" strokeOpacity=".55" />
      <circle cx="88" cy="102" r="11" fill="#3c5b80" stroke="#8eaed7" strokeOpacity=".7" />
      <path d="m83 102 3 3 6-7" stroke="#c1dcff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </g>

    {/* Beveled edges and a recessed dial give the middle layer its depth. */}
    <g transform="translate(140 69)">
      <rect x="14" y="-12" width="164" height="176" rx="22" fill="#20324b" stroke="#6e8bb0" strokeOpacity=".5" />
      <path d="M155 0 169-12c6 3 9 8 9 15v140c0 12-4 18-18 29l-5-172Z" fill={paint("side")} stroke="#536e92" strokeOpacity=".5" />
      <path d="M16 0 30-12h126c6 0 10 1 13 3L155 3 16 0Z" fill="#536e92" fillOpacity=".65" />
      <rect width="164" height="176" rx="22" fill={paint("metal")} stroke={paint("edge")} strokeWidth="1.5" />
      <rect x="10" y="10" width="144" height="156" rx="15" fill="#1d304b" stroke="#18283e" strokeWidth="2" />
      <path d="M25 11h112c9 0 16 6 16 15" stroke="#97b7df" strokeOpacity=".45" strokeLinecap="round" />
      <path d="M11 26v123c0 9 6 16 15 16" stroke="#4f6a8e" strokeOpacity=".6" strokeLinecap="round" />
      <g fill="#a7c4e9" fillOpacity=".55"><circle cx="23" cy="24" r="2.5" /><circle cx="141" cy="24" r="2.5" /><circle cx="23" cy="152" r="2.5" /><circle cx="141" cy="152" r="2.5" /></g>
      <rect x="149" y="46" width="11" height="25" rx="4" fill="#5c7698" stroke="#8aa6cb" strokeOpacity=".5" />
      <rect x="149" y="107" width="11" height="25" rx="4" fill="#4a668a" stroke="#8aa6cb" strokeOpacity=".45" />
      <circle cx="82" cy="88" r="49" fill="#101f34" stroke="#607fa5" strokeOpacity=".65" />
      <circle cx="82" cy="86" r="43" fill={paint("metal")} stroke="#a4c4ec" strokeWidth="1.5" />
      <circle cx="82" cy="86" r="32" fill="#1d304b" stroke="#6f90ba" />
      <path d="M82 38v16m0 64v16M34 86h16m64 0h16" stroke="#14243b" strokeWidth="7" strokeLinecap="round" />
      <path d="M82 36v16m0 64v16M34 84h16m64 0h16" stroke="#b0cff5" strokeWidth="4" strokeLinecap="round" />
      <circle cx="82" cy="81" r="6" fill="#c8e0ff" />
      <path d="M82 87v12" stroke="#c8e0ff" strokeWidth="4" strokeLinecap="round" />
      <rect x="61" y="147" width="42" height="4" rx="2" fill="#97b9e6" fillOpacity=".35" />
    </g>

    {/* The padlock sits closest to the viewer, overlapping the vault edge. */}
    <g transform="translate(42 145)">
      <path d="M32 17v-33a25 25 0 0 1 50 0v33" stroke="#13243c" strokeWidth="13" strokeLinecap="round" />
      <path d="M28 14v-33a25 25 0 0 1 50 0v33" stroke={paint("shackle")} strokeWidth="10" strokeLinecap="round" />
      <path d="M26-18a27 27 0 0 1 14-25" stroke="#d4e6ff" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" />
      <rect x="10" y="2" width="106" height="88" rx="19" fill="#1c2d46" stroke="#617ea5" strokeOpacity=".6" />
      <path d="m101 12 10-9c3 4 5 8 5 15v53c0 8-4 15-15 22V12Z" fill={paint("side")} />
      <rect y="12" width="106" height="88" rx="19" fill={paint("metal")} stroke={paint("edge")} strokeWidth="1.5" />
      <path d="M18 13h70c10 0 17 7 17 17" stroke="#c2dbfb" strokeOpacity=".55" strokeLinecap="round" />
      <rect x="8" y="20" width="90" height="72" rx="13" stroke="#94b2d8" strokeOpacity=".2" />
      <circle cx="53" cy="53" r="13" fill="#17283f" stroke="#799ac3" strokeOpacity=".8" />
      <circle cx="53" cy="51" r="5" fill="#c6dfff" />
      <path d="M53 56v12" stroke="#c6dfff" strokeWidth="4" strokeLinecap="round" />
      <path d="M36 84h34" stroke="#96b4dc" strokeOpacity=".3" strokeWidth="2" strokeLinecap="round" />
    </g>
  </svg>;
}
