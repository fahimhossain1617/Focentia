import React from "react";

interface PdfNavIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
  className?: string;
  active?: boolean;
}

/**
 * Custom duotone PDF navigation icon (24px grid, rounded caps/joins).
 * Rounded document with a folded top-right corner and a crisp "PDF" tag at the lower part.
 * Uses currentColor so active states pick up the accent color and inactive states use nav neutral.
 */
export const PdfNavIcon: React.FC<PdfNavIconProps> = ({
  size = 22,
  className = "",
  strokeWidth = 1.85,
  active = false,
  ...props
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {/* Duotone soft tinted document body fill */}
      <path
        d="M6.25 3.25H13.5L18.75 8.5V18.5C18.75 19.7426 17.7426 20.75 16.5 20.75H6.25C5.00736 20.75 4 19.7426 4 18.5V5.5C4 4.25736 5.00736 3.25 6.25 3.25Z"
        fill="currentColor"
        fillOpacity={active ? 0.16 : 0.1}
      />

      {/* Document outline with folded top-right corner */}
      <path
        d="M13.5 3.25H6.25C5.00736 3.25 4 4.25736 4 5.5V18.5C4 19.7426 5.00736 20.75 6.25 20.75H16.5C17.7426 20.75 18.75 19.7426 18.75 18.5V8.5M13.5 3.25L18.75 8.5M13.5 3.25V7.25C13.5 7.94036 14.0596 8.5 14.75 8.5H18.75"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Refined lower "PDF" pill badge */}
      <rect
        x="3.25"
        y="12.25"
        width="16.25"
        height="6.25"
        rx="2.1"
        fill="currentColor"
        fillOpacity={active ? 0.96 : 0.88}
      />

      {/* Crisp geometric "PDF" letters knocked out inside the badge */}
      <text
        x="11.375"
        y="16.75"
        textAnchor="middle"
        fontSize="5.2"
        fontWeight="800"
        letterSpacing="0.45"
        fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
        fill="var(--color-surface, #ffffff)"
      >
        PDF
      </text>
    </svg>
  );
};

export default PdfNavIcon;
