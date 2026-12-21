import type { FeatureFlags, HandlingOption, ShopHours, VoiceView } from "@wasly/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import type {
  AddressInput,
  SellerMoney,
  AutoPayout,
  BankAccountView,
  PayoutChannel,
  SellerDocLink,
  AssignedDriver,
  CreateOrderInput,
  FailReason,
  OrderEventView,
  OrderStatus,
  ParcelSize,
  PhotoView,
  Quote,
  SellerLiveView,
  ChatView,
  SendMessageInput,
  QuoteRequest,
  QuoteResponse,
  SellerProfileInput,
  SellerDeal,
  VehicleType,
  ReturnCheckInput,
  TicketSummary,
  TermsStatus,
  SavedCustomer,
  SellerRatingTag,
  RecipientCheck,
  WindowChoices,
} from "@wasly/shared";
import { useAuth } from "../auth";
import { voiceForm } from "../voice";

export interface ZoneRef {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface SellerProfile {
  name: string | null;
  phone: string;
  shopName: string | null;
  sellerType: "shop" | "individual" | "social" | null;
  pageUrl: string | null;
  deal: SellerDeal | null;
  complete: boolean;
  /** Missing from a server older than the next build: read it with featuresOf(). */
  features?: Partial<FeatureFlags>;
  tryFees?: { 5: number; 10: number };
}

export interface PickupAddress {
  id: string;
  label: string;
  lat: number;
  lng: number;
  details: string | null;
  isDefault: boolean;
  zone: ZoneRef | null;
  /* From the next build; missing on an older server. */
  building?: string | null;
  note?: string | null;
  phone?: string | null;
  hours?: ShopHours;
  handling?: HandlingOption[];
  storefront?: PhotoView | null;
  /** The most addresses a shop may save. */
  limit?: number;
}

export interface SellerOrder {
  id: string;
  code: string;
  status: OrderStatus;
  createdAt: string;
  pickup: {
    lat: number;
    lng: number;
    zone: ZoneRef | null;
    details: string | null;
  };
  recipient: { name: string; phone: string };
  drop: {
    lat: number | null;
    lng: number | null;
    zone: ZoneRef | null;
    landmark: string | null;
    area: string | null;
    details: string | null;
    locationShared: boolean;
  };
  locationToken: string | null;
  parcel: {
    size: ParcelSize;
    pieces: number;
    weightKg: number;
    description: string | null;
  };
  photos: PhotoView[];
  vehicle: VehicleType;
  notes: string | null;
  /** Held until the shop opens; missing on an older server. */
  readyFrom?: string | null;
  /** When the customer will be home. */
  window?: import('@wasly/shared').OrderWindow | null;
  handling?: HandlingOption[];
  /** The shop's voice note for the driver. */
  noteVoice?: VoiceView | null;
  /** Try at the door: the wait chosen and how it ended. */
  tryAtDoor?: {
    minutes: number;
    fee: number;
    startedAt: string | null;
    outcome: 'kept_all' | 'kept_some' | 'kept_none' | null;
    piecesBack: number | null;
    answer: 'accepted' | 'disputed' | null;
  } | null;
  paymentMethod: "cash" | "transfer" | "prepaid";
  feePayer: "recipient" | "seller";
  goodsAmount: number;
  quote: Quote | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancellationFee: number;
  /** What cancelling now would cost (dirhams); null once it can't be cancelled. Only on a single order. */
  cancelFeeNow?: number | null;
  driver: AssignedDriver | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  failReason: FailReason | null;
  returnedAt: string | null;
  /** The seller said the returned parcel reached them fine, or reported a problem. */
  returnConfirmedAt: string | null;
  returnDisputedAt: string | null;
  /** The recipient's code for valuable orders; the seller passes it on. */
  deliveryCode: string | null;
  cashCollected: number | null;
  /** The seller's own rating of the driver, and whether it can still be given. */
  sellerRating?: { stars: number; tags: SellerRatingTag[]; comment: string | null } | null;
  canRateDriver?: boolean;
  /** The recipient's tracking link; the seller can share it. */
  trackToken: string | null;
  /** The timeline; only on a single order. */
  events?: OrderEventView[];
}

/** Where recipients open their pin and tracking links. */
export const TRACK_URL = (
  process.env.EXPO_PUBLIC_TRACK_URL ?? "https://wasl.com.ly"
).replace(/\/$/, "");
export const pinLink = (token: string) => `${TRACK_URL}/p/${token}`;
export const trackLink = (token: string) => `${TRACK_URL}/t/${token}`;

export function useSellerApi() {
  const { request } = useAuth();
  return {
    profile: () => request<SellerProfile>("/seller/profile"),
    money: () => request<SellerMoney>("/seller/money"),
    withdraw: (body: { channel?: PayoutChannel; amount?: number; requestId?: string } = {}) =>
      request<SellerMoney>("/seller/money/withdraw", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    setAutoPayout: (body: AutoPayout) =>
      request<AutoPayout>("/seller/money/auto", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    docLink: (body: SellerDocLink) =>
      request<{ token: string }>("/seller/money/doc-link", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    bankAccount: () => request<{ account: BankAccountView | null }>("/seller/bank-account"),
    bankAccountCode: () =>
      request<unknown>("/seller/bank-account/code", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    setBankAccount: (body: { iban: string; holderName: string; password: string; code: string }) =>
      request<BankAccountView>("/seller/bank-account", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    cancelWithdraw: () =>
      request<SellerMoney>("/seller/money/withdraw/cancel", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    updateProfile: (body: SellerProfileInput) =>
      request<SellerProfile>("/seller/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    terms: () => request<TermsStatus>("/me/terms"),
    acceptTerms: (version: number) =>
      request<TermsStatus>("/me/terms", {
        method: "POST",
        body: JSON.stringify({ version }),
      }),
    mapLink: (url: string) =>
      request<{ point: { lat: number; lng: number } | null }>("/seller/map-link", { method: "POST", body: JSON.stringify({ url }) }),
    windows: (addressId: string) => request<WindowChoices>(`/seller/windows?addressId=${encodeURIComponent(addressId)}`),
    recipientCheck: (phone: string) => request<RecipientCheck>(`/seller/recipient-check?phone=${encodeURIComponent(phone)}`),
    customers: (q = "") => request<SavedCustomer[]>(`/seller/customers${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    addresses: () => request<PickupAddress[]>("/seller/addresses"),
    addAddress: (body: AddressInput) =>
      request<PickupAddress>("/seller/addresses", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    updateAddress: (id: string, body: AddressInput) =>
      request<PickupAddress>(`/seller/addresses/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    makeDefaultAddress: (id: string) =>
      request<PickupAddress[]>(`/seller/addresses/${id}/default`, { method: "POST" }),
    deleteAddress: (id: string) =>
      request<void>(`/seller/addresses/${id}`, { method: "DELETE" }),
    zones: () => request<(ZoneRef & { color: string })[]>("/seller/zones"),
    quote: (body: QuoteRequest) =>
      request<QuoteResponse>("/seller/quote", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    /** `key` stays the same for one press of "Place order", so a repeat after a lost reply can't order twice. */
    createOrder: (body: CreateOrderInput, key: string) =>
      request<SellerOrder>("/seller/orders", {
        method: "POST",
        body: JSON.stringify(body),
        idempotencyKey: key,
      }),
    orders: (params = "") =>
      request<{ orders: SellerOrder[]; next: string | null }>(
        `/seller/orders${params}`,
      ),
    order: (id: string) => request<SellerOrder>(`/seller/orders/${id}`),
    live: (id: string) => request<SellerLiveView>(`/seller/orders/${id}/live`),
    chat: (id: string, after?: string) =>
      request<ChatView>(
        `/seller/orders/${id}/chat${after ? `?after=${encodeURIComponent(after)}` : ""}`,
      ),
    sendChat: (id: string, body: SendMessageInput) =>
      request<ChatView>(`/seller/orders/${id}/chat`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    sendVoice: async (id: string, uri: string) =>
      request<ChatView>(`/seller/orders/${id}/chat/voice`, {
        method: "POST",
        body: await voiceForm(uri),
      }),
    noteVoice: async (id: string, uri: string) =>
      request<VoiceView>(`/seller/orders/${id}/note-voice`, {
        method: "POST",
        body: await voiceForm(uri),
      }),
    keptSome: (id: string, body: { accept: boolean; note?: string }) =>
      request<{ ticket: TicketSummary | null }>(`/support/kept-some/${id}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    returnCheck: (id: string, body: ReturnCheckInput) =>
      request<{ ticket: TicketSummary | null }>(`/support/returns/${id}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    rateDriver: (id: string, body: { stars: number; tags: SellerRatingTag[]; comment?: string }) =>
      request<SellerOrder>(`/seller/orders/${id}/rate-driver`, { method: "POST", body: JSON.stringify(body) }),
    cancel: (id: string, reason?: string) =>
      request<SellerOrder>(`/seller/orders/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
  };
}

/** Loads data when the screen opens and each time it comes back into view. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  /** Silent reloads (timed refreshes) do not show the pull-to-refresh spinner. */
  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (err) {
      setError((err as { code?: string }).code ?? "network");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reload, ...deps]),
  );
  return { data, error, loading, reload, setData };
}

/** Runs a value through a delay so typing does not send a request per key. */
export function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
