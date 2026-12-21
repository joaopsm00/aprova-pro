"use client";
import { useParams } from "next/navigation";
import Presentation from "@/components/Presentation";

// Link de uma entrega (/p/<token>). Continua funcionando ao lado do link fixo do cliente (/<slug>).
export default function Page() {
  const { token } = useParams<{ token: string }>();
  return <Presentation token={token} />;
}
