import type { Metadata } from "next";
import Logo from "@/components/Logo";
import Responsavel from "@/components/Responsavel";

export const metadata: Metadata = { title: "Política de Privacidade · AprovaPost" };
const CONTATO = "jpsm1718@gmail.com";

export default function Privacidade() {
  return (
    <div className="app-dark">
      <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed">
        <Logo />
        <h1 className="mt-8 text-3xl font-extrabold tracking-tight">Política de Privacidade</h1>
        <p className="mt-1 text-sm text-mute">Atualizada em 2 de dezembro de 2026</p>

        <h2 className="mt-8 text-lg font-bold">O que é o AprovaPost</h2>
        <p className="mt-2 text-mute">O AprovaPost é a plataforma que nossa equipe usa para planejar o conteúdo das redes sociais dos clientes, enviar esse planejamento para aprovação e acompanhar o que foi publicado.</p>

        <h2 className="mt-8 text-lg font-bold">Quais dados usamos</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-mute">
          <li>Da equipe: nome e e-mail usados para entrar na plataforma.</li>
          <li>Dos clientes: nome da empresa, @ do Instagram e o nome que a pessoa informa ao abrir um link de aprovação, junto com as aprovações e os pedidos de ajuste.</li>
          <li>Do Instagram, quando o cliente conecta a conta profissional: identificador e nome de usuário da conta, as publicações e as métricas delas, e permissão para publicar o conteúdo que o próprio cliente aprovou.</li>
        </ul>

        <h2 className="mt-8 text-lg font-bold">Para que usamos</h2>
        <p className="mt-2 text-mute">Somente para prestar o serviço de gestão de conteúdo ao cliente: mostrar o histórico de publicações, agendar e publicar os posts aprovados e acompanhar os resultados. Não vendemos dados, não usamos para publicidade e não compartilhamos com terceiros, exceto os provedores que hospedam a plataforma (Supabase e Vercel) e a própria Meta, quando publicamos na conta do cliente.</p>

        <h2 className="mt-8 text-lg font-bold">Por quanto tempo guardamos</h2>
        <p className="mt-2 text-mute">Enquanto o cliente tiver contrato ativo. Quando a conta do Instagram é desconectada ou o cliente pede a exclusão, apagamos os tokens de acesso na hora e os demais dados em até 30 dias.</p>

        <h2 className="mt-8 text-lg font-bold">Seus direitos</h2>
        <p className="mt-2 text-mute">Você pode pedir acesso, correção ou exclusão dos seus dados a qualquer momento, conforme a LGPD. Veja como em <a className="text-accent underline" href="/exclusao-de-dados">Exclusão de dados</a>.</p>

        <h2 className="mt-8 text-lg font-bold">Contato</h2>
        <p className="mt-2 text-mute"><a className="text-accent underline" href={`mailto:${CONTATO}`}>{CONTATO}</a></p>
        <Responsavel />
      </main>
    </div>
  );
}
