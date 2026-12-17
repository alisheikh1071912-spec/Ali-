import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { CheckCircle2, ExternalLink, Plane, ShieldCheck, X } from "lucide-react";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { generateSafeId, VALIDATION_LIMITS } from "../lib/validation";
import type {
  BookingType,
  CharterRequest,
  EmptyLeg,
  FboBriefResult,
  LegVerificationReport,
} from "../types/aviation";

interface LegDetailDrawerProps {
  leg: EmptyLeg | null;
  user: User | null;
  onClose: () => void;
  onRequestCreated: (msg: string) => void;
  onDemoRequestCreated: (req: CharterRequest) => void;
}

export function LegDetailDrawer({
  leg,
  user,
  onClose,
  onRequestCreated,
  onDemoRequestCreated,
}: LegDetailDrawerProps) {
  const [bookingType, setBookingType] = useState<BookingType>("Full Aircraft");
  const [passengerCount, setPassengerCount] = useState<number>(4);
  const [travelerName, setTravelerName] = useState<string>(user?.displayName || "Tariq Mahmood");
  const [travelerEmail, setTravelerEmail] = useState<string>(user?.email || "tariq@example.pk");
  const [specialNotes, setSpecialNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState<LegVerificationReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [loadingFbo, setLoadingFbo] = useState(false);
  const [fboBrief, setFboBrief] = useState<FboBriefResult | null>(null);
  const [fboError, setFboError] = useState<string | null>(null);

  useEffect(() => {
    setVerifyReport(null);
    setVerifyError(null);
    setFboBrief(null);
    setFboError(null);
    setFormError(null);
    if (leg) {
      setPassengerCount((prev) => Math.min(leg.seatsAvailable, Math.max(1, prev)));
    }
  }, [leg?.id, leg?.seatsAvailable]);

  useEffect(() => {
    if (user) {
      setTravelerName(user.displayName || "Authenticated Traveler");
      setTravelerEmail(user.email || "");
    }
  }, [user]);

  if (!leg) return null;

  const perSeatPrice = Math.max(
    500,
    Math.round((leg.emptyLegPriceUsd / Math.max(1, leg.seatsAvailable)) * passengerCount)
  );
  const quotedPrice = bookingType === "Full Aircraft" ? leg.emptyLegPriceUsd : perSeatPrice;
  const savingsPct = Math.round(
    ((leg.standardCharterPriceUsd - leg.emptyLegPriceUsd) / leg.standardCharterPriceUsd) * 100
  );

  async function runAiVerify() {
    if (!leg) return;
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await fetch("/api/ai/verify-leg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originIcao: leg.originIcao,
          originCity: leg.originCity,
          destinationIcao: leg.destinationIcao,
          destinationCity: leg.destinationCity,
          aircraftModel: leg.aircraftModel,
          category: leg.category,
          rangeNm: leg.rangeNm,
          minRunwayFt: leg.minRunwayFt,
          flightHours: leg.flightHours,
          emptyLegPriceUsd: leg.emptyLegPriceUsd,
          standardCharterPriceUsd: leg.standardCharterPriceUsd,
          primaryLegStatus: leg.primaryLegStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to verify flight leg.");
      setVerifyReport(data as LegVerificationReport);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  async function runFboBrief() {
    if (!leg) return;
    setLoadingFbo(true);
    setFboError(null);
    try {
      const res = await fetch("/api/ai/fbo-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originIcao: leg.originIcao,
          destinationIcao: leg.destinationIcao,
          aircraftModel: leg.aircraftModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to fetch FBO operational brief.");
      setFboBrief(data as FboBriefResult);
    } catch (err) {
      setFboError(err instanceof Error ? err.message : "FBO brief lookup failed.");
    } finally {
      setLoadingFbo(false);
    }
  }

  async function handleSubmitHold(e: React.FormEvent) {
    e.preventDefault();
    if (!leg) return;
    setFormError(null);

    const cleanName = travelerName.trim().slice(0, VALIDATION_LIMITS.travelerNameMax);
    const cleanEmail = travelerEmail.trim().slice(0, VALIDATION_LIMITS.travelerEmailMax);
    if (cleanName.length < 2) {
      setFormError("Please provide a lead passenger name (at least 2 characters).");
      return;
    }
    if (cleanEmail.length < 3 || !cleanEmail.includes("@")) {
      setFormError("Please enter a valid contact email.");
      return;
    }

    const safePax = Math.min(leg.seatsAvailable, Math.max(1, Math.round(passengerCount)));
    const safeNotes = specialNotes.trim().slice(0, VALIDATION_LIMITS.notesMax);
    const reqId = generateSafeId("req");

    if (!user || leg.isDemoPreview) {
      onDemoRequestCreated({
        id: reqId,
        legId: leg.id,
        operatorUid: "demo_operator",
        travelerUid: "demo_traveler",
        travelerName: cleanName,
        travelerEmail: cleanEmail,
        passengerCount: safePax,
        specialNotes: safeNotes,
        tailNumber: leg.tailNumber,
        routeLabel: `${leg.originIcao} → ${leg.destinationIcao}`,
        quotedPriceUsd: quotedPrice,
        bookingType,
        status: "Pending Dispatch",
        tailReleaseCode: "",
      });
      onRequestCreated(
        `Demo hold placed for ${leg.originIcao} → ${leg.destinationIcao} (${leg.tailNumber}). Open the Operator Dispatch Console below to confirm and release the tail.`
      );
      onClose();
      return;
    }

    setSubmitting(true);
    try {
      await setDoc(doc(db, "charter_requests", reqId), {
        legId: leg.id,
        operatorUid: leg.operatorUid,
        travelerUid: user.uid,
        travelerName: cleanName,
        travelerEmail: cleanEmail,
        passengerCount: safePax,
        specialNotes: safeNotes,
        tailNumber: leg.tailNumber,
        routeLabel: `${leg.originIcao} → ${leg.destinationIcao}`,
        quotedPriceUsd: quotedPrice,
        bookingType,
        status: "Pending Dispatch",
        tailReleaseCode: "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onRequestCreated(
        `Provisional hold submitted for ${leg.originIcao} → ${leg.destinationIcao} (${leg.tailNumber}). Awaiting operator dispatch release.`
      );
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `charter_requests/${reqId}`);
      } catch (wrapped) {
        setFormError(
          wrapped instanceof Error ? wrapped.message : "Could not submit charter request."
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Flight dossier ${leg.originIcao} to ${leg.destinationIcao}`}
    >
      <div className="relative w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-mono text-slate-500 uppercase tracking-wider">
              {leg.tailNumber} · {leg.operatorCertificate}
            </p>
            <h2 className="text-xl font-semibold text-slate-900">
              {leg.originIcao} → {leg.destinationIcao} · {leg.aircraftModel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close dossier"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-lg bg-slate-100 border border-slate-200">
            <img
              src={leg.imageUrl}
              alt={`${leg.aircraftModel} operating ${leg.originCity} to ${leg.destinationCity}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent p-4 text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {leg.originCity} ({leg.originFbo}) → {leg.destinationCity} ({leg.destinationFbo})
                </span>
                <span className="text-xs font-mono tabular-nums">
                  {leg.primaryLegStatus} Primary · {savingsPct}% below charter
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-slate-200 py-4">
            <div>
              <p className="text-xs text-slate-500">Departure</p>
              <p className="text-sm font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                {leg.departureIso.replace("T", " ")}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Block Time</p>
              <p className="text-sm font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                {leg.flightHours.toFixed(1)} hrs
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Max Range / Runway</p>
              <p className="text-sm font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                {leg.rangeNm.toLocaleString()} NM · {leg.minRunwayFt.toLocaleString()} ft
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Seats / Operator</p>
              <p className="text-sm font-medium text-slate-900 tabular-nums mt-0.5 truncate">
                {leg.seatsAvailable} pax · {leg.operatorName}
              </p>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-5 bg-[#FAFAFB] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
                  AI Pre-Dispatch Feasibility & PCAA Permit Check
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Screens ICAO runway suitability, IFR range reserves, primary-leg risk, and live FBO advisories.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={runAiVerify}
                  disabled={verifying}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {verifying ? "Verifying Route..." : "Verify Route & Runway"}
                </button>
                <button
                  type="button"
                  onClick={runFboBrief}
                  disabled={loadingFbo}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {loadingFbo ? "Searching FBOs..." : "Live FBO Brief"}
                </button>
              </div>
            </div>

            {verifyError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
                {verifyError}
              </p>
            )}

            {verifyReport && (
              <div className="space-y-3 pt-2 border-t border-slate-200 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Verdict: {verifyReport.feasibilityVerdict}
                  </span>
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    {verifyReport.estimatedDistanceNm.toLocaleString()} NM est. ·{" "}
                    {verifyReport.rangeMarginPct}% range margin
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
                  <div>
                    <p className="font-medium text-slate-900">Origin ({leg.originIcao})</p>
                    <p className="mt-0.5 leading-relaxed">{verifyReport.originRunwayCheck}</p>
                  </div>
                  <div>
                    <p className="font-medium text-slate-900">Destination ({leg.destinationIcao})</p>
                    <p className="mt-0.5 leading-relaxed">{verifyReport.destinationRunwayCheck}</p>
                  </div>
                </div>
                <div className="text-xs text-slate-700 space-y-1">
                  <p>
                    <span className="font-medium text-slate-900">Primary Charter Risk: </span>
                    {verifyReport.primaryLegRiskNote}
                  </p>
                  <p>
                    <span className="font-medium text-slate-900">Rate Benchmark: </span>
                    {verifyReport.savingsAnalysis}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-900 mb-1.5">
                    Required Dispatch Sign-Off Checks
                  </p>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {verifyReport.dispatchChecklist.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {fboError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
                {fboError}
              </p>
            )}

            {fboBrief && (
              <div className="space-y-2 pt-2 border-t border-slate-200 text-xs text-slate-700">
                <p className="font-medium text-slate-900">Live FBO & Airport Advisory</p>
                <div className="whitespace-pre-line leading-relaxed">{fboBrief.brief}</div>
                {fboBrief.sources.length > 0 && (
                  <div className="pt-2 flex flex-wrap gap-3">
                    {fboBrief.sources.slice(0, 4).map((src, i) => (
                      <a
                        key={i}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{src.title || "Aviation Source"}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmitHold} className="space-y-4 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {!user || leg.isDemoPreview
                  ? "Place Demo Provisional Hold"
                  : "Request Provisional Hold"}
              </h3>
              <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                ${quotedPrice.toLocaleString()}
              </span>
            </div>

            {(!user || leg.isDemoPreview) && (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                Demo sandbox mode: submitting places a simulated hold you can confirm immediately in the Operator Dispatch Console below. Sign in with Google and publish the fleet to persist live Firestore records.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setBookingType("Full Aircraft")}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  bookingType === "Full Aircraft"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Full Aircraft (${leg.emptyLegPriceUsd.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => setBookingType("Seat Share")}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  bookingType === "Seat Share"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Seat Share (Per Pax)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lead Passenger Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.travelerNameMax}
                  value={travelerName}
                  onChange={(e) => setTravelerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Manifest Contact Email
                </label>
                <input
                  type="email"
                  required
                  maxLength={VALIDATION_LIMITS.travelerEmailMax}
                  value={travelerEmail}
                  onChange={(e) => setTravelerEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Passengers (max {leg.seatsAvailable})
                </label>
                <input
                  type="number"
                  min={1}
                  max={leg.seatsAvailable}
                  value={passengerCount}
                  onChange={(e) => setPassengerCount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Luggage / Handling Notes
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.notesMax}
                  value={specialNotes}
                  onChange={(e) => setSpecialNotes(e.target.value)}
                  placeholder="Passport manifest ready, flexible +/- 2 hrs"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-between gap-4 pt-2">
              <p className="text-xs text-slate-500">
                Hold creates a provisional request. Dispatch release confirms the tail.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-2"
              >
                <Plane className="w-4 h-4" />
                <span>
                  {submitting
                    ? "Submitting Hold..."
                    : !user || leg.isDemoPreview
                    ? "Place Demo Hold"
                    : "Place Provisional Hold"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
