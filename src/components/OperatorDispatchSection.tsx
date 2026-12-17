import { useState } from "react";
import type { User } from "firebase/auth";
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { Check, Plus, Trash2, XCircle } from "lucide-react";
import { AVIATION_IMAGES } from "../data/seedLegs";
import { db, handleFirestoreError, OperationType, signInWithGoogle } from "../lib/firebase";
import {
  generateSafeId,
  sanitizeEmptyLegInput,
  validateEmptyLegInput,
} from "../lib/validation";
import type {
  AircraftCategory,
  CharterRequest,
  EmptyLeg,
  PrimaryLegStatus,
} from "../types/aviation";

interface OperatorDispatchSectionProps {
  user: User | null;
  legs: EmptyLeg[];
  operatorRequests: CharterRequest[];
  demoRequests: CharterRequest[];
  onConfirmDemoRequest: (requestId: string) => void;
  onDeclineDemoRequest: (requestId: string) => void;
  onAddDemoLeg: (leg: EmptyLeg) => void;
  onSeedFleet: () => Promise<void>;
  seeding: boolean;
  onNotify: (msg: string) => void;
}

const IMAGE_FOR_CATEGORY: Record<AircraftCategory, string> = {
  Light: AVIATION_IMAGES.lightJet,
  Midsize: AVIATION_IMAGES.fboLounge,
  "Super-Midsize": AVIATION_IMAGES.midsizeJet,
  Heavy: AVIATION_IMAGES.heavyCabin,
  "Ultra-Long-Range": AVIATION_IMAGES.hero,
};

