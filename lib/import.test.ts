// Testes da importação (Drive + cronograma). Rodar: npm test
// Dados fictícios: não colocar texto de cliente aqui (o repositório é público).
import { test } from "node:test";
import assert from "node:assert/strict";
import { driveLinks, keepPins, linkTarget, looseSlide, numOf, partLinks, plan, ratioIssue, readSubfolders, type Entry } from "./drive";
import { numberRows, parseCronograma, type ImportRow } from "./cronograma";

let seq = 0;
const img = (name: string): Entry => ({ id: `i${++seq}-${name}`, name, mime: "image/png", folder: false });
const vid = (name: string): Entry => ({ id: `v${++seq}-${name}`, name, mime: "video/mp4", folder: false });
const dir = (name: string): Entry => ({ id: `d${++seq}-${name}`, name, mime: "application/vnd.google-apps.folder", folder: true });
const slides = (n: number) => Array.from({ length: n }, (_, i) => img(`${i + 1}.png`));
const summary = (posts: ReturnType<typeof plan>["posts"]) =>
  posts.filter((p) => p.kind !== "reels").map((p) => `${p.kind} ${p.number}:${p.media.length}`).sort();

/** Monta a árvore e roda a leitura igual ao app (readSubfolders + plan). */
async function read(root: Entry[], tree: Record<string, Entry[]>) {
  const sub = await readSubfolders(root, async (id) => tree[id] || []);
  return plan([], [], root, sub);
}

/* ---------- Drive ---------- */

test("tudo solto: imagem = estático, subpasta = carrossel", async () => {
  const c1 = dir("1"), c2 = dir("2");
  const r = await read([img("1.png"), img("2.png"), c1, c2], { [c1.id]: slides(3), [c2.id]: slides(5) });
  assert.deepEqual(summary(r.posts), ["carrossel 1:3", "carrossel 2:5", "estatico 1:1", "estatico 2:1"]);
});

test("pastas de tipo CARROSSEIS/ESTATICOS (formato da Veloso)", async () => {
  const C = dir("CARROSSEIS"), E = dir("ESTATICOS");
  const c1 = dir("CARROSSEL 1"), c2 = dir("CARROSSEL 2"), c3 = dir("CARROSSEL 3");
  const r = await read([C, E], { [C.id]: [c1, c2, c3], [E.id]: [img("1.png")], [c1.id]: slides(6), [c2.id]: slides(5), [c3.id]: slides(6) });
  assert.deepEqual(summary(r.posts), ["carrossel 1:6", "carrossel 2:5", "carrossel 3:6", "estatico 1:1"]);
  assert.equal(r.notes.length, 0);
});

test("pasta de tipo com outro nome: decide pelo conteúdo", async () => {
  const S = dir("Carrosséis dezembro"), E = dir("ESTÁTICOS DEZ"), a = dir("natal"), b = dir("reveillon");
  const r = await read([S, E], { [S.id]: [a, b], [E.id]: [img("1.png"), img("2.png")], [a.id]: slides(2), [b.id]: slides(4) });
  assert.deepEqual(summary(r.posts), ["carrossel 1:2", "carrossel 2:4", "estatico 1:1", "estatico 2:1"]);
});

test("pasta 'Carrossel natal' com imagens é UM carrossel, não grupo", async () => {
  const c = dir("Carrossel natal");
  const r = await read([c], { [c.id]: slides(4) });
  assert.deepEqual(summary(r.posts), ["carrossel 1:4"]);
});

test("lâminas em ordem numérica (10 depois de 2) e vídeo dentro do carrossel avisado", async () => {
  const c = dir("1");
  const r = await read([c], { [c.id]: [img("10.png"), img("2.png"), img("1.png"), vid("3.mp4")] });
  assert.deepEqual(r.posts[0].media.map((m) => m.name), ["1.png", "2.png", "10.png"]);
  assert.ok(r.notes.some((n) => /ignorei 1/.test(n)));
});

test("arquivo sem número não empurra os numerados", () => {
  const r = plan([], [], [img("arte natal.png"), img("Estático 1.png"), img("Estático 2.png")], {});
  const by = Object.fromEntries(r.posts.map((p) => [p.media[0].name, p.number]));
  assert.deepEqual(by, { "Estático 1.png": 1, "Estático 2.png": 2, "arte natal.png": 3 });
});

test("data e ano no nome não viram número", () => {
  assert.equal(numOf("2026-12-25 natal.png"), null);
  assert.equal(numOf("Natal 2026 - 2.png"), 2);
  assert.equal(numOf("CARROSSEL 3"), 3);
  assert.equal(numOf("1 (1).png"), 1);
});

