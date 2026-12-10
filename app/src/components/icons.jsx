// Ikoner som inline-SVG, samma som i prototyp A. De är dekorativa: texten eller aria-label bär innebörden.
const Svg = ({ children, size = 24 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">{children}</svg>
);

export const MenuIcon = props => <Svg {...props}><path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" /></Svg>;
export const SearchIcon = props => <Svg {...props}><path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z" /></Svg>;
export const HomeIcon = props => <Svg {...props}><path d="M12 3 3 10.5V21h6v-6h6v6h6V10.5z" /></Svg>;
export const HistoryIcon = props => <Svg {...props}><path d="M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3zm-1 5v5l4.25 2.52.77-1.28L13.5 12.2V8z" /></Svg>;
export const SavedIcon = props => <Svg {...props}><path d="M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z" /></Svg>;
export const StudioIcon = props => <Svg {...props}><path d="M21 6h-7.6l3.3-3.3-.7-.7L12 6 8 2l-.7.7L10.6 6H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm0 14H3V8h18v12zM9 10v8l7-4z" /></Svg>;
export const ShareIcon = props => <Svg {...props}><path d="M18 16a3 3 0 0 0-2.4 1.2l-7-3.5a3 3 0 0 0 0-1.4l7-3.5A3 3 0 1 0 15 7l-7 3.5a3 3 0 1 0 0 3l7 3.5A3 3 0 1 0 18 16z" /></Svg>;
export const UploadIcon = props => <Svg {...props}><path d="M5 20h14v-2H5zm7-16-5 5h3v6h4V9h3z" /></Svg>;
// Spelarens ikoner, samma som i prototypens spelare
export const PlayIcon = props => <Svg {...props}><path d="M8 5.5v13l10.5-6.5z" /></Svg>;
export const PauseIcon = props => <Svg {...props}><path d="M6.5 5h4v14h-4zm7 0h4v14h-4z" /></Svg>;
export const BackIcon = props => <Svg {...props}><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" /><text x="12" y="16.3" fontSize="6.6" fontWeight="700" textAnchor="middle" fill="currentColor" fontFamily="system-ui,sans-serif">10</text></Svg>;
export const ForwardIcon = props => <Svg {...props}><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z" /><text x="12" y="16.3" fontSize="6.6" fontWeight="700" textAnchor="middle" fill="currentColor" fontFamily="system-ui,sans-serif">10</text></Svg>;
export const VolumeIcon = props => <Svg {...props}><path d="M3 9.5v5h4l5 4.5v-14L7 9.5H3zm13.5 2.5A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" /></Svg>;
export const MuteIcon = props => <Svg {...props}><path d="M3 9.5v5h4l5 4.5v-14L7 9.5H3zm13.6 2.5 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z" /></Svg>;
export const CaptionsIcon = props => <Svg {...props}><path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1z" /></Svg>;
export const FullscreenIcon = props => <Svg {...props}><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" /></Svg>;
export const ExitFullscreenIcon = props => <Svg {...props}><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" /></Svg>;
export const EditIcon = props => <Svg {...props}><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z" /></Svg>;
export const DeleteIcon = props => <Svg {...props}><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z" /></Svg>;
// Kurser (videobibliotek) och bock för prenumerationerna, i samma stil som Material-ikonerna ovan
export const CoursesIcon = props => <Svg {...props}><path d="M4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm16-4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8 12.5v-9l6 4.5-6 4.5z" /></Svg>;
export const CheckIcon = props => <Svg {...props}><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" /></Svg>;
export const PlusIcon = props => <Svg {...props}><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" /></Svg>;
export const SunIcon = props => <Svg {...props}><circle cx="12" cy="12" r="4.5" /><path stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7" /></Svg>;
export const MoonIcon = props => <Svg {...props}><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z" /></Svg>;
