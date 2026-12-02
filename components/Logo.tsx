/** Marca Aprova Pro: moldura de câmera do RECPRO com um check laranja no centro. */
export function Mark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="#0f0d0c" />
      <g fill="none" stroke="#FF7A00" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round">
        <path d="M116 196v-52a28 28 0 0 1 28-28h52" /><path d="M316 116h52a28 28 0 0 1 28 28v52" />
        <path d="M396 316v52a28 28 0 0 1-28 28h-52" /><path d="M196 396h-52a28 28 0 0 1-28-28v-52" />
      </g>
      <path d="M196 262l44 44 84-92" fill="none" stroke="#FF7A00" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export default function Logo({ size = "size-8" }: { size?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Mark className={size} />
      <span className="text-[17px] font-extrabold tracking-tight" style={{ fontStretch: "112%" }}>Aprova <span className="text-accent">Pro</span></span>
    </span>
  );
}
