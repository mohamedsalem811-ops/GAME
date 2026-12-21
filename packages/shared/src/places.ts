import { z } from 'zod';
import { OTP_LENGTH, phoneSchema } from './auth';
import { latLngSchema } from './geo';
import { windowChoiceSchema } from './windows';

/* ---- Saved places: the customer's door, kept for orders from any shop ---- */

/** The ready-made names; the customer can also type their own. */
export const PLACE_NAMES: [string, string][] = [
  ['البيت', 'Home'],
  ['الشغل', 'Work'],
  ['عند الأهل', 'Family'],
];

export const placeNameSchema = z.string().trim().min(1).max(30);

/** The pin page: the point, and the customer's tick to keep it under a name. */
export const recipientPinSchema = latLngSchema.extend({
  details: z.string().trim().max(200).optional(),
  /** The key from Wasly's own text message: only the customer's phone has it. */
  k: z.string().max(40).optional(),
  save: z.object({ name: placeNameSchema }).optional(),
  /** When the customer will be home, while delivery windows are on. */
  window: z.lazy(() => windowChoiceSchema).optional(),
});

/** One tap on a saved place on the pin page. */
export const usePlaceSchema = z.object({ placeId: z.string().uuid(), k: z.string().min(1).max(40), window: z.lazy(() => windowChoiceSchema).optional() });

/** What the pin page shows of a saved place: never the point, it already knows the door. */
export interface PlaceChoice {
  id: string;
  name: string;
  area: string | null;
  verified: boolean;
}

/** What a shop learns when it types a phone: the area only, never the point or details. */
export interface PlaceHint {
  area: string | null;
  verified: boolean;
  /** More than one saved place: the customer picks with one tap. */
  count: number;
}

/** A driver's tip for the next driver to this door. */
export const doorTipSchema = z.object({ text: z.string().trim().min(3).max(160) });

export interface DoorTipView {
  id: string;
  text: string;
  at: string;
}

/** The customer's own page ("مواقعي"): their places in full, with the tips drivers left. */
export interface MyPlaceView {
  id: string;
  name: string;
  lat: number;
  lng: number;
  area: string | null;
  details: string | null;
  verified: boolean;
  lastUsedAt: string;
  tips: DoorTipView[];
}

export const myPlaceUpdateSchema = z.object({
  name: placeNameSchema.optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  details: z.string().trim().max(200).nullable().optional(),
});

/** "مواقعي": the customer opens their places with an SMS code, or from Wasly's own pin link. */
export const myPlacesCodeSchema = z.object({ phone: phoneSchema });
export const myPlacesSignInSchema = z.union([
  z.object({ phone: phoneSchema, code: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), 'invalid_code') }),
  z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{10,40}$/), k: z.string().min(8).max(40) }),
]);
/** How long the page stays open after signing in. */
export const MY_PLACES_SESSION_MINUTES = 30;
export const MY_PLACES_SESSION_HEADER = 'x-places-session';
