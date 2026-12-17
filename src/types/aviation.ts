export type AircraftCategory =
  | "Light"
  | "Midsize"
  | "Super-Midsize"
  | "Heavy"
  | "Ultra-Long-Range";

export type PrimaryLegStatus = "Locked" | "In-Flight" | "Provisional";
export type AvailabilityStatus = "Open" | "Hold Placed" | "Dispatched";

export interface EmptyLeg {
  id: string;
  operatorUid: string;
  operatorName: string;
  operatorCertificate: string;
  tailNumber: string;
  aircraftModel: string;
  category: AircraftCategory;
  originIcao: string;
  originCity: string;
  originFbo: string;
  destinationIcao: string;
  destinationCity: string;
  destinationFbo: string;
  departureIso: string;
  flightHours: number;
  seatsAvailable: number;
  rangeNm: number;
  minRunwayFt: number;
  emptyLegPriceUsd: number;
  standardCharterPriceUsd: number;
  primaryLegStatus: PrimaryLegStatus;
  availabilityStatus: AvailabilityStatus;
  imageUrl: string;
  isDemoPreview?: boolean;
}

export type BookingType = "Full Aircraft" | "Seat Share";
export type RequestStatus =
  | "Pending Dispatch"
  | "Confirmed & Tail Released"
  | "Declined"
  | "Cancelled";

export interface CharterRequest {
  id: string;
  legId: string;
  operatorUid: string;
  travelerUid: string;
  travelerName: string;
  travelerEmail: string;
  passengerCount: number;
  specialNotes: string;
  tailNumber: string;
  routeLabel: string;
  quotedPriceUsd: number;
  bookingType: BookingType;
  status: RequestStatus;
  tailReleaseCode: string;
  createdAtLabel?: string;
}

export interface LegVerificationReport {
  feasibilityVerdict:
    | "Feasible Non-Stop"
    | "Technical Fuel Stop Advised"
    | "Runway / Slot Advisory";
  estimatedDistanceNm: number;
  rangeMarginPct: number;
  originRunwayCheck: string;
  destinationRunwayCheck: string;
  primaryLegRiskNote: string;
  savingsAnalysis: string;
  dispatchChecklist: string[];
}

export interface FboBriefResult {
  brief: string;
  sources: Array<{ url: string; title?: string }>;
}

export interface ConciergeMatchResult {
  recommendedLegIds: string[];
  conciergeSummary: string;
  alternateAirports: string[];
}
