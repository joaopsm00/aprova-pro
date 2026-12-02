import type { Metadata } from "next";
import Logo from "@/components/Logo";
import Responsavel from "@/components/Responsavel";

export const metadata: Metadata = { title: "Termos de Uso · AprovaPost" };

export default function Termos() {
  return (
    <div className="app-dark">
      <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed">
        <Logo />
        <h1 className="mt-8 text-3xl font-extrabold tracking-tight">Termos de Uso</h1>
        <p className="mt-1 text-sm text-mute">Atualizados em 2 de dezembro de 2026</p>
        <ul className="mt-6 list-disc space-y-3 pl-5 text-mute">
          <li>O AprovaPost é usado pela nossa equipe para planejar, aprovar e publicar conteúdo nas redes sociais dos clientes que contratam o serviço.</li>
          <li>Só publicamos na conta do cliente o conteúdo que ele aprovou, no dia e horário combinados.</li>
          <li>O cliente pode desconectar a conta do Instagram a qualquer momento, pelo próprio Instagram ou pedindo à equipe.</li>
          <li>O uso dos dados segue a <a className="text-accent underline" href="/privacidade">Política de Privacidade</a>.</li>
        </ul>
        <Responsavel />
      </main>
    </div>
  );
}
