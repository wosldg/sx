import { apiFetch } from "./client";

export interface RagHit {
  chunk_id: string;
  point_code: string;
  name: string;
  theme?: string | null;
  definition?: string | null;
  standard?: string | null;
  score: number;
}

export interface RagRetrieveResponse {
  query: string;
  hits: RagHit[];
  mode: string;
}

export interface KnowledgeListResponse {
  total: number;
  items: RagHit[];
}

export function retrieveKnowledge(query: string, topK = 5): Promise<RagRetrieveResponse> {
  return apiFetch("/rag/retrieve", {
    method: "POST",
    body: JSON.stringify({ query, top_k: topK }),
  });
}

export function listKnowledge(params?: {
  q?: string;
  theme?: string;
  limit?: number;
}): Promise<KnowledgeListResponse> {
  const query = new URLSearchParams();
  if (params?.q) query.set("q", params.q);
  if (params?.theme) query.set("theme", params.theme);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch(`/rag/knowledge${suffix}`);
}
