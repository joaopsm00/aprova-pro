import { createClient } from "@supabase/supabase-js";

// Chaves publicáveis (feitas para ficar no navegador); a proteção dos dados é o RLS do banco.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mabncfdhybsoncqytpzv.supabase.co";
const key = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_sADGJ7FaR7IyrvmNpx641w_rAVb_Fca";

export const supabase = createClient(url, key);

export type Kind = "reels" | "estatico" | "carrossel";

export type Client = {
  id: string;
  name: string;
  handle: string | null;
  color: string;
  avatar_url: string | null;
  notes: string | null;
  archived: boolean;
  profile_sim?: import("./simulador").ProfileSim | null; // Simulador de Perfil (cabeçalho manual + ordem visual)
  plan_approval?: boolean;
  max_rounds?: number | null; // limite de rodadas de ajuste (vazio = padrão da agência)
  filmmaker_id?: string | null; // equipe fixa do cliente: as tarefas novas já nascem com eles
  editor_id?: string | null;
  designer_id?: string | null;
};

export type Overview = Client & {
  last_post_at: string | null;
  next_post_at: string | null;
  planned_until: string | null;
  drafts: number;
};

export type Media = { id: string; name: string };

export type Post = {
  id: string;
  delivery_id: string;
  client_id: string;
  kind: Kind;
  number: number;
  title: string | null;
  caption: string | null;
  scheduled_at: string | null;
  video_id: string | null;
  cover_id: string | null;
  media: Media[];
  folder_id: string | null;
  posted: boolean;
  approval: "pendente" | "aprovado" | "ajuste";
  approval_note: string | null;
  plan_approval?: "pendente" | "aprovado" | "ajuste";
  plan_note?: string | null;
  plan_at?: string | null;
  changed_after_approval?: boolean; // conteúdo mudou depois que o cliente aprovou
  adjust_count?: number;
  script?: string | null; // roteiro (cenas, texto falado, referências), aprovado no cronograma
  pins?: string[];
  auto_publish?: boolean;
  publishing_at?: string | null;
  published_at?: string | null;
  ig_media_id?: string | null;
  publish_error?: string | null;
  ig_publish_state?: { stage: string; startedAt: string } | null; // publicação em andamento na Meta
};

export type Folders = { videos?: string; capas?: string; conteudos?: string };

export type Delivery = {
  id: string;
  client_id: string;
  title: string;
  folders: Folders;
  public_token: string;
  status: "rascunho" | "enviado" | "aprovado";
  reminders: string | null;
  created_at: string;
  sent_at: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  plan_status?: "rascunho" | "enviado" | "aprovado" | "dispensado";
  plan_sent_at?: string | null;
  plan_approved_at?: string | null;
  plan_approved_by?: string | null;
};

export type Agency = { id: number; name: string; logo_url: string | null; accent: string; reminders: string; max_rounds?: number | null; whatsapp?: string | null };

/** Uma decisão no histórico do post (cronograma ou aprovação final), com a versão analisada. */
export type Review = {
  id: string; post_id: string; stage: "plano" | "final"; decision: "aprovado" | "ajuste" | "pendente" | "reenviado";
  note: string | null; round: number; who: string | null; by_team: boolean; created_at: string;
  snapshot: { title?: string | null; caption?: string | null; script?: string | null; scheduled_at?: string | null; cover_id?: string | null; video_id?: string | null; media?: { id: string }[] };
};

/** Usuário logado sem ir ao servidor (lê a sessão guardada). Mesmo formato de auth.getUser(). */
export const getMe = async () => ({ data: { user: (await supabase.auth.getSession()).data.session?.user ?? null } });
