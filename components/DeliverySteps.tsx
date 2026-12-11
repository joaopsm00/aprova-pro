"use client";
import type { Step, StepKey } from "@/lib/etapas";

const DOT: Record<Step["state"], string> = {
  feito: "bg-ok text-[#04140c]",
  pulado: "bg-ink/10 text-mute",
  atual: "bg-accent text-[#1a0d00] ring-4 ring-accent/20",
  depois: "border border-line text-mute",
};

/** Barra de etapas da entrega: mostra onde ela está e leva até a parte certa da tela. */
export default function DeliverySteps({ steps, onGo }: { steps: Step[]; onGo: (k: StepKey) => void }) {
  return (
    <nav aria-label="Etapas da entrega" className="mt-5">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-0">
        {steps.map((s, i) => (
          <li key={s.key} className="relative">
            {i > 0 && <span aria-hidden="true" className={`absolute left-0 top-4 hidden h-px w-[calc(50%-18px)] sm:block ${s.state === "depois" ? "bg-line" : "bg-ok/50"}`} />}
            {i < steps.length - 1 && <span aria-hidden="true" className={`absolute right-0 top-4 hidden h-px w-[calc(50%-18px)] sm:block ${steps[i + 1].state === "depois" ? "bg-line" : "bg-ok/50"}`} />}
            <button onClick={() => onGo(s.key)} aria-current={s.state === "atual" ? "step" : undefined}
              className="group flex w-full items-center gap-2.5 rounded-xl p-2 text-left hover:bg-paper sm:flex-col sm:gap-1.5 sm:text-center">
              <span className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-sm font-extrabold ${DOT[s.state]}`}>
                {s.state === "feito" ? "✓" : s.state === "pulado" ? "–" : i + 1}
              </span>
              <span className="min-w-0">
                <span className={`block text-sm font-bold ${s.state === "depois" ? "text-mute" : "text-ink"}`}>{s.label}</span>
                <span className="block text-xs text-mute">{s.hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
