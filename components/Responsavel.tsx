import Link from "next/link";

// Rodapé e dados do responsável pelo AprovaPost (CCMEI). Aparece no painel, login e páginas legais.
const LINKS = [
  { href: "/", label: "Painel" },
  { href: "/equipe", label: "Equipe e marca" },
  { href: "/login", label: "Entrar" },
  { href: "/privacidade", label: "Privacidade" },
  { href: "/termos", label: "Termos de uso" },
  { href: "/exclusao-de-dados", label: "Exclusão de dados" },
];

export default function Responsavel({ compact = false }: { compact?: boolean }) {
  const nav = (
    <nav aria-label="Links do AprovaPost" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-mute">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="hover:text-ink">{l.label}</Link>
      ))}
    </nav>
  );

  if (compact) {
    return (
      <footer className="space-y-2 text-xs text-mute">
        {nav}
        <p>AprovaPost · 65.385.402 JOAO PAULO SANTOS MARQUES · CNPJ 65.385.402/0001-05</p>
      </footer>
    );
  }

  return (
    <footer className="mt-12 border-t border-line pt-6 text-sm text-mute">
      {nav}
      <p className="mt-4">
        O AprovaPost é operado por <b className="text-ink">65.385.402 JOAO PAULO SANTOS MARQUES</b>, CNPJ 65.385.402/0001-05,
        Rua Jose Helio Sebaio, 87, Eneas Ferreira de Aguiar, Patrocínio/MG, CEP 38741-138.
      </p>
    </footer>
  );
}
