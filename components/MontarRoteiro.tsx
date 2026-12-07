"use client";
import { useEffect, useState } from "react";
import { supabase, type Kind, type Post } from "@/lib/supabase";
import { KIND_LABEL } from "@/lib/drive";
import { toIso } from "@/lib/dates";

/**
 * Montar o roteiro do mês do zero: quantos vídeos, estáticos e carrosséis (e quantas
 * lâminas cada carrossel tem), depois a copy de cada item, um por tela.
 * O rascunho fica guardado no navegador até criar os itens, para não perder nada.
 */

type Item = { kind: Kind; n: number; title: string; script: string; slides: string[]; caption: string; date: string };
type Draft = { step: "qtd" | "itens" | "resumo"; reels: number; estatico: number; laminas: number[]; items: Item[]; at: number };

const MAX = 30, MAX_SLIDES = 20;
const ORDER: Kind[] = ["reels", "carrossel", "estatico"];
const NAME: Record<Kind, [string, string]> = { reels: ["vídeo", "vídeos"], carrossel: ["carrossel", "carrosséis"], estatico: ["estático", "estáticos"] };
const plural = (k: Kind, n: number) => `${n} ${NAME[k][n === 1 ? 0 : 1]}`;
const fresh = (): Draft => ({ step: "qtd", reels: 0, estatico: 0, laminas: [], items: [], at: Date.now() });

