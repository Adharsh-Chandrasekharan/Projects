export type PlaystationType = 'PS3' | 'PS4' | 'PS5';

export interface ConsoleRate {
  PlayersNumber: number;
  HourlyAmount: number;
  HalfHourAmount: number;
}

export interface Addon {
  AddonID: number;
  AddonName: string;
  Amount: number;
}

export interface SessionAddon {
  SessionAddonID: number;
  AddonID: number;
  AddonName: string;
  Amount: number;
  Quantity: number;
}

export interface Playstation {
  PlayStationID: number;
  PlayStationName: string;
  PlayStationType: PlaystationType;
  IsAvailable: boolean;
  rates: ConsoleRate[];
  ActiveSessionID?: number | null;
  StartTime?: string | null;
  ActivePlayersNumber?: number | null;
  ActiveDurationMinutes?: number | null;
  ActiveGrossAmount?: number | null;
  ActiveDiscountPercent?: number | null;
  ActiveDiscountAmount?: number | null;
  ActiveTotalAmount?: number | null;
  ActivePerPersonAmount?: number | null;
  ActiveAddonsAmount?: number | null;
  ActiveAddons?: SessionAddon[];
  IsPaused?: boolean | null;
  PausedAt?: string | null;
  ResumedAt?: string | null;
  RemainingSeconds?: number | null;
  TotalPausedSeconds?: number | null;
}

export interface SessionRecord {
  SessionID: number;
  PlayStationID: number;
  PlayersNumber: number;
  DurationMinutes: number;
  StartTime: string;
  GrossAmount: number;
  DiscountPercent: number;
  DiscountAmount: number;
  TotalAmount: number;
  PerPersonAmount: number;
  HourlyRate: number;
  HalfHourRate: number;
  IsPaused?: boolean | null;
  PausedAt?: string | null;
  ResumedAt?: string | null;
  RemainingSeconds?: number | null;
  TotalPausedSeconds?: number | null;
  ActualPlayingSeconds?: number | null;
}
