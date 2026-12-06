export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <svg width={size * 0.64} height={size * 0.64} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5.2h11.6v3.4H8.6v2.2H4Z" fill="currentColor" />
        <path d="M16.2 3.4 21.6 6.9 16.2 10.4Z" fill="currentColor" />
        <path d="M20 15.4H8.4v-3.4h7V9.8H20Z" fill="currentColor" />
        <path d="M7.8 13.6 2.4 17.1 7.8 20.6Z" fill="currentColor" />
      </svg>
    </span>
  );
}
