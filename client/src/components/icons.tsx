/** Small inline SVG icons (no icon library). They use currentColor, so they follow the button text colour. */
type P = { className?: string };
const base = (className?: string) => ({
  className: className || 'h-5 w-5', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
});

/** Fork and knife. */
export const DineInIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M7 3v8" /><path d="M4.5 3v5a2.5 2.5 0 0 0 5 0V3" /><path d="M7 11v10" />
    <path d="M17 21V3c-2.2 1.2-3.5 3.6-3.5 7v3h3.5" />
  </svg>
);

/** Shopping bag. */
export const TakeawayIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <path d="M5 8h14l-1 13H6L5 8z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" />
  </svg>
);

/** Delivery scooter with a box. */
export const DeliveryIcon = ({ className }: P) => (
  <svg {...base(className)}>
    <circle cx="6" cy="17" r="2.5" /><circle cx="18" cy="17" r="2.5" />
    <path d="M8.5 17h7" /><path d="M15.5 17l-2-7h3l2.5 4.5" /><path d="M13.5 10h-2" />
    <rect x="3" y="8" width="6" height="5" rx="0.5" /><path d="M3.5 13.5L6 14.5" />
  </svg>
);

export const TYPE_ICON = { dine_in: DineInIcon, takeaway: TakeawayIcon, delivery: DeliveryIcon } as const;
