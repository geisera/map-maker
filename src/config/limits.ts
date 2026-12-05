// The most maps one account keeps at once (shared by the server and the Your maps page).
// Maps with a print order don't count.
export const maxActiveMaps = 5;

// AI illustrations (each new illustration or edit) a day, counted from midnight in New York. A visitor is
// their account if they have one, or else their browser. A paid order starts the visitor's count again.
export const illustrationsPerVisitorPerDay = 4;
export const illustrationsPerAddressPerDay = 8;
