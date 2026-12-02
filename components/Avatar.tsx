"use client";
import { useState } from "react";

// Foto do cliente (copiada do Instagram) ou, sem foto, a inicial na cor do cliente.
export default function Avatar({ name, color, url, className = "size-10 text-sm" }: { name: string; color: string; url?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white ${className}`} style={{ background: color }}>
      {url && !broken
        ? <img src={url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : name.trim()[0]}
    </span>
  );
}