export default function MontarRoteiro({ deliveryId, clientId, posts, onDone }: {
  deliveryId: string; clientId: string; posts: Post[]; onDone: () => Promise<unknown>;
}) {
  const key = `aprova:roteiro:${deliveryId}`;
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>(fresh);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  // retoma o rascunho guardado
  useEffect(() => {
    try {
      const s = localStorage.getItem(key);
      if (s) { const v = JSON.parse(s) as Draft; if (v && v.step) setD(v); }
    } catch {}
  }, [key]);
  useEffect(() => {
    if (!open) return;
    try { localStorage.setItem(key, JSON.stringify({ ...d, at: Date.now() })); } catch {}
  }, [d, open, key]);

  const hasDraft = d.step !== "qtd" || d.reels + d.estatico + d.laminas.length > 0;
  const total = d.reels + d.estatico + d.laminas.length;
  const next = (k: Kind) => Math.max(0, ...posts.filter((p) => p.kind === k).map((p) => p.number));

  // monta a lista de itens a partir das quantidades, mantendo o que já foi escrito
  const build = (): Item[] => {
    const old = new Map(d.items.map((x) => [`${x.kind}${x.n}`, x]));
    const out: Item[] = [];
    for (const k of ORDER) {
      const count = k === "reels" ? d.reels : k === "estatico" ? d.estatico : d.laminas.length;
      const base = next(k);
      for (let j = 1; j <= count; j++) {
        const n = base + j;
        const prev = old.get(`${k}${n}`);
        const lam = k === "carrossel" ? d.laminas[j - 1] : 0;
        const slides = k === "carrossel" ? Array.from({ length: lam }, (_, s) => prev?.slides[s] || "") : [];
        out.push({ kind: k, n, title: prev?.title || "", script: prev?.script || "", slides, caption: prev?.caption || "", date: prev?.date || "" });
      }
    }
    return out;
  };

  const setQ = (k: "reels" | "estatico", v: number) => setD({ ...d, [k]: Math.max(0, Math.min(MAX, v)) });
  const setCar = (v: number) => {
    const n = Math.max(0, Math.min(MAX, v));
    const l = d.laminas.slice(0, n);
    while (l.length < n) l.push(5);
    setD({ ...d, laminas: l });
  };
  const setLam = (j: number, v: number) => setD({ ...d, laminas: d.laminas.map((x, k) => (k === j ? Math.max(2, Math.min(MAX_SLIDES, v)) : x)) });
  const patch = (p: Partial<Item>) => setD({ ...d, items: d.items.map((x, k) => (k === i ? { ...x, ...p } : x)) });

  const filled = (x: Item) => (x.kind === "carrossel" ? x.slides.some((s) => s.trim()) : !!x.script.trim());
  const missing = d.items.filter((x) => !filled(x)).length;

  const create = async () => {
    setBusy(true); setErr("");
    const rows = d.items.map((x) => ({
      delivery_id: deliveryId, client_id: clientId, kind: x.kind, number: x.n,
      title: x.title.trim() || null,
      script: x.kind === "carrossel" ? null : x.script.trim() || null,
      slides: x.kind === "carrossel" ? x.slides.map((s) => s.trim()) : null,
      caption: x.caption.trim() || null,
      scheduled_at: x.date ? toIso(x.date, "") : null,
    }));
    const { error } = await supabase.from("posts").insert(rows);
    if (error) { setBusy(false); setErr("Não consegui criar os itens. Confira a internet e tente de novo; o que você escreveu continua guardado."); return; }
    try { localStorage.removeItem(key); } catch {}
    await onDone();
    setBusy(false); setOpen(false); setD(fresh()); setI(0);
    setDone(`Pronto: ${rows.length} ite${rows.length === 1 ? "m criado" : "ns criados"}. Confira abaixo e envie para o cliente.`);
  };

  const discard = () => { try { localStorage.removeItem(key); } catch {} setD(fresh()); setI(0); setErr(""); };

  return (
    <section className="card mt-6 p-5" aria-label="Montar roteiro do mês">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">Montar roteiro do mês</h2>
          <p className="text-sm text-mute">Diga quantos conteúdos o mês tem e escreva a copy de cada um. Depois é só enviar para o cliente aprovar.</p>
        </div>
        <button className={open ? "btn" : "btn-pri"} onClick={() => setOpen(!open)}>{open ? "Fechar" : hasDraft ? "Continuar rascunho" : "Montar roteiro"}</button>
      </div>
      {done && !open && <p className="mt-3 text-sm font-semibold text-ok" role="status">{done}</p>}

      {open && d.step === "qtd" && (
        <div className="mt-5 grid gap-4">
          <Stepper label="Vídeos (reels)" value={d.reels} onChange={(v) => setQ("reels", v)} />
          <Stepper label="Estáticos" value={d.estatico} onChange={(v) => setQ("estatico", v)} />
          <Stepper label="Carrosséis" value={d.laminas.length} onChange={setCar} />
          {d.laminas.length > 0 && (
            <div className="rounded-xl border border-line p-3">
              <p className="text-[13px] font-semibold text-mute">Lâminas de cada carrossel</p>
              <ul className="mt-2 grid gap-2">
                {d.laminas.map((l, j) => (
                  <li key={j}><Stepper small label={`Carrossel ${next("carrossel") + j + 1}`} value={l} min={2} max={MAX_SLIDES} onChange={(v) => setLam(j, v)} /></li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-pri" disabled={!total} onClick={() => { setD({ ...d, step: "itens", items: build() }); setI(0); }}>
              {total ? `Escrever ${total} ite${total === 1 ? "m" : "ns"}` : "Escolha as quantidades"}
            </button>
            {hasDraft && <button className="btn" onClick={discard}>Começar do zero</button>}
            <span className="text-sm text-mute">{ORDER.filter((k) => (k === "carrossel" ? d.laminas.length : d[k])).map((k) => plural(k, k === "carrossel" ? d.laminas.length : d[k])).join(" · ")}</span>
          </div>
        </div>
      )}

      {open && d.step === "itens" && d.items[i] && (() => {
        const x = d.items[i];
        return (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold">{KIND_LABEL[x.kind]} {x.n}</p>
              <p className="num text-sm text-mute" aria-live="polite">Item {i + 1} de {d.items.length}</p>
            </div>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-paper" aria-hidden="true">
              <span className="bg-accent" style={{ width: `${((i + 1) / d.items.length) * 100}%` }} />
            </div>
            <div className="mt-4 grid gap-3">
              <div>
                <label className="label" htmlFor="r-title">Tema</label>
                <input id="r-title" className="field" placeholder="Ex.: 3 erros na hora de investir" value={x.title} onChange={(e) => patch({ title: e.target.value })} />
              </div>
              {x.kind !== "carrossel" && (
                <div>
                  <label className="label" htmlFor="r-script">{x.kind === "reels" ? "Roteiro (cenas e texto falado)" : "Texto da arte"}</label>
                  <textarea id="r-script" className="field min-h-40" maxLength={20000} value={x.script} onChange={(e) => patch({ script: e.target.value })}
                    placeholder={x.kind === "reels" ? "Cole aqui o roteiro do vídeo" : "Cole aqui o texto que vai na arte"} />
                </div>
              )}
              {x.kind === "carrossel" && (
                <fieldset className="grid gap-2">
                  <legend className="label">Texto de cada lâmina</legend>
                  {x.slides.map((s, j) => (
                    <div key={j}>
                      <label className="text-xs font-semibold text-mute" htmlFor={`r-sl-${j}`}>Lâmina {j + 1}{j === 0 ? " (capa)" : ""}</label>
                      <textarea id={`r-sl-${j}`} className="field min-h-20" maxLength={2000} value={s}
                        onChange={(e) => patch({ slides: x.slides.map((v, k) => (k === j ? e.target.value : v)) })} />
                    </div>
                  ))}
                </fieldset>
              )}
              <div>
                <label className="label" htmlFor="r-cap">Legenda do Instagram</label>
                <textarea id="r-cap" className="field min-h-24" maxLength={2200} value={x.caption} onChange={(e) => patch({ caption: e.target.value })} placeholder="O cliente aprova junto com o roteiro" />
              </div>
              <div className="max-w-56">
                <label className="label" htmlFor="r-date">Data prevista (opcional)</label>
                <input id="r-date" type="date" className="field" value={x.date} onChange={(e) => patch({ date: e.target.value })} />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button className="btn" onClick={() => (i === 0 ? setD({ ...d, step: "qtd" }) : setI(i - 1))}>{i === 0 ? "Voltar às quantidades" : "Anterior"}</button>
              {i < d.items.length - 1
                ? <button className="btn-pri" onClick={() => setI(i + 1)}>Próximo</button>
                : <button className="btn-pri" onClick={() => setD({ ...d, step: "resumo" })}>Revisar tudo</button>}
              <span className="text-xs text-mute">Guardado neste navegador enquanto você escreve.</span>
            </div>
          </div>
        );
      })()}

      {open && d.step === "resumo" && (
        <div className="mt-5">
          <p className="text-sm font-semibold">{d.items.length} itens prontos para criar{missing ? <> · <b className="text-warn">{missing} sem texto</b></> : ""}</p>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {d.items.map((x, k) => (
              <li key={k}>
                <button className="flex w-full items-start gap-3 p-3 text-left text-sm hover:bg-paper" onClick={() => { setI(k); setD({ ...d, step: "itens" }); }}>
                  <span className="min-w-0 flex-1">
                    <b>{KIND_LABEL[x.kind]} {x.n}</b>{x.title ? ` · ${x.title}` : ""}
                    <span className="block text-xs text-mute">
                      {x.kind === "carrossel" ? `${x.slides.filter((s) => s.trim()).length} de ${x.slides.length} lâminas escritas` : x.script.trim() ? "com texto" : "sem texto"}
                      {x.caption.trim() ? " · com legenda" : " · sem legenda"}{x.date ? ` · ${x.date.split("-").reverse().slice(0, 2).join("/")}` : ""}
                    </span>
                  </span>
                  {!filled(x) && <span className="chip bg-warn/10 text-warn">falta texto</span>}
                  <span className="text-xs font-semibold text-accent">Editar</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button className="btn" onClick={() => setD({ ...d, step: "itens" })} disabled={busy}>Voltar</button>
            <button className="btn-pri" onClick={create} disabled={busy}>{busy ? "Criando…" : `Criar ${d.items.length} ite${d.items.length === 1 ? "m" : "ns"}`}</button>
            {missing > 0 && <span className="text-xs text-mute">Dá para criar assim e completar depois, antes de enviar.</span>}
          </div>
          {err && <p className="mt-2 text-sm text-bad" role="alert">{err}</p>}
        </div>
      )}
    </section>
  );
}

function Stepper({ label, value, onChange, min = 0, max = MAX, small }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; small?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={small ? "text-sm" : "text-[15px] font-semibold"}>{label}</span>
      <div className="flex items-center gap-1" role="group" aria-label={label}>
        <button type="button" className="btn size-10 px-0 text-lg" aria-label={`Menos ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <span className="num w-10 text-center text-lg font-bold" aria-live="polite">{value}</span>
        <button type="button" className="btn size-10 px-0 text-lg" aria-label={`Mais ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  );
}
