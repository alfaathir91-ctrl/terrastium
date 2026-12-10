export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <img
        src="/terrastium-icon.png"
        width={size}
        height={size}
        alt=""
        draggable={false}
      />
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
      <span className="brand-word">Terrastium</span>
    </a>
  );
}
