import Link from "next/link";

// Rodapé com os links legais exigidos pela Meta e dados do responsável (CCMEI).
const LINKS = [
  { href: "/privacidade", label: "Política de Privacidade" },
  { href: "/termos", label: "Termos de Uso" },
  { href: "/exclusao-de-dados", label: "Exclusão de dados" },
];

export default function Responsavel({ compact = false }: { compact?: boolean }) {
  const nav = (
    <nav aria-label="Links legais" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-mute">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="hover:text-ink">{l.label}</Link>
      ))}
    </nav>
  );

  if (compact) {
    return (
      <footer className="space-y-1.5 text-xs text-mute">
        {nav}
        <p>65.385.402 JOAO PAULO SANTOS MARQUES · CNPJ 65.385.402/0001-05</p>
      </footer>
    );
  }

  return (
    <footer className="mt-12 border-t border-line pt-6 text-sm text-mute">
      {nav}
      <p className="mt-3 text-xs">
        O AprovaPost é operado por <b className="text-ink">65.385.402 JOAO PAULO SANTOS MARQUES</b>, CNPJ 65.385.402/0001-05,
        Rua Jose Helio Sebaio, 87, Eneas Ferreira de Aguiar, Patrocínio/MG, CEP 38741-138.
      </p>
    </footer>
  );
}
