export type SharedVideo = {
  id: string;
  token: string;
  title: string;
  message: string;
  cta_label: string;
  cta_url: string;
  storage_path: string;
  poster_path: string | null;
  mime: string;
  duration: number;
  width: number | null;
  height: number | null;
  view_count: number;
  max_progress: number;
};

export interface VideoStore {
  /** A live (not stopped) share by its secret token. */
  getByToken(token: string): Promise<SharedVideo | null>;
  /** A short-lived link to a file in the private bucket. */
  signedUrl(path: string, seconds: number): Promise<string | null>;
  /** Count a play and/or the furthest point reached. Returns the new total, or null when the share is gone. */
  record(token: string, newView: boolean, pct: number): Promise<{ view_count: number; title: string } | null>;
}
