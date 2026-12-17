import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { ArrowRight, Compass, Plane, Search, Sparkles } from "lucide-react";
import { LegDetailDrawer } from "./components/LegDetailDrawer";
import { MyHoldsSection } from "./components/MyHoldsSection";
import { OperatorDispatchSection } from "./components/OperatorDispatchSection";
import { AVIATION_IMAGES, SEED_EMPTY_LEGS } from "./data/seedLegs";
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from "./lib/firebase";
import { generateSafeId } from "./lib/validation";
import type {
  AircraftCategory,
  CharterRequest,
  ConciergeMatchResult,
  EmptyLeg,
} from "./types/aviation";

const CATEGORIES: Array<"All" | AircraftCategory> = [
  "All",
  "Light",
  "Midsize",
  "Super-Midsize",
  "Heavy",
  "Ultra-Long-Range",
];

const DEMO_REQUESTS_KEY = "meridian_demo_requests_v1";
const DEMO_LEGS_KEY = "meridian_demo_custom_legs_v1";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [firestoreLegs, setFirestoreLegs] = useState<EmptyLeg[]>([]);
  const [legsLoaded, setLegsLoaded] = useState(false);
  const [myRequests, setMyRequests] = useState<CharterRequest[]>([]);
  const [operatorRequests, setOperatorRequests] = useState<CharterRequest[]>([]);

  const [demoCustomLegs, setDemoCustomLegs] = useState<EmptyLeg[]>(() => {
    try {
      const saved = localStorage.getItem(DEMO_LEGS_KEY);
      return saved ? (JSON.parse(saved) as EmptyLeg[]) : [];
    } catch {
      return [];
    }
  });

  const [demoRequests, setDemoRequests] = useState<CharterRequest[]>(() => {
    try {
      const saved = localStorage.getItem(DEMO_REQUESTS_KEY);
      return saved ? (JSON.parse(saved) as CharterRequest[]) : [];
    } catch {
      return [];
    }
  });

  const [selectedCategory, setSelectedCategory] = useState<"All" | AircraftCategory>("All");
  const [lockedOnly, setLockedOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedLeg, setSelectedLeg] = useState<EmptyLeg | null>(null);

  const [conciergePrompt, setConciergePrompt] = useState("");
  const [conciergeLoading, setConciergeLoading] = useState(false);
  const [conciergeResult, setConciergeResult] = useState<ConciergeMatchResult | null>(null);
  const [conciergeError, setConciergeError] = useState<string | null>(null);

  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 6000);
  }

  useEffect(() => {
    try {
      localStorage.setItem(DEMO_REQUESTS_KEY, JSON.stringify(demoRequests));
    } catch {
      // Ignore storage quota errors
    }
  }, [demoRequests]);

  useEffect(() => {
    try {
      localStorage.setItem(DEMO_LEGS_KEY, JSON.stringify(demoCustomLegs));
    } catch {
      // Ignore storage quota errors
    }
  }, [demoCustomLegs]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const legsQuery = query(
      collection(db, "empty_legs"),
      where("availabilityStatus", "in", ["Open", "Hold Placed", "Dispatched"]),
      limit(50)
    );
    const unsub = onSnapshot(
      legsQuery,
      (snapshot) => {
        const items: EmptyLeg[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            operatorUid: String(data.operatorUid ?? ""),
            operatorName: String(data.operatorName ?? ""),
            operatorCertificate: String(data.operatorCertificate ?? ""),
            tailNumber: String(data.tailNumber ?? ""),
            aircraftModel: String(data.aircraftModel ?? ""),
            category: data.category as AircraftCategory,
            originIcao: String(data.originIcao ?? ""),
            originCity: String(data.originCity ?? ""),
            originFbo: String(data.originFbo ?? ""),
            destinationIcao: String(data.destinationIcao ?? ""),
            destinationCity: String(data.destinationCity ?? ""),
            destinationFbo: String(data.destinationFbo ?? ""),
            departureIso: String(data.departureIso ?? ""),
            flightHours: Number(data.flightHours ?? 1),
            seatsAvailable: Number(data.seatsAvailable ?? 4),
            rangeNm: Number(data.rangeNm ?? 2000),
            minRunwayFt: Number(data.minRunwayFt ?? 4500),
            emptyLegPriceUsd: Number(data.emptyLegPriceUsd ?? 5000),
            standardCharterPriceUsd: Number(data.standardCharterPriceUsd ?? 12000),
            primaryLegStatus: data.primaryLegStatus,
            availabilityStatus: data.availabilityStatus,
            imageUrl: String(data.imageUrl ?? AVIATION_IMAGES.hero),
            isDemoPreview: false,
          };
        });
        setFirestoreLegs(items);
        setLegsLoaded(true);
      },
      (err) => {
        setLegsLoaded(true);
        handleFirestoreError(err, OperationType.LIST, "empty_legs");
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !uid) {
      setMyRequests([]);
      setOperatorRequests([]);
      return;
    }

    const myQ = query(
      collection(db, "charter_requests"),
      where("travelerUid", "==", uid),
      limit(50)
    );
    const unsubMy = onSnapshot(
      myQ,
      (snap) => {
        setMyRequests(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CharterRequest, "id">),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, "charter_requests")
    );

    const isAdminEmail =
      user.email === "alitalhas2011@gmail.com" && user.emailVerified;
    const opQ = isAdminEmail
      ? query(collection(db, "charter_requests"), limit(50))
      : query(
          collection(db, "charter_requests"),
          where("operatorUid", "==", uid),
          limit(50)
        );

    const unsubOp = onSnapshot(
      opQ,
      (snap) => {
        setOperatorRequests(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CharterRequest, "id">),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, "charter_requests")
    );

    return () => {
      unsubMy();
      unsubOp();
    };
  }, [authReady, user?.uid, user?.email, user?.emailVerified]);

  const activeLegs = useMemo<EmptyLeg[]>(() => {
    if (firestoreLegs.length > 0) return firestoreLegs;
    if (!legsLoaded) return [];
    const baseDemo = SEED_EMPTY_LEGS.map((item, idx) => ({
      ...item,
      id: `demo_${idx + 1}`,
      operatorUid: "demo_operator",
      isDemoPreview: true,
    }));
    const combined = [...demoCustomLegs, ...baseDemo];
    return combined.map((leg) => {
      const confirmedReq = demoRequests.find(
        (r) => r.legId === leg.id && r.status === "Confirmed & Tail Released"
      );
      if (confirmedReq) {
        return { ...leg, availabilityStatus: "Dispatched" as const };
      }
      const pendingReq = demoRequests.find(
        (r) => r.legId === leg.id && r.status === "Pending Dispatch"
      );
      if (pendingReq) {
        return { ...leg, availabilityStatus: "Hold Placed" as const };
      }
      return leg;
    });
  }, [firestoreLegs, legsLoaded, demoCustomLegs, demoRequests]);

  const filteredLegs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeLegs.filter((leg) => {
      if (selectedCategory !== "All" && leg.category !== selectedCategory) return false;
      if (lockedOnly && leg.primaryLegStatus !== "Locked") return false;
      if (conciergeResult && conciergeResult.recommendedLegIds.length > 0) {
        if (!conciergeResult.recommendedLegIds.includes(leg.id)) return false;
      }
      if (!q) return true;
      return (
        leg.originIcao.toLowerCase().includes(q) ||
        leg.destinationIcao.toLowerCase().includes(q) ||
        leg.originCity.toLowerCase().includes(q) ||
        leg.destinationCity.toLowerCase().includes(q) ||
        leg.aircraftModel.toLowerCase().includes(q) ||
        leg.tailNumber.toLowerCase().includes(q)
      );
    });
  }, [activeLegs, selectedCategory, lockedOnly, searchTerm, conciergeResult]);

  function handleDemoRequestCreated(req: CharterRequest) {
    setDemoRequests((prev) => [req, ...prev]);
  }

  function handleConfirmDemoRequest(requestId: string) {
    setDemoRequests((prev) =>
      prev.map((r) => {
        if (r.id !== requestId) return r;
        const code = `REL-${r.tailNumber}-${Math.floor(100 + Math.random() * 900)}`;
        notify(`Confirmed ${r.routeLabel} (${r.tailNumber}). Tail Release ${code} issued.`);
        return {
          ...r,
          status: "Confirmed & Tail Released",
          tailReleaseCode: code,
        };
      })
    );
  }

  function handleDeclineDemoRequest(requestId: string) {
    setDemoRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: "Declined" } : r))
    );
    notify("Declined demo hold request.");
  }

  function handleCancelDemoRequest(requestId: string) {
    setDemoRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: "Cancelled" } : r))
    );
    notify("Cancelled demo provisional hold.");
  }

  function handleAddDemoLeg(leg: EmptyLeg) {
    setDemoCustomLegs((prev) => [leg, ...prev]);
  }

  async function handleSeedFleet() {
    if (!user) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      SEED_EMPTY_LEGS.forEach((leg, i) => {
        const legId = generateSafeId(`seed${i + 1}`);
        batch.set(doc(db, "empty_legs", legId), {
          ...leg,
          operatorUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      notify("Saved 6 Pakistan & Gulf demo legs to your live Firestore board.");
      setSelectedLeg(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "empty_legs");
    } finally {
      setSeeding(false);
    }
  }

  async function handleConciergeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!conciergePrompt.trim()) return;
    setConciergeLoading(true);
    setConciergeError(null);
    try {
      const res = await fetch("/api/ai/concierge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: conciergePrompt.trim(),
          legs: activeLegs,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Concierge lookup failed.");
      setConciergeResult(data as ConciergeMatchResult);
    } catch (err) {
      setConciergeError(
        err instanceof Error ? err.message : "Could not match routes right now."
      );
    } finally {
      setConciergeLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F8] text-[#0F172A]">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Meridian Air
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#board"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Flight Board
            </a>
            <a
              href="#concierge"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              AI Concierge
            </a>
            <a
              href="#dispatch"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Operator Dispatch
            </a>
            <a
              href="#holds"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              My Holds
            </a>
          </nav>

          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Sign Out ({user.displayName?.split(" ")[0] || "Account"})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {toast && (
        <div className="bg-slate-900 text-white text-xs py-2.5 px-6 text-center">
          <div className="max-w-[1200px] mx-auto flex items-center justify-center gap-4">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="underline text-slate-300 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        <section className="max-w-[1200px] mx-auto px-6 pt-12 pb-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-lg p-8 lg:p-10">
              <div className="space-y-5">
                <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
                  Interactive Demo · Pakistan & Gulf Empty-Leg Hub
                </p>
                <h1 className="font-display text-[clamp(2.25rem,3.6vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-slate-900 text-balance">
                  Empty-leg jet charter, verified and released at dispatch.
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  Interactive web demo for Pakistan domestic (OPKC, OPIS, OPLA) and Gulf repositioning corridors. Test AI runway and PCAA permit checks, place a demo provisional hold, and confirm tail release in the Operator Dispatch Console.
                </p>
              </div>

              <div className="pt-8 flex flex-wrap items-center gap-4">
                <a
                  href="#board"
                  className="px-5 py-3 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Browse Demo Legs</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href="#dispatch"
                  className="px-5 py-3 text-sm font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  Operator Dispatch Console
                </a>
              </div>
            </div>

            <div className="lg:col-span-6 relative min-h-[320px] lg:min-h-[420px] rounded-lg overflow-hidden border border-slate-200 bg-slate-900">
              <img
                src={AVIATION_IMAGES.hero}
                alt="Bombardier Global 7500 private jet parked on FBO tarmac with boarding stairs deployed"
                referrerPolicy="no-referrer"
                className="w-full h-full lg:h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-6 text-white">
                <p className="text-xs font-mono text-slate-300">
                  Demo Tail · A6-GLX · Locked Primary
                </p>
                <p className="text-lg font-semibold mt-0.5">
                  Dubai Al Maktoum (OMDW) → Islamabad (OPIS) · $18,400
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 mt-8 pt-6 border-t border-slate-200">
            <div>
              <p className="text-xs font-mono text-slate-500">01 · Regulatory Model</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                PCAA AOC & Permit Screening
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-slate-500">02 · Key Corridors</p>
              <p className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
                OPKC · OPIS · OPLA ↔ GCC Hubs
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-slate-500">03 · Pre-Flight AI</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                Runway, Range & FBO Checks
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-slate-500">04 · Dispatch Loop</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                Demo Hold-to-Tail-Release
              </p>
            </div>
          </div>
        </section>

        <section id="board" className="max-w-[1200px] mx-auto px-6 py-12">
          <div
            id="concierge"
            className="bg-white border border-slate-200 rounded-lg p-6 mb-10"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#1D4ED8]" />
                  AI Empty-Leg Route Concierge
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Describe your route across Pakistan or the Gulf, passenger count, or date window to match available demo legs.
                </p>
              </div>
              {conciergeResult && (
                <button
                  type="button"
                  onClick={() => {
                    setConciergeResult(null);
                    setConciergePrompt("");
                  }}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer self-start lg:self-center"
                >
                  Clear Concierge Filter
                </button>
              )}
            </div>

            <form onSubmit={handleConciergeSubmit} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Sparkles className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={conciergePrompt}
                  onChange={(e) => setConciergePrompt(e.target.value)}
                  placeholder="e.g., 6 passengers from Islamabad or Lahore to Dubai next week"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={conciergeLoading}
                className="px-5 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {conciergeLoading ? "Matching Legs..." : "Match Empty Legs"}
              </button>
            </form>

            {conciergeError && (
              <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
                {conciergeError}
              </p>
            )}

            {conciergeResult && (
              <div className="mt-4 pt-4 border-t border-slate-200 text-sm text-slate-700 space-y-2">
                <p>{conciergeResult.conciergeSummary}</p>
                {conciergeResult.alternateAirports.length > 0 && (
                  <p className="text-xs font-mono text-slate-500">
                    Alternate Private Fields: {conciergeResult.alternateAirports.join(" · ")}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    selectedCategory === cat
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {cat === "All" ? "All Aircraft" : cat}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setLockedOnly((v) => !v)}
                className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  lockedOnly
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                }`}
              >
                {lockedOnly ? "Showing Locked Primary Only" : "Filter: Locked Primary"}
              </button>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search ICAO, city, or tail..."
                  className="pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 w-56"
                />
              </div>
            </div>
          </div>

          {!legsLoaded ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-1/2 bg-slate-200 rounded" />
                    <div className="h-5 w-3/4 bg-slate-200 rounded" />
                    <div className="h-4 w-1/3 bg-slate-200 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredLegs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
              <p className="text-base font-medium text-slate-900">
                No empty legs match your active filters
              </p>
              <p className="text-sm text-slate-600 mt-1">
                Reset the aircraft category or search filter to view all demo repositioning flights.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("All");
                  setLockedOnly(false);
                  setSearchTerm("");
                  setConciergeResult(null);
                }}
                className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredLegs.map((leg) => {
                const discountPct = Math.round(
                  ((leg.standardCharterPriceUsd - leg.emptyLegPriceUsd) /
                    leg.standardCharterPriceUsd) *
                    100
                );

                return (
                  <article
                    key={leg.id}
                    onClick={() => setSelectedLeg(leg)}
                    className="group bg-white border border-slate-200 rounded-lg overflow-hidden hover:-translate-y-0.5 hover:shadow-md transition-all duration-150 cursor-pointer flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                        <img
                          src={leg.imageUrl}
                          alt={`${leg.aircraftModel} (${leg.tailNumber})`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = "none";
                          }}
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/30 to-transparent px-4 py-3 text-white flex items-center justify-between text-xs font-mono">
                          <span>
                            {leg.originIcao} → {leg.destinationIcao}
                          </span>
                          <span className="tabular-nums">
                            {leg.primaryLegStatus} · {leg.availabilityStatus}
                          </span>
                        </div>
                      </div>

                      <div className="p-5 space-y-2.5">
                        <p className="text-xs font-mono uppercase tracking-wider text-slate-500 truncate">
                          {leg.category} · {leg.tailNumber} · {leg.seatsAvailable} Seats
                        </p>

                        <h3 className="text-lg font-semibold text-slate-900 leading-snug">
                          {leg.originCity} to {leg.destinationCity}
                        </h3>

                        <p className="text-xs text-slate-600 truncate">
                          {leg.aircraftModel} · {leg.departureIso.replace("T", " ")} ·{" "}
                          {leg.flightHours.toFixed(1)} hrs
                        </p>
                      </div>
                    </div>

                    <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                          ${leg.emptyLegPriceUsd.toLocaleString()}
                        </span>
                        <span className="ml-2 text-xs font-mono text-slate-400 line-through tabular-nums">
                          ${leg.standardCharterPriceUsd.toLocaleString()}
                        </span>
                      </div>
                      <span className="text-xs font-medium text-[#1D4ED8] group-hover:underline inline-flex items-center gap-1 whitespace-nowrap">
                        <span>Verify & Hold (-{discountPct}%)</span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <OperatorDispatchSection
          user={user}
          legs={activeLegs}
          operatorRequests={operatorRequests}
          demoRequests={demoRequests}
          onConfirmDemoRequest={handleConfirmDemoRequest}
          onDeclineDemoRequest={handleDeclineDemoRequest}
          onAddDemoLeg={handleAddDemoLeg}
          onSeedFleet={handleSeedFleet}
          seeding={seeding}
          onNotify={notify}
        />

        <MyHoldsSection
          user={user}
          myRequests={myRequests}
          demoRequests={demoRequests}
          onCancelDemoRequest={handleCancelDemoRequest}
          onNotify={notify}
        />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2 text-slate-900 font-medium">
            <Plane className="w-4 h-4" />
            <span>Meridian Air · Pakistan & GCC Empty-Leg Charter Demo</span>
          </div>
          <p>
            Sample schedules for demonstration only. Live operations require PCAA AOC operator onboarding.
          </p>
        </div>
      </footer>

      <LegDetailDrawer
        leg={selectedLeg}
        user={user}
        onClose={() => setSelectedLeg(null)}
        onRequestCreated={notify}
        onDemoRequestCreated={handleDemoRequestCreated}
      />
    </div>
  );
}