export function OperatorDispatchSection({
  user,
  legs,
  operatorRequests,
  demoRequests,
  onConfirmDemoRequest,
  onDeclineDemoRequest,
  onAddDemoLeg,
  onSeedFleet,
  seeding,
  onNotify,
}: OperatorDispatchSectionProps) {
  const [activeTab, setActiveTab] = useState<"queue" | "publish">("queue");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [operatorName, setOperatorName] = useState("Indus Executive Air (Demo)");
  const [operatorCertificate, setOperatorCertificate] = useState("PCAA Charter · PK-104");
  const [tailNumber, setTailNumber] = useState("AP-JTX");
  const [aircraftModel, setAircraftModel] = useState("Gulfstream G550");
  const [category, setCategory] = useState<AircraftCategory>("Heavy");
  const [originIcao, setOriginIcao] = useState("OPKC");
  const [originCity, setOriginCity] = useState("Karachi, Pakistan");
  const [originFbo, setOriginFbo] = useState("Jinnah Executive Terminal");
  const [destinationIcao, setDestinationIcao] = useState("OMDW");
  const [destinationCity, setDestinationCity] = useState("Dubai Al Maktoum, UAE");
  const [destinationFbo, setDestinationFbo] = useState("Jetex VIP Terminal DWC");
  const [departureIso, setDepartureIso] = useState("2026-12-27T10:30");
  const [flightHours, setFlightHours] = useState(2.2);
  const [seatsAvailable, setSeatsAvailable] = useState(12);
  const [rangeNm, setRangeNm] = useState(6750);
  const [minRunwayFt, setMinRunwayFt] = useState(5910);
  const [emptyLegPriceUsd, setEmptyLegPriceUsd] = useState(14500);
  const [standardCharterPriceUsd, setStandardCharterPriceUsd] = useState(39000);
  const [primaryLegStatus, setPrimaryLegStatus] = useState<PrimaryLegStatus>("Locked");
  const [publishing, setPublishing] = useState(false);

  const myPublishedLegs = legs.filter((l) => !l.isDemoPreview && l.operatorUid === user?.uid);
  const combinedQueue = [...demoRequests, ...operatorRequests];
  const pendingCount = combinedQueue.filter((r) => r.status === "Pending Dispatch").length;

  async function handleConfirmRequest(req: CharterRequest) {
    if (req.operatorUid === "demo_operator" || !user) {
      onConfirmDemoRequest(req.id);
      return;
    }

    setActionBusyId(req.id);
    setErrorMsg(null);
    const releaseCode = `REL-${req.tailNumber}-${Math.floor(100 + Math.random() * 900)}`;

    try {
      await updateDoc(doc(db, "charter_requests", req.id), {
        status: "Confirmed & Tail Released",
        tailReleaseCode: releaseCode,
        updatedAt: serverTimestamp(),
      });

      const parentLeg = legs.find((l) => l.id === req.legId && !l.isDemoPreview);
      if (parentLeg && parentLeg.operatorUid === user.uid) {
        await updateDoc(doc(db, "empty_legs", req.legId), {
          availabilityStatus: "Dispatched",
          primaryLegStatus: "Locked",
          updatedAt: serverTimestamp(),
        });
      }

      onNotify(
        `Confirmed ${req.routeLabel} for ${req.travelerName}. Tail Release ${releaseCode} issued.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `charter_requests/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Failed to confirm request.");
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeclineRequest(req: CharterRequest) {
    if (req.operatorUid === "demo_operator" || !user) {
      onDeclineDemoRequest(req.id);
      return;
    }

    setActionBusyId(req.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, "charter_requests", req.id), {
        status: "Declined",
        tailReleaseCode: "",
        updatedAt: serverTimestamp(),
      });
      onNotify(`Declined hold request for ${req.routeLabel}.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `charter_requests/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Failed to decline request.");
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleLockPrimaryLeg(leg: EmptyLeg) {
    if (!user || leg.isDemoPreview) return;
    setActionBusyId(leg.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, "empty_legs", leg.id), {
        primaryLegStatus: "Locked",
        updatedAt: serverTimestamp(),
      });
      onNotify(`${leg.tailNumber} (${leg.originIcao} → ${leg.destinationIcao}) marked Locked.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `empty_legs/${leg.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Could not lock leg.");
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeleteLeg(leg: EmptyLeg) {
    if (!user || leg.isDemoPreview) return;
    setActionBusyId(leg.id);
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, "empty_legs", leg.id));
      onNotify(`Removed ${leg.tailNumber} from live dispatch board.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `empty_legs/${leg.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Could not delete leg.");
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function handlePublishLeg(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const sanitized = sanitizeEmptyLegInput({
      operatorName,
      operatorCertificate,
      tailNumber,
      aircraftModel,
      category,
      originIcao,
      originCity,
      originFbo,
      destinationIcao,
      destinationCity,
      destinationFbo,
      departureIso,
      flightHours,
      seatsAvailable,
      rangeNm,
      minRunwayFt,
      emptyLegPriceUsd,
      standardCharterPriceUsd,
      primaryLegStatus,
      availabilityStatus: "Open",
      imageUrl: IMAGE_FOR_CATEGORY[category],
    });

    const validationError = validateEmptyLegInput(sanitized);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const legId = generateSafeId("leg");

    if (!user) {
      onAddDemoLeg({
        ...sanitized,
        id: legId,
        operatorUid: "demo_operator",
        isDemoPreview: true,
      });
      onNotify(
        `Added ${sanitized.originIcao} → ${sanitized.destinationIcao} (${sanitized.tailNumber}) to Demo Flight Board.`
      );
      setActiveTab("queue");
      return;
    }

    setPublishing(true);
    try {
      await setDoc(doc(db, "empty_legs", legId), {
        ...sanitized,
        operatorUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onNotify(
        `Published ${sanitized.originIcao} → ${sanitized.destinationIcao} (${sanitized.tailNumber}) to live empty-leg board.`
      );
      setActiveTab("queue");
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `empty_legs/${legId}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Could not publish empty leg.");
      }
    } finally {
      setPublishing(false);
    }
  }

  return (
    <section
      id="dispatch"
      className="max-w-[1200px] mx-auto px-6 py-16 border-t border-slate-200"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
            PCAA / GCC Direct Operator Workflow
          </p>
          <h2 className="text-3xl font-semibold text-slate-900 mt-1 text-balance">
            Operator Dispatch & Tail Release Console
          </h2>
          <p className="text-sm text-slate-600 mt-2 max-w-2xl">
            Operators post repositioning flights, lock primary charters, and issue binding tail-release codes to convert provisional holds into confirmed itineraries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {user ? (
            <button
              type="button"
              onClick={onSeedFleet}
              disabled={seeding}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {seeding ? "Publishing Fleet..." : "Save Demo Fleet to Firestore"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign In for Cloud Persistence
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === "queue"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Dispatch Queue ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("publish")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === "publish"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Post Empty Leg
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {errorMsg && (
          <div className="p-3.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}

        {activeTab === "queue" ? (
          <div className="space-y-8">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  Incoming Traveler Holds
                </h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {combinedQueue.length} total requests
                </span>
              </div>

              {combinedQueue.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm text-slate-600">
                    No holds in the dispatch queue yet. Select any leg on the Flight Board above and click Place Demo Hold to test operator confirmation.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-3 px-6">Route / Tail</th>
                        <th className="py-3 px-4">Passenger</th>
                        <th className="py-3 px-4">Type / Pax</th>
                        <th className="py-3 px-4 text-right">Quote</th>
                        <th className="py-3 px-4">Dispatch Status</th>
                        <th className="py-3 px-6 text-right">Operator Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {combinedQueue.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/60">
                          <td className="py-3.5 px-6">
                            <div className="font-mono font-medium text-slate-900">
                              {req.routeLabel}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">
                              {req.tailNumber}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-900">{req.travelerName}</div>
                            <div className="text-xs text-slate-500">{req.travelerEmail}</div>
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 tabular-nums">
                            {req.bookingType} · {req.passengerCount} pax
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium text-slate-900 tabular-nums">
                            ${req.quotedPriceUsd.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`text-xs font-medium ${
                                req.status === "Confirmed & Tail Released"
                                  ? "text-emerald-700"
                                  : req.status === "Pending Dispatch"
                                  ? "text-amber-700"
                                  : "text-slate-500"
                              }`}
                            >
                              {req.status}
                            </span>
                            {req.tailReleaseCode && (
                              <div className="text-xs font-mono text-slate-600 mt-0.5">
                                {req.tailReleaseCode}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            {req.status === "Pending Dispatch" ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={actionBusyId === req.id}
                                  onClick={() => void handleConfirmRequest(req)}
                                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Confirm & Release Tail</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusyId === req.id}
                                  onClick={() => void handleDeclineRequest(req)}
                                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Decline</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">Finalized</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {myPublishedLegs.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900">
                    Your Saved Firestore Fleet
                  </h3>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {myPublishedLegs.length} active legs
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                        <th className="py-3 px-6">Tail / Aircraft</th>
                        <th className="py-3 px-4">Route</th>
                        <th className="py-3 px-4">Primary Charter</th>
                        <th className="py-3 px-4">Availability</th>
                        <th className="py-3 px-4 text-right">Empty-Leg Rate</th>
                        <th className="py-3 px-6 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {myPublishedLegs.map((leg) => (
                        <tr key={leg.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-6">
                            <div className="font-mono font-medium text-slate-900">
                              {leg.tailNumber}
                            </div>
                            <div className="text-xs text-slate-500">{leg.aircraftModel}</div>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-800">
                            {leg.originIcao} → {leg.destinationIcao}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700">
                            {leg.primaryLegStatus}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700">
                            {leg.availabilityStatus}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                            ${leg.emptyLegPriceUsd.toLocaleString()}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <div className="inline-flex items-center gap-2">
                              {leg.primaryLegStatus !== "Locked" && (
                                <button
                                  type="button"
                                  disabled={actionBusyId === leg.id}
                                  onClick={() => void handleLockPrimaryLeg(leg)}
                                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 text-slate-800 rounded hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                                >
                                  Lock Primary
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={actionBusyId === leg.id}
                                onClick={() => void handleDeleteLeg(leg)}
                                className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                                aria-label={`Remove ${leg.tailNumber}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={handlePublishLeg}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Operator Name
                </label>
                <input
                  type="text"
                  required
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  PCAA / Foreign AOC Certificate
                </label>
                <input
                  type="text"
                  required
                  value={operatorCertificate}
                  onChange={(e) => setOperatorCertificate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tail Number
                </label>
                <input
                  type="text"
                  required
                  value={tailNumber}
                  onChange={(e) => setTailNumber(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Aircraft Model
                </label>
                <input
                  type="text"
                  required
                  value={aircraftModel}
                  onChange={(e) => setAircraftModel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Aircraft Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AircraftCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="Light">Light</option>
                  <option value="Midsize">Midsize</option>
                  <option value="Super-Midsize">Super-Midsize</option>
                  <option value="Heavy">Heavy</option>
                  <option value="Ultra-Long-Range">Ultra-Long-Range</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Charter Status
                </label>
                <select
                  value={primaryLegStatus}
                  onChange={(e) => setPrimaryLegStatus(e.target.value as PrimaryLegStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="Locked">Locked (Non-Cancellable)</option>
                  <option value="In-Flight">In-Flight</option>
                  <option value="Provisional">Provisional</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Origin ICAO (4 chars)
                </label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={originIcao}
                  onChange={(e) => setOriginIcao(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Origin City
                </label>
                <input
                  type="text"
                  required
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Origin FBO / Handling
                </label>
                <input
                  type="text"
                  required
                  value={originFbo}
                  onChange={(e) => setOriginFbo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Destination ICAO (4 chars)
                </label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={destinationIcao}
                  onChange={(e) => setDestinationIcao(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Destination City
                </label>
                <input
                  type="text"
                  required
                  value={destinationCity}
                  onChange={(e) => setDestinationCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Destination FBO / Handling
                </label>
                <input
                  type="text"
                  required
                  value={destinationFbo}
                  onChange={(e) => setDestinationFbo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Departure (Local)
                </label>
                <input
                  type="datetime-local"
                  required
                  value={departureIso}
                  onChange={(e) => setDepartureIso(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Block Hrs
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="24"
                  value={flightHours}
                  onChange={(e) => setFlightHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Seats
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={seatsAvailable}
                  onChange={(e) => setSeatsAvailable(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Empty Leg ($)
                </label>
                <input
                  type="number"
                  min={500}
                  max={500000}
                  value={emptyLegPriceUsd}
                  onChange={(e) => setEmptyLegPriceUsd(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Std Charter ($)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={1000000}
                  value={standardCharterPriceUsd}
                  onChange={(e) => setStandardCharterPriceUsd(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Aircraft Range (NM)
                </label>
                <input
                  type="number"
                  min={300}
                  max={9000}
                  value={rangeNm}
                  onChange={(e) => setRangeNm(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Min Runway (ft)
                </label>
                <input
                  type="number"
                  min={1500}
                  max={12000}
                  value={minRunwayFt}
                  onChange={(e) => setMinRunwayFt(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div className="col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={publishing}
                  className="px-5 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {publishing
                      ? "Publishing..."
                      : user
                      ? "Publish Empty Leg"
                      : "Add Demo Leg"}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
