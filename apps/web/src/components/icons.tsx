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

/* Studio tools. Drawn on the same grid as the set above. */
export const SelectIcon = make(<path d="M5 3.5l10 6.2-4.4 1.1L8.4 15z" />);
export const SofaIcon = make(
  <>
    <path d="M5 9.5V7a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2.5" />
    <path d="M3.5 11a1.5 1.5 0 0 1 3 0v1h7v-1a1.5 1.5 0 0 1 3 0v3.5h-13zM5 14.5V16M15 14.5V16" />
  </>,
);
export const DoorIcon = make(
  <>
    <path d="M3.5 16.5h13M5 16.5V4.5h1" />
    <path d="M5 4.5c5.8 0 10 4.7 10 12" strokeDasharray="1.6 2" />
  </>,
);
export const WindowIcon = make(
  <>
    <rect x="3.5" y="4" width="13" height="12" rx="1" />
    <path d="M10 4v12M3.5 10h13" />
  </>,
);
export const WallsIcon = make(
  <>
    <path d="M4 4h8v4h4v8H4z" />
    <circle cx="4" cy="4" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="12" cy="8" r="1.3" fill="currentColor" stroke="none" />
    <circle cx="16" cy="16" r="1.3" fill="currentColor" stroke="none" />
  </>,
);
/** A wall with a recess cut into it. */
export const NicheIcon = make(<path d="M3 5h4.5v3.5h5V5H17v10H3z" />);
export const RoomIcon = make(
  <>
    <path d="M3.5 3.5h13v13h-13z" />
    <path d="M3.5 12.5h3a3 3 0 0 0 3-3v-6" strokeDasharray="1.6 2" />
  </>,
);
export const SwatchIcon = make(
  <>
    <path d="M7 3.5H4.5v11a2 2 0 0 0 4 0v-11z" />
    <path d="M8.5 7.5l2.5-2.5 2.5 2.5-5 5M8.5 12.5h8v4h-10" />
  </>,
);
export const ArrangeIcon = make(
  <>
    <rect x="3.5" y="3.5" width="5.5" height="7" rx="1" />
    <rect x="11" y="9.5" width="5.5" height="7" rx="1" />
    <path d="M12 3.5h4.5V8M8 16.5H3.5V12M13.5 6l3-2.5M6.5 14l-3 2.5" />
  </>,
);
export const ClearanceIcon = make(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" rx="1" strokeDasharray="2 2" />
    <path d="M7 10h6M7 10l1.5-1.5M7 10l1.5 1.5M13 10l-1.5-1.5M13 10l-1.5 1.5" />
  </>,
);
export const MagnetIcon = make(
  <path d="M5 4h3v6a2 2 0 0 0 4 0V4h3v6a5 5 0 0 1-10 0zM5 7h3M12 7h3" />,
);
export const WalkIcon = make(
  <>
    <circle cx="11" cy="4" r="1.5" />
    <path d="M8 18l2-5.5 2.5 2V18M10 12.5l.8-4.5-3.3 1.5V12M10.8 8l2.2 2.5H15" />
  </>,
);
export const CloseIcon = make(<path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />);
export const MoreIcon = make(
  <>
    <circle cx="5" cy="10" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="10" r="1.1" fill="currentColor" stroke="none" />
  </>,
);
export const ChevronDownIcon = make(<path d="M5.5 8l4.5 4.5L14.5 8" />);
export const ChevronRightIcon = make(<path d="M8 5.5l4.5 4.5L8 14.5" />);
export const ShareIcon = make(
  <>
    <path d="M10 12.5V3.5M6.5 7L10 3.5 13.5 7" />
    <path d="M5.5 10H5a1.5 1.5 0 0 0-1.5 1.5v3A1.5 1.5 0 0 0 5 16h10a1.5 1.5 0 0 0 1.5-1.5v-3A1.5 1.5 0 0 0 15 10h-.5" />
  </>,
);
export const ImageIcon = make(
  <>
    <rect x="3.5" y="4" width="13" height="12" rx="1.5" />
    <circle cx="7.5" cy="8" r="1.3" />
    <path d="M3.5 14l4-3.5 3 2.5 2.5-2 3.5 3" />
  </>,
);
export const UploadIcon = make(
  <path d="M10 13V4M6.5 7.5L10 4l3.5 3.5M4 13v2A1.5 1.5 0 0 0 5.5 16.5h9A1.5 1.5 0 0 0 16 15v-2" />,
);
export const DetailsIcon = make(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" />
    <path d="M12 3.5v13M14.25 7h.01M14.25 10h.01" />
  </>,
);
export const PinIcon = make(
  <path d="M7 3.5h6M8 3.5v4.5l-2.5 3h9L12 8V3.5M10 11v5.5" />,
);
export const PlayIcon = make(<path d="M6.5 4.5v11l9-5.5z" />);
export const BagIcon = make(
  <>
    <path d="M4.5 7h11l-.8 9.5h-9.4z" />
    <path d="M7.5 7V6a2.5 2.5 0 0 1 5 0v1" />
  </>,
);
export const ShieldIcon = make(
  <>
    <path d="M10 3.5l5.5 2v4.2c0 3.3-2.3 5.8-5.5 6.8-3.2-1-5.5-3.5-5.5-6.8V5.5z" />
    <path d="M7.5 10l1.75 1.75L12.75 8.5" />
  </>,
);
