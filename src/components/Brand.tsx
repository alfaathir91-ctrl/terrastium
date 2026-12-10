export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M5.5 22.5 11 12l4.2 6.4L18.4 14l8.1 8.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M5.5 25.5h21"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          opacity=".6"
        />
        <circle cx="24.5" cy="8.5" r="2.2" fill="currentColor" />
      </svg>
    </span>
  );
}

type Props = {
  compact?: boolean;
  href?: string;
};

export default function Brand({ compact = false, href = "/" }: Props) {
  return (
    <a className={`brand ${compact ? "brand-compact" : ""}`} href={href}>
      <LogoMark size={compact ? 28 : 32} />
      <span className="brand-word">
        Terrastium<span className="brand-dot">.</span>
      </span>
    </a>
  );
}
