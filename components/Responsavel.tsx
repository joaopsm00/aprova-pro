// Quem responde pelo AprovaPost (dados do CCMEI). Aparece nas páginas públicas legais.
export default function Responsavel({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p className="text-xs text-mute">
        65.385.402 JOAO PAULO SANTOS MARQUES · CNPJ 65.385.402/0001-05 ·{" "}
        <a className="hover:text-ink" href="/privacidade">Privacidade</a> ·{" "}
        <a className="hover:text-ink" href="/termos">Termos</a>
      </p>
    );
  }
  return (
    <p className="mt-12 border-t border-line pt-6 text-sm text-mute">
      O AprovaPost é operado por <b className="text-ink">65.385.402 JOAO PAULO SANTOS MARQUES</b>, CNPJ 65.385.402/0001-05,
      Rua Jose Helio Sebaio, 87, Eneas Ferreira de Aguiar, Patrocínio/MG, CEP 38741-138.
    </p>
  );
}
