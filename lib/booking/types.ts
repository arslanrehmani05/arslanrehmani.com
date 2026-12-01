export type LocationKind = 'video' | 'phone' | 'in_person' | 'custom';

export type EventType = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  duration_min: number;
  buffer_before_min: number;
  buffer_after_min: number;
  min_notice_min: number;
  max_days_ahead: number;
  slot_step_min: number;
  max_per_day: number | null;
  location_kind: LocationKind;
  location_value: string | null;
  question: string | null;
  active: boolean;
  sort: number;
};

export type BusyFeed = { id: string; name: string; url: string };

export type Settings = {
  owner_tz: string;
  display_name: string;
  owner_email: string | null;
  feed_token: string;
  busy_feeds: BusyFeed[];
};

export type Booking = {
  id: string;
  event_type_id: string;
  start_at: string;
  end_at: string;
  block_start: string;
  block_end: string;
  guest_name: string;
  guest_email: string;
  guest_tz: string;
  notes: string | null;
  answer: string | null;
  status: 'confirmed' | 'cancelled';
  manage_token: string;
  rescheduled_from: string | null;
  cancelled_at: string | null;
  cancelled_by: 'guest' | 'owner' | null;
  created_at: string;
};

export type NewBooking = Pick<Booking, 'event_type_id' | 'start_at' | 'end_at' | 'block_start' | 'block_end' | 'guest_name' | 'guest_email' | 'guest_tz' | 'notes' | 'answer'> & { rescheduled_from?: string | null };

export type CalEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  blocks_booking: boolean;
  location: string | null;
  notes: string | null;
};

export type WeeklyRule = { weekday: number; start: string; end: string };
export type DayOverride = { day: string; windows: { start: string; end: string }[] };

/** Everything the site needs from storage. Two implementations: Supabase (real) and memory (local development and tests). */
export interface BookingStore {
  getSettings(): Promise<Settings>;
  listEventTypes(onlyActive: boolean): Promise<EventType[]>;
  getEventTypeBySlug(slug: string): Promise<EventType | null>;
  getEventType(id: string): Promise<EventType | null>;
  getWeekly(): Promise<WeeklyRule[]>;
  getOverrides(fromDay: string, toDay: string): Promise<DayOverride[]>;
  /** Confirmed bookings whose block overlaps the range. */
  bookingsBetween(fromIso: string, toIso: string): Promise<Booking[]>;
  /** Owner-entered events that block booking. */
  eventsBetween(fromIso: string, toIso: string): Promise<CalEvent[]>;
  /** For the iPhone feed: confirmed bookings and events from the last 60 days on. */
  feedData(sinceIso: string): Promise<{ bookings: Booking[]; events: CalEvent[] }>;
  /** Returns null when the time was taken in the meantime (the database refuses overlaps). */
  createBooking(b: NewBooking): Promise<Booking | null>;
  getBookingByToken(token: string): Promise<Booking | null>;
  cancelBooking(id: string, by: 'guest' | 'owner'): Promise<Booking | null>;
  restoreBooking(id: string): Promise<void>;
  setEmailSent(id: string): Promise<void>;
}
