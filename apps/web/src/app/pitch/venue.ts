/**
 * The space the pitch reports on. On the day of the final, after `npm run venue`, set this to the
 * venue's space id (the folder name under public/spaces) and rebuild: the venue slide fills itself in.
 */
export const VENUE_SPACE_ID = 'auditorium';

/** How many separate scans the venue was captured in, and how long capture took (fill in on the day). */
export const VENUE_CAPTURE = { scans: 1, minutes: 6 };

/** Other spaces captured on the day, mentioned on the venue slide. */
export const VENUE_ALSO = 'Also captured today: the Floor 3 lift lobby and corridor outside (/spaces/auditorium-lobby).';
