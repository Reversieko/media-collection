import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface FindPosterPayload {
  title?: string;
  original_title?: string;
  year?: number | null;
  type?: string;
  country?: string;
}

interface ImdbSuggestionItem {
  id?: string;
  l?: string;
  q?: string;
  qid?: string;
  y?: number;
  i?: {
    imageUrl?: string;
    width?: number;
    height?: number;
  };
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      Connection: "keep-alive",
    },
  });
}

function sanitizeImdbQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitle(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreTitleMatch(candidate: string, targets: string[]): number {
  const normCand = normalizeTitle(candidate);
  if (!normCand) return 0;

  let best = 0;
  for (const target of targets) {
    const normTarget = normalizeTitle(target);
    if (!normTarget) continue;
    if (normCand === normTarget) {
      best = Math.max(best, 35);
    } else if (
      normCand.startsWith(normTarget) ||
      normTarget.startsWith(normCand) ||
      normCand.includes(normTarget) ||
      normTarget.includes(normCand)
    ) {
      best = Math.max(best, 15);
    }
  }
  return best;
}

function scoreImdbCandidate(
  item: ImdbSuggestionItem,
  targets: string[],
  year: number | null,
  type: string
): number {
  let score = 0;
  const candYear = typeof item.y === "number" ? item.y : null;

  if (year && candYear) {
    const diff = Math.abs(candYear - year);
    if (diff === 0) score += 50;
    else if (diff === 1) score += 25;
    else if (diff > 3) score -= 20;
  }

  const qid = item.qid || "";
  if (type === "series") {
    if (qid === "tvSeries" || qid === "tvMiniSeries") score += 30;
    else if (qid === "movie") score -= 10;
  } else if (type === "movie") {
    if (qid === "movie" || qid === "tvMovie") score += 30;
    else if (qid === "tvSeries" || qid === "tvMiniSeries") score -= 10;
  } else if (type === "cartoon") {
    if (qid === "tvSeries" || qid === "tvMiniSeries" || qid === "movie") {
      score += 10;
    }
  }

  const width = item.i?.width || 0;
  const height = item.i?.height || 0;
  if (height > 0 && width > 0) {
    score += height > width ? 20 : -15;
  }

  score += scoreTitleMatch(item.l || "", targets);
  return score;
}

function resizeAmazonPoster(url: string): string {
  if (/m\.media-amazon\.com/i.test(url)) {
    return url.replace(/\._V1_.*\.jpg$/i, "._V1_UX600_.jpg");
  }
  return url;
}

async function searchImdb(
  queries: string[],
  year: number | null,
  type: string
): Promise<{ poster_url: string; matched_title: string; matched_year: number | null } | null> {
  let bestScore = -Infinity;
  let bestItem: ImdbSuggestionItem | null = null;

  for (const rawQuery of queries) {
    const clean = sanitizeImdbQuery(rawQuery);
    if (!clean) continue;

    const firstAscii = clean.match(/[a-z0-9]/i)?.[0]?.toLowerCase() || "x";
    const url = `https://v3.sg.media-imdb.com/suggestion/${firstAscii}/${encodeURIComponent(clean)}.json`;

    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) continue;

      const data = (await resp.json()) as { d?: ImdbSuggestionItem[] };
      const list = Array.isArray(data?.d) ? data.d : [];

      for (const item of list) {
        if (!item?.i?.imageUrl) continue;
        const score = scoreImdbCandidate(item, queries, year, type);
        if (score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      }
    } catch {
      // Ignore individual IMDb fetch failures and continue
    }
  }

  if (bestItem && bestItem.i?.imageUrl && bestScore >= 10) {
    return {
      poster_url: resizeAmazonPoster(bestItem.i.imageUrl),
      matched_title: bestItem.l || "",
      matched_year: typeof bestItem.y === "number" ? bestItem.y : null,
    };
  }

  return null;
}

