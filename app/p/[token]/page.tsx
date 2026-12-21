"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark } from "@/components/Logo";
import Presentation from "@/components/Presentation";
import { supabase } from "@/lib/supabase";
import { monthKey } from "@/lib/mes";

// Link antigo de uma entrega (/p/<token>): se a entrega já foi enviada, leva para o link fixo
// do cliente (/<slug>) já no mesmo mês. Rascunho (ou sem slug) continua abrindo aqui.
export default function Page() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [stay, setStay] = useState(false);

  useEffect(() => {
    supabase.rpc("client_link_for_token", { token }).then(({ data, error }) => {
      const l = data as { slug: string; title: string } | null;
      if (!error && l?.slug) router.replace(`/${l.slug}?mes=${monthKey(l.title)}`);
      else setStay(true);
    });
  }, [token, router]);

  if (!stay) {
    return (
      <div className="app-dark grid min-h-screen place-items-center" aria-busy="true">
        <span className="sr-only">Carregando…</span>
        <span className="animate-pulse motion-reduce:animate-none"><Mark className="size-12" /></span>
      </div>
    );
  }
  return <Presentation token={token} />;
}
