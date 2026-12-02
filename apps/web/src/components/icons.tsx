/**
 * The product's icon set: authored SVG on a 20 px grid, 1.5 px strokes, round
 * joins. Decorative by default; pass `label` when the icon is the only content.
 */
import type { ReactNode, SVGProps } from "react";

type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { label?: string; size?: number };

function make(paths: ReactNode) {
  return function Icon({ label, size = 16, ...rest }: IconProps) {
    return (
      <svg
        viewBox="0 0 20 20"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={label ? undefined : true}
        role={label ? "img" : undefined}
        aria-label={label}
        focusable="false"
        {...rest}
      >
        {paths}
      </svg>
    );
  };
}

export const CheckIcon = make(<path d="M4.5 10.5l3.5 3.5 7.5-8" />);
export const ConflictIcon = make(
  <>
    <circle cx="10" cy="10" r="7" />
    <path d="M7.5 7.5l5 5M12.5 7.5l-5 5" />
  </>,
);
export const CautionIcon = make(
  <>
    <path d="M10 3.2l7 12.3H3z" />
    <path d="M10 8.2v3.3M10 13.7v.1" />
  </>,
);
export const PendingIcon = make(
  <>
    <circle cx="10" cy="10" r="7" strokeDasharray="2.5 2.5" />
  </>,
);
export const ArrowLeftIcon = make(<path d="M16 10H4M8.5 5.5L4 10l4.5 4.5" />);
export const ArrowRightIcon = make(<path d="M4 10h12M11.5 5.5L16 10l-4.5 4.5" />);
export const ArrowUpIcon = make(<path d="M10 16V4M5.5 8.5L10 4l4.5 4.5" />);
export const ArrowDownIcon = make(<path d="M10 4v12M5.5 11.5L10 16l4.5-4.5" />);
export const RotateLeftIcon = make(
  <>
    <path d="M4 5v4h4" />
    <path d="M4.5 9A6 6 0 1 1 6 14.5" />
  </>,
);
export const RotateRightIcon = make(
  <>
    <path d="M16 5v4h-4" />
    <path d="M15.5 9A6 6 0 1 0 14 14.5" />
  </>,
);
export const UndoIcon = make(
  <>
    <path d="M7.5 5L4 8.5 7.5 12" />
    <path d="M4 8.5h8a4 4 0 0 1 0 8H9" />
  </>,
);
export const RedoIcon = make(
  <>
    <path d="M12.5 5L16 8.5 12.5 12" />
    <path d="M16 8.5H8a4 4 0 0 0 0 8h3" />
  </>,
);
export const PlusIcon = make(<path d="M10 4v12M4 10h12" />);
export const MinusIcon = make(<path d="M4 10h12" />);
export const FitIcon = make(
  <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />,
);
export const LockIcon = make(
  <>
    <rect x="4.5" y="9" width="11" height="7.5" rx="1.5" />
    <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
  </>,
);
export const PlanIcon = make(
  <>
    <path d="M3.5 3.5h13v13h-13z" />
    <path d="M3.5 10h6v6.5M12.5 3.5v4" />
  </>,
);
export const CubeIcon = make(
  <>
    <path d="M10 2.8l6.3 3.6v7.2L10 17.2l-6.3-3.6V6.4z" />
    <path d="M3.7 6.4L10 10l6.3-3.6M10 10v7.2" />
  </>,
);
export const SplitIcon = make(
  <>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <path d="M10 4v12" />
  </>,
);
export const HistoryIcon = make(
  <>
    <path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6" />
    <path d="M3.5 3.5v3.5H7M10 6.5V10l2.5 2" />
  </>,
);
export const TrashIcon = make(
  <>
    <path d="M4 6h12M8 6V4h4v2M5.5 6l.8 10h7.4l.8-10" />
  </>,
);
export const CopyIcon = make(
  <>
    <rect x="7" y="7" width="9" height="9" rx="1.5" />
    <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" />
  </>,
);
export const PencilIcon = make(<path d="M12.5 4.5l3 3L7 16H4v-3z" />);
export const RulerIcon = make(
  <>
    <path d="M3 13.5L13.5 3 17 6.5 6.5 17z" />
    <path d="M7 9.5l1.5 1.5M9.5 7l1.5 1.5M12 4.5l1.5 1.5" />
  </>,
);
export const ChatIcon = make(
  <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h0A1.5 1.5 0 0 1 4 11.5z" />,
);
export const SearchIcon = make(
  <>
    <circle cx="8.75" cy="8.75" r="4.75" />
    <path d="M12.25 12.25L16 16" />
  </>,
);
export const StarIcon = make(
  <path d="M10 3.5l1.95 4.1 4.5.55-3.3 3.1.85 4.45L10 13.5l-4 2.2.85-4.45-3.3-3.1 4.5-.55z" />,
);
export const CameraIcon = make(
  <>
    <path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h1.75L8 4h4l1.25 1.5H15A1.5 1.5 0 0 1 16.5 7v7a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 14z" />
    <circle cx="10" cy="10.25" r="2.75" />
  </>,
);
export const ArchiveIcon = make(
  <>
    <rect x="3.5" y="4" width="13" height="3.5" rx="1" />
    <path d="M4.75 7.5v7A1.5 1.5 0 0 0 6.25 16h7.5a1.5 1.5 0 0 0 1.5-1.5v-7M8.25 10.5h3.5" />
  </>,
);
