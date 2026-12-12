import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";

// Shown after Dodo checkout sends the buyer back: confetti when the payment
// went through, a plain note when it didn't.
export function Celebrate({
  kind,
  ok,
  onClose,
}: {
  kind: string;
  ok: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = ["#e0261d", "#ffb703", "#06d6a0", "#118ab2", "#8338ec", "#ff6b9a"];
  return (
    <dialog
      ref={dialog}
      className="celebrate"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
    >
      {ok && !still && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => (
            <i
              key={i}
              style={{
                left: ((i * 37) % 100) + "%",
                background: colors[i % colors.length],
                animationDelay: ((i * 53) % 900) / 1000 + "s",
                animationDuration: 2.2 + ((i * 29) % 15) / 10 + "s",
                transform: `rotate(${(i * 47) % 360}deg)`,
              }}
            />
          ))}
        </div>
      )}
      <button
        className="close"
        aria-label="Close"
        onClick={() => dialog.current?.close()}
      >
        <X />
      </button>
      <div className="burst" aria-hidden="true">
        {ok ? "🎉" : "😕"}
      </div>
      <h2>{ok ? "Payment successful!" : "Payment didn't go through"}</h2>
      <p>
        {!ok
          ? "You weren't charged. You can try again from the Sponsors section."
          : kind === "save"
            ? "Thank you! Your time is being added to the clock right now. Your name shows on the sponsor board once it's approved."
            : "Thank you! Your sponsor spot goes live on the board as soon as it's approved, and stays up for 7 days."}
      </p>
      <button className="primary" onClick={() => dialog.current?.close()}>
        {ok ? "Back to the button" : "Close"}
      </button>
    </dialog>
  );
}