test("link manual: pasta ou arquivo", () => {
  assert.deepEqual(linkTarget("https://drive.google.com/drive/folders/1ThPgszG-4puPsdbGI3G0?usp=drive_link"), { type: "folder", id: "1ThPgszG-4puPsdbGI3G0" });
  assert.deepEqual(linkTarget("https://drive.google.com/file/d/14HQkcBMHvF5yNDPYek8/view?usp=sharing"), { type: "file", id: "14HQkcBMHvF5yNDPYek8" });
  assert.deepEqual(linkTarget("https://drive.google.com/open?id=14HQkcBMHvF5yNDPYek8"), { type: "file", id: "14HQkcBMHvF5yNDPYek8" });
  assert.equal(linkTarget("https://exemplo.com"), null);
});

test("link manual sobrevive a nova leitura do Drive", () => {
  const fresh = plan([], [], [img("1.png"), img("2.png")], {}).posts;
  const linked = { kind: "estatico" as const, number: 1, video_id: null, cover_id: "X", media: [{ id: "X", name: "arquivo do link" }], folder_id: null, pins: ["asset"] };
  const out = keepPins(fresh, [linked]);
  assert.equal(out.find((p) => p.number === 1)!.media[0].id, "X");
  assert.equal(out.find((p) => p.number === 2)!.media[0].name, "2.png");
});

/* ---------- Cronograma ---------- */

// Mesma estrutura do cronograma real da equipe (sobra do mês anterior, Legenda vazia, Post de X), com texto fictício.
const DOC = `CRONOGRAMA MENSAL
CLIENTE FICTÍCIO
NOVEMBRO
CARROSSEL
● Sobra do mês passado:
1. Item um
Legenda:
DEZEMBRO
➔ SEMANA 1
REELS - Primeiro vídeo
Referência de vídeo
Roteiro do vídeo.
REELS - Segundo vídeo com tema que
quebra na linha
Legenda:
➔ SEMANA 2
ESTÁTICO
Texto da arte:
Frase da arte.
Legenda: Legenda do estático um que continua
na outra linha.
➔ SEMANA 3
Carrossel
● Dicas de fim de ano
1. Dica
Legenda: Legenda do carrossel.
Salve e compartilhe!
- Post de Natal
Texto para a arte:
Feliz Natal.
Legenda: Legenda de Natal.
Post de hoje é especial
Mais texto.`;

test("cronograma: cada legenda no post certo", () => {
  const ps = parseCronograma(DOC);
  const s = ps.map((p) => `${p.month}|${p.kind}|${p.title}|${p.caption ?? "-"}`);
  assert.deepEqual(s, [
    "novembro|carrossel|Sobra do mês passado|-",
    "dezembro|reels|Primeiro vídeo|-",
    "dezembro|reels|Segundo vídeo com tema que quebra na linha|-",
    "dezembro|estatico|Frase da arte|Legenda do estático um que continua na outra linha.",
    "dezembro|carrossel|Dicas de fim de ano|Legenda do carrossel.\n\nSalve e compartilhe!",
    "dezembro|estatico|Post de Natal|Legenda de Natal.\n\nPost de hoje é especial Mais texto.",
  ]);
});

test("cronograma: caixa mista, número no título e sinônimos", () => {
  const ps = parseCronograma(`reels - A\nLegenda: a.\nCarrossel 3 - B\nLegenda: b.\nPOST ESTÁTICO - C\nCARD - D\nLegenda - d.`);
  assert.deepEqual(ps.map((p) => [p.kind, p.number, p.explicit, p.title, p.caption]), [
    ["reels", 1, false, "A", "a."],
    ["carrossel", 3, true, "B", "b."],
    ["estatico", 1, false, "C", null],
    ["estatico", 2, false, "D", "d."],
  ]);
});

/* ---------- Conferência (marcar mês e numerar) ---------- */

type P = { kind: "reels" | "carrossel" | "estatico"; number: number };
const rowsOf = (off: number[] = []) =>
  numberRows<P, ImportRow<P>>(parseCronograma(DOC).map((i, k) => ({ ...i, n: 0, match: null, on: !off.includes(k) })), [{ kind: "carrossel", number: 1 }]);

test("conferência: tudo marcado segue a ordem do documento (igual ao Drive)", () => {
  const r = rowsOf();
  assert.deepEqual(r.map((x) => `${x.kind} ${x.n}`), ["carrossel 1", "reels 1", "reels 2", "estatico 1", "carrossel 2", "estatico 2"]);
  assert.ok(r[0].match, "carrossel 1 casa com o post do Drive");
});

test("conferência: desmarcar a sobra do mês anterior renumera o resto", () => {
  const r = rowsOf([0]);
  assert.deepEqual(r.filter((x) => x.on).map((x) => `${x.kind} ${x.n}`), ["reels 1", "reels 2", "estatico 1", "carrossel 1", "estatico 2"]);
});