async function searchTvMaze(
  queries: string[],
  year: number | null
): Promise<{ poster_url: string; matched_title: string; matched_year: number | null } | null> {
  for (const query of queries) {
    try {
      const url = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!resp.ok) continue;

      const results = (await resp.json()) as Array<{
        show?: {
          name?: string;
          premiered?: string;
          image?: { original?: string; medium?: string };
        };
      }>;
      if (!Array.isArray(results)) continue;

      let chosen: { url: string; title: string; year: number | null } | null = null;
      for (const entry of results) {
        const show = entry?.show;
        const imgUrl = show?.image?.original || show?.image?.medium || "";
        if (!imgUrl) continue;

        const premieredYear = show?.premiered
          ? parseInt(show.premiered.slice(0, 4), 10)
          : null;
        const parsedYear = premieredYear && !Number.isNaN(premieredYear) ? premieredYear : null;

        if (!chosen) {
          chosen = { url: imgUrl, title: show?.name || "", year: parsedYear };
        }
        if (year && parsedYear && Math.abs(parsedYear - year) <= 1) {
          return {
            poster_url: imgUrl,
            matched_title: show?.name || "",
            matched_year: parsedYear,
          };
        }
      }

      if (chosen) {
        return {
          poster_url: chosen.url,
          matched_title: chosen.title,
          matched_year: chosen.year,
        };
      }
    } catch {
      // Ignore TVMaze fetch errors
    }
  }
  return null;
}

async function searchItunes(
  queries: string[],
  year: number | null
): Promise<{ poster_url: string; matched_title: string; matched_year: number | null } | null> {
  for (const query of queries) {
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&limit=5`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        results?: Array<{
          kind?: string;
          wrapperType?: string;
          trackName?: string;
          collectionName?: string;
          releaseDate?: string;
          artworkUrl100?: string;
        }>;
      };
      const results = Array.isArray(data?.results) ? data.results : [];

      let chosen: { url: string; title: string; year: number | null } | null = null;
      for (const entry of results) {
        const kind = (entry.kind || "").toLowerCase();
        const wrapper = (entry.wrapperType || "").toLowerCase();
        const isMedia =
          kind.includes("movie") ||
          kind.includes("tv") ||
          wrapper.includes("movie") ||
          wrapper.includes("tv");
        if (!isMedia || !entry.artworkUrl100) continue;

        const posterUrl = entry.artworkUrl100.replace(/100x100bb/i, "600x900bb");
        const title = entry.trackName || entry.collectionName || "";
        const relYear = entry.releaseDate ? parseInt(entry.releaseDate.slice(0, 4), 10) : null;
        const parsedYear = relYear && !Number.isNaN(relYear) ? relYear : null;

        if (!chosen) {
          chosen = { url: posterUrl, title, year: parsedYear };
        }
        if (year && parsedYear && Math.abs(parsedYear - year) <= 1) {
          return {
            poster_url: posterUrl,
            matched_title: title,
            matched_year: parsedYear,
          };
        }
      }

      if (chosen) {
        return {
          poster_url: chosen.url,
          matched_title: chosen.title,
          matched_year: chosen.year,
        };
      }
    } catch {
      // Ignore iTunes fetch errors
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ poster_url: "", error: "Method not allowed" }, 405);
  }

  let payload: FindPosterPayload = {};
  try {
    payload = (await req.json()) as FindPosterPayload;
  } catch {
    return jsonResponse({ poster_url: "", error: "Invalid JSON" }, 400);
  }

  const rawQueries = [payload.original_title, payload.title]
    .map((v) => String(v || "").trim())
    .filter(Boolean);
  const queries = Array.from(new Set(rawQueries));

  if (queries.length === 0) {
    return jsonResponse({ poster_url: "" });
  }

  const year = typeof payload.year === "number" && !Number.isNaN(payload.year)
    ? payload.year
    : null;
  const type = String(payload.type || "series").trim().toLowerCase();

  const imdbResult = await searchImdb(queries, year, type);
  if (imdbResult) {
    return jsonResponse({
      poster_url: imdbResult.poster_url,
      source: "imdb",
      matched_title: imdbResult.matched_title,
      matched_year: imdbResult.matched_year,
    });
  }

  if (type !== "movie") {
    const tvmazeResult = await searchTvMaze(queries, year);
    if (tvmazeResult) {
      return jsonResponse({
        poster_url: tvmazeResult.poster_url,
        source: "tvmaze",
        matched_title: tvmazeResult.matched_title,
        matched_year: tvmazeResult.matched_year,
      });
    }
  }

  const itunesResult = await searchItunes(queries, year);
  if (itunesResult) {
    return jsonResponse({
      poster_url: itunesResult.poster_url,
      source: "itunes",
      matched_title: itunesResult.matched_title,
      matched_year: itunesResult.matched_year,
    });
  }

  return jsonResponse({ poster_url: "" });
});
