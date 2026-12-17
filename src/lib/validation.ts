import type { AircraftCategory, AvailabilityStatus, PrimaryLegStatus } from "../types/aviation";

export const VALIDATION_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  icaoPattern: /^[A-Z0-9]{4}$/,
  tailPattern: /^[A-Z0-9-]+$/,
  operatorNameMax: 100,
  operatorCertMax: 40,
  aircraftModelMax: 80,
  cityMax: 80,
  fboMax: 100,
  travelerNameMax: 100,
  travelerEmailMax: 120,
  notesMax: 500,
  tailReleaseMax: 40,
};

export interface EmptyLegInput {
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
}

export function sanitizeEmptyLegInput(raw: EmptyLegInput): EmptyLegInput {
  return {
    operatorName: raw.operatorName.trim().slice(0, VALIDATION_LIMITS.operatorNameMax),
    operatorCertificate: raw.operatorCertificate.trim().slice(0, VALIDATION_LIMITS.operatorCertMax),
    tailNumber: raw.tailNumber.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 14),
    aircraftModel: raw.aircraftModel.trim().slice(0, VALIDATION_LIMITS.aircraftModelMax),
    category: raw.category,
    originIcao: raw.originIcao.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4),
    originCity: raw.originCity.trim().slice(0, VALIDATION_LIMITS.cityMax),
    originFbo: raw.originFbo.trim().slice(0, VALIDATION_LIMITS.fboMax),
    destinationIcao: raw.destinationIcao.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4),
    destinationCity: raw.destinationCity.trim().slice(0, VALIDATION_LIMITS.cityMax),
    destinationFbo: raw.destinationFbo.trim().slice(0, VALIDATION_LIMITS.fboMax),
    departureIso: raw.departureIso.trim().slice(0, 40),
    flightHours: Math.min(24, Math.max(0.5, Number(raw.flightHours) || 1)),
    seatsAvailable: Math.min(20, Math.max(1, Math.round(Number(raw.seatsAvailable) || 4))),
    rangeNm: Math.min(9000, Math.max(300, Math.round(Number(raw.rangeNm) || 2000))),
    minRunwayFt: Math.min(12000, Math.max(1500, Math.round(Number(raw.minRunwayFt) || 4500))),
    emptyLegPriceUsd: Math.min(500000, Math.max(500, Number(raw.emptyLegPriceUsd) || 5000)),
    standardCharterPriceUsd: Math.min(
      1000000,
      Math.max(1000, Number(raw.standardCharterPriceUsd) || 12000)
    ),
    primaryLegStatus: raw.primaryLegStatus,
    availabilityStatus: raw.availabilityStatus,
    imageUrl: raw.imageUrl.trim().slice(0, 300),
  };
}

export function validateEmptyLegInput(input: EmptyLegInput): string | null {
  if (input.operatorName.length < 2) return "Operator name must be at least 2 characters.";
  if (input.operatorCertificate.length < 3) return "Operator Part 135 certificate is required.";
  if (!VALIDATION_LIMITS.tailPattern.test(input.tailNumber) || input.tailNumber.length < 2) {
    return "Tail number must be 2–14 uppercase alphanumeric characters or hyphens.";
  }
  if (input.aircraftModel.length < 2) return "Aircraft model is required.";
  if (!VALIDATION_LIMITS.icaoPattern.test(input.originIcao)) {
    return "Origin ICAO must be exactly 4 uppercase letters/digits (e.g., KTEB).";
  }
  if (!VALIDATION_LIMITS.icaoPattern.test(input.destinationIcao)) {
    return "Destination ICAO must be exactly 4 uppercase letters/digits (e.g., KOPF).";
  }
  if (input.originIcao === input.destinationIcao) {
    return "Origin and destination ICAO airports must differ.";
  }
  if (input.originCity.length < 2 || input.destinationCity.length < 2) {
    return "Origin and destination cities are required.";
  }
  if (input.departureIso.length < 10) return "Valid departure date/time is required.";
  if (input.emptyLegPriceUsd > input.standardCharterPriceUsd) {
    return "Empty-leg price cannot exceed the standard charter rate.";
  }
  return null;
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "");
}
