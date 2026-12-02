"use client";
import { useState } from "react";
import { supabase, type Kind, type Post } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { toIso, localParts, fmtDate } from "@/lib/dates";

type Item = { kind: Kind; number: number | null; title: string; caption: string | null; date: string | null; time: string | null; week: number | null };
type Row = Item & { n: number; match: Post | null; on: boolean };
type Mode = "doc" | "texto" | "pdf";

const toBase64 = (f: File) => new Promise<string>((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = bad; r.readAsDataURL(f);
});

export default function ImportCronograma({ deliveryId, clientId, title, posts, beforeApply, onDone }: {
  deliveryId: string; clientId: string; title: string; posts: Post[];
  beforeApply: () => Promise<unknown>; onDone: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("doc");
  const [doc, setDoc] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [done, setDone] = useState("");

  const read = async () => {
    setBusy(true); setErr(""); setRows(null); setDone("");
    try {
      const { data: s } = await supabase.auth.getSession();
      const payload: Record<string, string> = { delivery: title };
      if (mode === "doc") payload.doc = doc.trim();
      if (mode === "texto") payload.text = text;
      if (mode === "pdf") {
        if (!file) throw new Error("Escolha o PDF.");
        if (file.size > 4_000_000) throw new Error("PDF grande demais (máx. 4 MB). Tente colar o texto.");
        payload.pdf = await toBase64(file);
      }
      const r = await fetch("/api/cronograma", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${s.session?.access_token || ""}` }, body: JSON.stringify(payload) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Erro ao ler o cronograma.");
      const items = (j.posts as Item[]) || [];
      if (!items.length) throw new Error("Não encontrei posts nesse cronograma.");
      // numera o que vier sem número, depois dos números já usados
      const used: Record<Kind, Set<number>> = { reels: new Set(), carrossel: new Set(), estatico: new Set() };
      items.forEach((i) => i.number && used[i.kind].add(i.number));
      posts.forEach((p) => used[p.kind].add(p.number));
      const next = (k: Kind) => { let n = 1; while (used[k].has(n)) n++; used[k].add(n); return n; };
      // sem número: casa com post existente do mesmo tipo que ainda não tem tema, na ordem
      const free: Record<Kind, Post[]> = { reels: [], carrossel: [], estatico: [] };
      posts.filter((p) => !p.title).forEach((p) => free[p.kind].push(p));
      const out: Row[] = items.map((i) => {
        if (i.number) return { ...i, n: i.number, match: posts.find((p) => p.kind === i.kind && p.number === i.number) || null, on: true };
        const f = free[i.kind].shift();
        return { ...i, n: f ? f.number : next(i.kind), match: f || null, on: true };
      });
      setRows(out);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erro ao ler o cronograma.");
    }
    setBusy(false);
  };

  const apply = async () => {
    if (!rows) return;
    setBusy(true); setErr("");
    await beforeApply();
    let upd = 0, created = 0;
    for (const r of rows.filter((x) => x.on)) {
      const when = r.date ? toIso(r.date, r.time || "") : null;
      if (r.match) {
        const p = r.match, patch: Partial<Post> = {};
        if (r.title && (overwrite || !p.title)) patch.title = r.title;
        if (r.caption && (overwrite || !p.caption)) patch.caption = r.caption;
        if (when && (overwrite || !p.scheduled_at)) patch.scheduled_at = when;
        if (Object.keys(patch).length) { const { error } = await supabase.from("posts").update(patch).eq("id", p.id); if (!error) upd++; }
      } else {
        const { error } = await supabase.from("posts").insert({ delivery_id: deliveryId, client_id: clientId, kind: r.kind, number: r.n, title: r.title || null, caption: r.caption, scheduled_at: when });
        if (!error) created++;
      }
    }
    await onDone();
    setBusy(false); setRows(null);
    setDone(`Pronto: ${upd} post${upd === 1 ? "" : "s"} atualizado${upd === 1 ? "" : "s"}${created ? ` e ${created} criado${created === 1 ? "" : "s"} sem arquivo (o Drive preenche depois)` : ""}.`);
  };

  return (
    <section className="card mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Importar cronograma</h2>
          <p className="text-sm text-mute">Lê o cronograma da social media (PDF, Google Docs ou texto) e preenche o tema e a legenda de cada post. REELS 1 do cronograma = 1.mp4 do Drive.</p>
        </div>
        <button className="btn" onClick={() => setOpen(!open)}>{open ? "Fechar" : "Importar"}</button>
      </div>
      {done && !open && <p className="mt-3 text-sm font-semibold text-ok">{done}</p>}

      {open && (
        <div className="mt-4">
          <div className="flex gap-1" role="tablist">
            {([["doc", "Link do Google Docs"], ["texto", "Colar texto"], ["pdf", "PDF"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === k ? "bg-accent text-black" : "text-mute hover:text-ink"}`}>{l}</button>
            ))}
          </div>
          <div className="mt-3">
            {mode === "doc" && (<>
              <input className="field" aria-label="Link do Google Docs" placeholder="https://docs.google.com/document/d/…" value={doc} onChange={(e) => setDoc(e.target.value)} />
              <p className="mt-1 text-xs text-mute">O Doc precisa estar em Compartilhar → “Qualquer pessoa com o link”.</p>
            </>)}
            {mode === "texto" && <textarea className="field min-h-40" aria-label="Texto do cronograma" placeholder="Cole aqui o cronograma inteiro" value={text} onChange={(e) => setText(e.target.value)} />}
            {mode === "pdf" && <input type="file" accept="application/pdf" aria-label="PDF do cronograma" className="field" onChange={(e) => setFile(e.target.files?.[0] || null)} />}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button className="btn-pri" onClick={read} disabled={busy || (mode === "doc" ? !doc.trim() : mode === "texto" ? !text.trim() : !file)}>{busy && !rows ? "Lendo o cronograma…" : "Ler cronograma"}</button>
            {err && <span className="text-sm font-semibold text-bad">{err}</span>}
          </div>

          {rows && (
            <div className="mt-5">
              <p className="text-sm font-semibold">Encontrei {rows.length} posts. Confira antes de aplicar:</p>
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                {rows.map((r, i) => {
                  const cur = r.match;
                  return (
                    <li key={i} className="flex items-start gap-3 p-3 text-sm">
                      <input type="checkbox" className="mt-1" aria-label="Incluir" checked={r.on} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                      <div className="min-w-0 flex-1">
                        <p><b>{KIND_LABEL[r.kind]} {r.n}</b>{r.title ? ` · ${r.title}` : ""}</p>
                        <p className="text-xs text-mute">
                          {r.week ? `Semana ${r.week} · ` : ""}{r.date ? `${fmtDate(toIso(r.date, r.time || ""), !!r.time)}` : "sem data"}
                          {r.caption ? " · com legenda" : ""}
                          {" · "}{cur ? (cur.title && cur.title !== r.title ? (overwrite ? `substitui “${cur.title}”` : `mantém o tema atual “${cur.title}”`) : "preenche post existente") : "post novo"}
                          {cur?.scheduled_at && r.date && localParts(cur.scheduled_at).date !== r.date ? ` · já tinha ${fmtDate(cur.scheduled_at, true)}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Substituir temas, datas e legendas que já estão preenchidos</label>
              <div className="mt-3 flex gap-2">
                <button className="btn-pri" onClick={apply} disabled={busy || !rows.some((r) => r.on)}>{busy ? "Aplicando…" : `Aplicar ${rows.filter((r) => r.on).length} posts`}</button>
                <button className="btn" onClick={() => setRows(null)} disabled={busy}>Descartar</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
