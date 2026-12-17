import { useState } from "react";
import type { User } from "firebase/auth";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { CheckCircle2, Clock } from "lucide-react";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import type { CharterRequest } from "../types/aviation";

interface MyHoldsSectionProps {
  user: User | null;
  myRequests: CharterRequest[];
  demoRequests: CharterRequest[];
  onCancelDemoRequest: (requestId: string) => void;
  onNotify: (msg: string) => void;
}

export function MyHoldsSection({
  user,
  myRequests,
  demoRequests,
  onCancelDemoRequest,
  onNotify,
}: MyHoldsSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const combinedRequests = [...demoRequests, ...myRequests];

  async function handleCancelHold(req: CharterRequest) {
    if (req.operatorUid === "demo_operator" || !user) {
      onCancelDemoRequest(req.id);
      return;
    }

    setBusyId(req.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, "charter_requests", req.id), {
        status: "Cancelled",
        updatedAt: serverTimestamp(),
      });
      onNotify(`Cancelled provisional hold for ${req.routeLabel}.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `charter_requests/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(wrapped instanceof Error ? wrapped.message : "Could not cancel request.");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      id="holds"
      className="max-w-[1200px] mx-auto px-6 py-16 border-t border-slate-200"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
            Passenger Itinerary Ledger
          </p>
          <h2 className="text-3xl font-semibold text-slate-900 mt-1">
            My Provisional Holds & Confirmed Tails
          </h2>
        </div>
        <span className="text-xs font-mono text-slate-500 tabular-nums">
          {combinedRequests.length} active records
        </span>
      </div>

      {errorMsg && (
        <p className="mb-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3">
          {errorMsg}
        </p>
      )}

      {combinedRequests.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
          <p className="text-sm text-slate-600">
            No charter holds yet. Select any empty leg above to run AI runway & PCAA permit screening and place a demo provisional hold.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {combinedRequests.map((req) => (
            <div
              key={req.id}
              className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-slate-500">
                    {req.tailNumber} · {req.bookingType} · {req.passengerCount} pax
                  </span>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    ${req.quotedPriceUsd.toLocaleString()}
                  </span>
                </div>

                <h3 className="text-xl font-semibold text-slate-900">{req.routeLabel}</h3>

                <div className="flex items-center gap-2 text-xs font-medium">
                  {req.status === "Confirmed & Tail Released" ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirmed & Tail Released ({req.tailReleaseCode})</span>
                    </span>
                  ) : req.status === "Pending Dispatch" ? (
                    <span className="inline-flex items-center gap-1.5 text-amber-700">
                      <Clock className="w-4 h-4" />
                      <span>Pending Operator Dispatch Sign-Off</span>
                    </span>
                  ) : (
                    <span className="text-slate-500">{req.status}</span>
                  )}
                </div>

                {req.specialNotes && (
                  <p className="text-xs text-slate-600 pt-1">Notes: {req.specialNotes}</p>
                )}
              </div>

              {req.status === "Pending Dispatch" && (
                <div className="pt-3 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => void handleCancelHold(req)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {busyId === req.id ? "Cancelling..." : "Cancel Hold"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