test("conferência: desmarcar renumera, número escrito no cronograma é mantido", () => {
  type R = ImportRow<P>;
  const base: R[] = [
    { kind: "reels", number: 1, explicit: false, title: "a", caption: null, week: 1, n: 0, match: null, on: true },
    { kind: "reels", number: 2, explicit: false, title: "b", caption: null, week: 1, n: 0, match: null, on: true },
    { kind: "reels", number: 5, explicit: true, title: "c", caption: null, week: 1, n: 0, match: null, on: true },
    { kind: "reels", number: 3, explicit: false, title: "d", caption: null, week: 1, n: 0, match: null, on: true },
  ];
  assert.deepEqual(numberRows<P, R>(base, []).map((r) => r.n), [1, 2, 5, 3]);
  const off = numberRows<P, R>(base.map((r, i) => (i === 0 ? { ...r, on: false } : r)), []);
  assert.deepEqual(off.filter((r) => r.on).map((r) => r.n), [1, 5, 2]);
});

/* ---------- Proporção aceita pelo Instagram ---------- */

test("proporção: 4:5, 1:1 e 1,91:1 passam; 3:4 e 9:16 não", () => {
  assert.equal(ratioIssue(1080, 1350), null);
  assert.equal(ratioIssue(400, 500), null);
  assert.equal(ratioIssue(1080, 1080), null);
  assert.equal(ratioIssue(1910, 1000), null);
  assert.match(ratioIssue(1080, 1440)!, /3:4 é alta demais/);
  assert.match(ratioIssue(1080, 1920)!, /9:16 é alta demais/);
  assert.match(ratioIssue(2000, 1000)!, /2:1 é larga demais/);
});

/* ---------- Lâminas soltas e links por parte ---------- */

test("lâminas soltas na raiz ('Carrossel 1 - 2.png') viram um carrossel, não estáticos", () => {
  const r = plan([], [], [img("Carrossel 1 - 2.png"), img("Carrossel 1 - 1.png"), img("carrossel 1 - 10.png"), img("Carrosel 2_1.png"), img("1.png")], {});
  assert.deepEqual(summary(r.posts), ["carrossel 1:3", "carrossel 2:1", "estatico 1:1"]);
  const c1 = r.posts.find((p) => p.kind === "carrossel" && p.number === 1)!;
  assert.deepEqual(c1.media.map((m) => m.name), ["Carrossel 1 - 1.png", "Carrossel 1 - 2.png", "carrossel 1 - 10.png"]);
  assert.equal(c1.cover_id, c1.media[0].id);
});

test("lâminas soltas e pasta com o mesmo número: a pasta vai para o próximo livre e avisa", () => {
  const c = dir("CARROSSEL 1");
  const r = plan([], [], [img("Carrossel 1 - 1.png"), c], { [c.id]: slides(2) });
  assert.deepEqual(summary(r.posts), ["carrossel 1:1", "carrossel 2:2"]);
  assert.ok(r.notes.some((n) => /número 1/.test(n)));
});

test("looseSlide não pega nomes comuns", () => {
  assert.deepEqual(looseSlide("CARROSSEL 2 lâmina 4.png"), { carousel: 2, slide: 4 });
  assert.equal(looseSlide("Carrossel 12.png"), null);
  assert.equal(looseSlide("carrossel natal.png"), null);
  assert.equal(looseSlide("Estático 1 - 2.png"), null);
});

test("vários links colados: um por linha, na ordem, e avisa o que não é link", () => {
  const r = driveLinks("https://drive.google.com/file/d/AAAAAAAAAAAA1/view?usp=sharing\nhttps://drive.google.com/file/d/AAAAAAAAAAAA2/view, oi\n https://drive.google.com/drive/folders/FFFFFFFFFFFF3 ");
  assert.deepEqual(r.targets, [{ type: "file", id: "AAAAAAAAAAAA1" }, { type: "file", id: "AAAAAAAAAAAA2" }, { type: "folder", id: "FFFFFFFFFFFF3" }]);
  assert.deepEqual(r.bad, ["oi"]);
});

test("links por parte: reels (vídeo e capa) e carrossel (uma por lâmina)", () => {
  assert.deepEqual(partLinks({ kind: "reels", video_id: "v1", cover_id: "c1", media: [], folder_id: null }).map((l) => l.label), ["Vídeo", "Capa"]);
  const c = partLinks({ kind: "carrossel", video_id: null, cover_id: "a", media: [{ id: "a", name: "1" }, { id: "b", name: "2" }], folder_id: "F" });
  assert.deepEqual(c.map((l) => `${l.label} ${l.url}`), ["Lâmina 1 https://drive.google.com/file/d/a/view", "Lâmina 2 https://drive.google.com/file/d/b/view"]);
});
