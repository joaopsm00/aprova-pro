import Link from "next/link";
import Logo from "@/components/Logo";
import Responsavel from "@/components/Responsavel";

/** Moldura padrão das páginas públicas legais, com logo clicável e botão Home. */
export default function LegalShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-dark">
      <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed">
        <div className="flex items-center justify-between gap-4">
          <Link href="/" aria-label="Ir para a página inicial"><Logo /></Link>
          <Link href="/" className="btn min-h-9 px-3 text-xs">← Home</Link>
        </div>
        {children}
        <Responsavel />
      </main>
    </div>
  );
}
