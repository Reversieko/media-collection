import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_IMDB_QIDS = new Set([
  "movie",
  "tvSeries",
  "tvMiniSeries",
  "tvMovie",
  "tvSpecial",
  "short",
]);

const STOP_WORDS = new Set(["the", "a", "an", "of"]);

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

interface PosterMatch {
  poster_url: string;
  source: string;
  matched_title: string;
  matched_year: number | null;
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

function normalizeTitle(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeTitle(norm: string): string[] {
  const raw = norm.split(" ").filter(Boolean);
  if (raw.length >= 2) {
    const filtered = raw.filter((tok) => !STOP_WORDS.has(tok));
    if (filtered.length > 0) return filtered;
  }
  return raw;
}

function computeTitleSimilarity(candidate: string, targets: string[]): number {
  const normCand = normalizeTitle(candidate);
  if (!normCand) return 0;

  let best = 0;
  for (const target of targets) {
    const normTarget = normalizeTitle(target);
    if (!normTarget) continue;

    if (normCand === normTarget) {
      return 1.0;
    }

    const shorter = normCand.length <= normTarget.length ? normCand : normTarget;
    const longer = normCand.length > normTarget.length ? normCand : normTarget;
    if (
      shorter.length >= 4 &&
      shorter.length / longer.length >= 0.6 &&
      longer.includes(shorter)
    ) {
      best = Math.max(best, 0.85);
      continue;
    }

    const tokensA = tokenizeTitle(normCand);
    const tokensB = tokenizeTitle(normTarget);
    if (tokensA.length === 0 || tokensB.length === 0) continue;

    const setB = new Set(tokensB);
    let common = 0;
    for (const tok of new Set(tokensA)) {
      if (setB.has(tok)) common++;
    }
    const dice = (2 * common) / (new Set(tokensA).size + setB.size);
    best = Math.max(best, dice);
  }

  return best;
}

function isLatinQuery(query: string): boolean {
  return /[a-z]/i.test(query) && !/[\u0400-\u04FF]/.test(query);
}

function resizeAmazonPoster(url: string): string {
  if (/m\.media-amazon\.com/i.test(url)) {
    return url.replace(/\._V1_.*\.jpg$/i, "._V1_UX600_.jpg");
  }
  return url;
}

function scoreImdbCandidate(
  item: ImdbSuggestionItem,
  titleSim: number,
  year: number | null,
  type: string
): number {
  let score = titleSim * 100;
  const candYear = typeof item.y === "number" ? item.y : null;

  if (year && candYear) {
    const diff = Math.abs(candYear - year);
    if (diff === 0) score += 40;
    else if (diff === 1) score += 20;
  }

  const qid = item.qid || "";
  if (type === "series") {
    if (qid === "tvSeries" || qid === "tvMiniSeries") score += 25;
    else if (qid === "movie" || qid === "tvMovie") score -= 15;
  } else if (type === "movie") {
    if (qid === "movie" || qid === "tvMovie") score += 25;
    else if (qid === "tvSeries" || qid === "tvMiniSeries") score -= 15;
  } else if (type === "cartoon") {
    if (qid === "tvSeries" || qid === "tvMiniSeries" || qid === "movie") {
      score += 15;
    }
  }

  const width = item.i?.width || 0;
  const height = item.i?.height || 0;
  if (height > 0 && width > 0) {
    score += height > width ? 15 : -10;
  }

  return score;
}

async function fetchImdbById(
  imdbId: string,
  year: number | null
): Promise<PosterMatch | null> {
  if (!/^tt\d+$/i.test(imdbId)) return null;
  try {
    const url = `https://v3.sg.media-imdb.com/suggestion/t/${encodeURIComponent(imdbId)}.json`;
    const resp = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { d?: ImdbSuggestionItem[] };
    const item = Array.isArray(data?.d)
      ? data.d.find((d) => d.id === imdbId) || data.d[0]
      : undefined;
    if (!item || !item.i?.imageUrl) return null;

    const candYear = typeof item.y === "number" ? item.y : null;
    if (year && candYear && Math.abs(candYear - year) > 2) return null;

    return {
      poster_url: resizeAmazonPoster(item.i.imageUrl),
      source: "wikidata-imdb",
      matched_title: item.l || "",
      matched_year: candYear,
    };
  } catch {
    return null;
  }
}

async function resolveViaWikidata(
  title: string,
  year: number | null
): Promise<{ directMatch: PosterMatch | null; extraQueries: string[] }> {
  const extraQueries: string[] = [];
  try {
    const searchUrl =
      `https://www.wikidata.org/w/api.php?action=wbsearchentities` +
      `&search=${encodeURIComponent(title)}&language=ru&limit=5&format=json`;
    const searchResp = await fetch(searchUrl, {
      headers: { "User-Agent": "MediaCollectionBot/1.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (!searchResp.ok) return { directMatch: null, extraQueries };

    const searchData = (await searchResp.json()) as {
      search?: Array<{ id?: string; label?: string }>;
    };
    const ids = (searchData.search || []).map((s) => s.id).filter(Boolean) as string[];
    if (ids.length === 0) return { directMatch: null, extraQueries };

    const entitiesUrl =
      `https://www.wikidata.org/w/api.php?action=wbgetentities` +
      `&ids=${encodeURIComponent(ids.join("|"))}&props=labels|aliases|claims&format=json`;
    const entitiesResp = await fetch(entitiesUrl, {
      headers: { "User-Agent": "MediaCollectionBot/1.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (!entitiesResp.ok) return { directMatch: null, extraQueries };

    const entitiesData = (await entitiesResp.json()) as {
      entities?: Record<
        string,
        {
          labels?: Record<string, { value?: string }>;
          aliases?: Record<string, Array<{ value?: string }>>;
          claims?: {
            P345?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
          };
        }
      >;
    };

    for (const id of ids) {
      const entity = entitiesData.entities?.[id];
      if (!entity) continue;

      const ruTexts: string[] = [];
      if (entity.labels?.ru?.value) ruTexts.push(entity.labels.ru.value);
      for (const alias of entity.aliases?.ru || []) {
        if (alias.value) ruTexts.push(alias.value);
      }

      const ruSim = ruTexts.length > 0 ? computeTitleSimilarity(title, ruTexts) : 0;
      if (ruSim < 0.6) continue;

      const imdbId = entity.claims?.P345?.[0]?.mainsnak?.datavalue?.value;
      if (imdbId) {
        const directMatch = await fetchImdbById(imdbId, year);
        if (directMatch) return { directMatch, extraQueries };
      }

      const enLabel = entity.labels?.en?.value;
      if (enLabel && isLatinQuery(enLabel)) {
        extraQueries.push(enLabel);
      }
    }
  } catch {
    // Ignore Wikidata failures
  }
  return { directMatch: null, extraQueries };
}

async function searchImdb(
  queries: string[],
  year: number | null,
  type: string
): Promise<PosterMatch | null> {
  const latinQueries = queries.filter(isLatinQuery);
  if (latinQueries.length === 0) return null;

  let bestScore = -Infinity;
  let bestItem: ImdbSuggestionItem | null = null;

  for (const rawQuery of latinQueries) {
    const clean = normalizeTitle(rawQuery);
    if (!clean) continue;

    const firstChar = clean.match(/[a-z0-9]/i)?.[0]?.toLowerCase() || "x";
    const url = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(clean)}.json`;

    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) continue;

      const data = (await resp.json()) as { d?: ImdbSuggestionItem[] };
      const list = Array.isArray(data?.d) ? data.d : [];

      for (const item of list) {
        if (!item?.id?.startsWith("tt")) continue;
        if (!item.qid || !ALLOWED_IMDB_QIDS.has(item.qid)) continue;
        if (!item.i?.imageUrl) continue;

        const titleSim = computeTitleSimilarity(item.l || "", latinQueries);
        if (titleSim < 0.6) continue;

        const candYear = typeof item.y === "number" ? item.y : null;
        if (year && candYear && Math.abs(candYear - year) > 2) continue;

        const score = scoreImdbCandidate(item, titleSim, year, type);
        if (score > bestScore) {
          bestScore = score;
          bestItem = item;
        }
      }
    } catch {
      // Ignore individual IMDb fetch failures
    }
  }

  if (bestItem && bestItem.i?.imageUrl) {
    return {
      poster_url: resizeAmazonPoster(bestItem.i.imageUrl),
      source: "imdb",
      matched_title: bestItem.l || "",
      matched_year: typeof bestItem.y === "number" ? bestItem.y : null,
    };
  }

  return null;
}

async function searchTvMaze(
  queries: string[],
  year: number | null
): Promise<PosterMatch | null> {
  const latinQueries = queries.filter(isLatinQuery);
  if (latinQueries.length === 0) return null;

  let bestScore = -Infinity;
  let bestMatch: PosterMatch | null = null;

  for (const query of latinQueries) {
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

      for (const entry of results) {
        const show = entry?.show;
        const imgUrl = show?.image?.original || show?.image?.medium || "";
        if (!imgUrl) continue;

        const titleSim = computeTitleSimilarity(show?.name || "", latinQueries);
        if (titleSim < 0.65) continue;

        const premieredYear = show?.premiered
          ? parseInt(show.premiered.slice(0, 4), 10)
          : null;
        const candYear =
          premieredYear && !Number.isNaN(premieredYear) ? premieredYear : null;
        if (year && candYear && Math.abs(candYear - year) > 2) continue;

        let score = titleSim * 100;
        if (year && candYear) {
          if (candYear === year) score += 30;
          else if (Math.abs(candYear - year) === 1) score += 15;
        }

        if (score > bestScore) {
          bestScore = score;
          bestMatch = {
            poster_url: imgUrl,
            source: "tvmaze",
            matched_title: show?.name || "",
            matched_year: candYear,
          };
        }
      }
    } catch {
      // Ignore TVMaze fetch errors
    }
  }
  return bestMatch;
}

async function searchItunes(
  queries: string[],
  year: number | null
): Promise<PosterMatch | null> {
  const latinQueries = queries.filter(isLatinQuery);
  if (latinQueries.length === 0) return null;

  let bestScore = -Infinity;
  let bestMatch: PosterMatch | null = null;

  for (const query of latinQueries) {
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

      for (const entry of results) {
        const kind = (entry.kind || "").toLowerCase();
        const wrapper = (entry.wrapperType || "").toLowerCase();
        const isMedia =
          kind.includes("movie") ||
          kind.includes("tv") ||
          wrapper.includes("movie") ||
          wrapper.includes("tv");
        if (!isMedia || !entry.artworkUrl100) continue;

        const title = entry.trackName || entry.collectionName || "";
        const titleSim = computeTitleSimilarity(title, latinQueries);
        if (titleSim < 0.65) continue;

        const relYear = entry.releaseDate
          ? parseInt(entry.releaseDate.slice(0, 4), 10)
          : null;
        const candYear = relYear && !Number.isNaN(relYear) ? relYear : null;
        if (year && candYear && Math.abs(candYear - year) > 2) continue;

        let score = titleSim * 100;
        if (year && candYear) {
          if (candYear === year) score += 30;
          else if (Math.abs(candYear - year) === 1) score += 15;
        }

        if (score > bestScore) {
          bestScore = score;
          bestMatch = {
            poster_url: entry.artworkUrl100.replace(/100x100bb/i, "600x900bb"),
            source: "itunes",
            matched_title: title,
            matched_year: candYear,
          };
        }
      }
    } catch {
      // Ignore iTunes fetch errors
    }
  }
  return bestMatch;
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

  const title = String(payload.title || "").trim();
  const originalTitle = String(payload.original_title || "").trim();
  const year =
    typeof payload.year === "number" && !Number.isNaN(payload.year)
      ? payload.year
      : null;
  const type = String(payload.type || "series").trim().toLowerCase();

  let queries = Array.from(new Set([originalTitle, title].filter(Boolean)));
  if (queries.length === 0) {
    return jsonResponse({ poster_url: "" });
  }

  if (!originalTitle && /[\u0400-\u04FF]/.test(title)) {
    const wiki = await resolveViaWikidata(title, year);
    if (wiki.directMatch) {
      return jsonResponse({ ...wiki.directMatch });
    }
    if (wiki.extraQueries.length > 0) {
      queries = Array.from(new Set([...queries, ...wiki.extraQueries]));
    }
  }

  const imdbResult = await searchImdb(queries, year, type);
  if (imdbResult) {
    return jsonResponse({ ...imdbResult });
  }

  if (type !== "movie") {
    const tvmazeResult = await searchTvMaze(queries, year);
    if (tvmazeResult) {
      return jsonResponse({ ...tvmazeResult });
    }
  }

  const itunesResult = await searchItunes(queries, year);
  if (itunesResult) {
    return jsonResponse({ ...itunesResult });
  }

  return jsonResponse({ poster_url: "" });
});
