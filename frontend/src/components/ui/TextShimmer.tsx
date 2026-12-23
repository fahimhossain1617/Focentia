import s from './TextShimmer.module.css';

export default function TextShimmer({
  children,
  duration = 1.4,
  className = '',
}: {
  children: string;
  duration?: number;
  className?: string;
}) {
  return (
    <span className={`${s.shimmer} ${className}`} style={{ animationDuration: `${duration}s` }}>
      {children}
    </span>
  );
}
