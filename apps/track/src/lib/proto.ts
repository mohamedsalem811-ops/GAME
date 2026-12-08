/** The step 2 prototypes with sample data: only where SHOW_PROTOTYPES=1, never for real customers. */
export const SHOW_PROTOTYPES = process.env.SHOW_PROTOTYPES === '1';
/** Prototype ids look like WS-4830; real links carry a long random token. */
export const PROTO_ID = /^WS-\d{1,6}$/;
