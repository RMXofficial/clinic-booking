"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "./api.ts";
import { payFor } from "./pay.ts";

type Props = { id: string; about: string; canPay: boolean; canCancel: boolean };

export function VisitActions({ id, about, canPay, canCancel }: Props) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function pay() {
    setBusy(true);
    const failure = await payFor(id);
    if (failure === undefined) return; // on the way to the checkout
    setProblem(failure);
    setBusy(false);
  }

  async function cancel() {
    setBusy(true);
    const { error } = await send("POST", `/appointments/${id}/cancel`);
    setProblem(error?.message ?? "");
    setBusy(false);
    setAsking(false);
    router.refresh();
  }

  return (
    <div className="actions">
      {asking ? (
        <>
          <span>Cancel this visit?</span>
          <button type="button" className="danger" disabled={busy} onClick={cancel} autoFocus>
            Yes, cancel
          </button>
          <button type="button" className="plain" disabled={busy} onClick={() => setAsking(false)}>
            Keep it
          </button>
        </>
      ) : (
        <>
          {canPay && (
            <button type="button" disabled={busy} onClick={pay} aria-label={`Pay for ${about}`}>
              Pay
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => setAsking(true)}
              aria-label={`Cancel ${about}`}
            >
              Cancel
            </button>
          )}
        </>
      )}
      <p role="alert" className="error">
        {problem}
      </p>
    </div>
  );
}
