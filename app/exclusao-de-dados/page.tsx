import type { Metadata } from "next";
import Logo from "@/components/Logo";
import Responsavel from "@/components/Responsavel";

export const metadata: Metadata = { title: "Exclusão de dados · Aprova Pro" };
const CONTATO = "jpsm1718@gmail.com";

export default function Exclusao() {
  return (
    <div className="app-dark">
      <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed">
        <Logo />
        <h1 className="mt-8 text-3xl font-extrabold tracking-tight">Exclusão de dados</h1>
        <p className="mt-3 text-mute">Para apagar os dados que o Aprova Pro guarda sobre você ou sobre a sua conta do Instagram, faça uma destas opções:</p>

        <h2 className="mt-8 text-lg font-bold">1. Remover o acesso pelo Instagram</h2>
        <p className="mt-2 text-mute">No Instagram, vá em Configurações → Apps e sites (ou Integrações empresariais) e remova o Aprova Pro. A Meta nos avisa automaticamente, apagamos o token de acesso na hora e os dados ligados à conta em até 30 dias.</p>

        <h2 className="mt-8 text-lg font-bold">2. Pedir por e-mail</h2>
        <p className="mt-2 text-mute">Escreva para <a className="text-accent underline" href={`mailto:${CONTATO}?subject=Exclus%C3%A3o%20de%20dados`}>{CONTATO}</a> com o assunto “Exclusão de dados” e o @ da conta. Confirmamos a exclusão por e-mail em até 30 dias.</p>

        <p className="mt-10 text-sm text-mute">Mais detalhes na <a className="text-accent underline" href="/privacidade">Política de Privacidade</a>.</p>
        <Responsavel />
      </main>
    </div>
  );
}
