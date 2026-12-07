import type { Pool } from "pg";
import type { Audience } from "@yourtal/contracts/audience/audience";
import { rankLibraryMatches, type LibraryMatch } from "@yourtal/contracts/library/library-search";

/** Words of the query, letters and digits only, so the tsquery we build can hold nothing else. */
export function queryWords(q: string): string[] {
  return [...new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
    .filter((w) => w.length >= 2)
    .slice(0, 8);
}

/** Any word, as a prefix ("runn" finds "running"): the loose net; `plainto_tsquery` is the tight one. */
export const looseTsQuery = (words: readonly string[]): string =>
  words.map((w) => `${w}:*`).join(" | ");

export interface ScoredRow {
  readonly allWords: boolean;
  readonly fts: number;
  readonly trgm: number;
  readonly categorySim: number;
}

/** 0..1. Every word present counts most, then near spellings, then text rank. */
export function relevanceOf(row: ScoredRow): {
  relevance: number;
  matchedBy: LibraryMatch["matchedBy"];
} {
  const words = row.allWords ? 0.55 : 0;
  const rank = Math.min(row.fts / 0.1, 1) * 0.15;
  const spelling = Math.max(row.trgm, row.categorySim * 0.8) * 0.3;
  const relevance = Math.min(1, Math.round((words + rank + spelling) * 1000) / 1000);
  const matchedBy =
    row.allWords || row.fts > 0 ? "words" : row.trgm >= row.categorySim ? "spelling" : "category";
  return { relevance, matchedBy };
}

/* eslint-disable @typescript-eslint/naming-convention -- Postgres's snake_case */
interface Raw {
  id: string;
  title: string;
  merchant_name: string;
  category: string;
  image_url: string | null;
  currency: "AUD" | "IDR";
  face_value_minor: string;
  points: string;
  fts: number;
  trgm: number;
  category_sim: number;
  all_words: boolean;
  in_area: boolean;
}
/* eslint-enable @typescript-eslint/naming-convention */

const MIN_SPELLING = 0.35;

/**
 * The discount library's search: Postgres full text (any word, as a prefix) OR a close spelling
 * (pg_trgm word_similarity over title and category), in the caller's region and audiences, live
 * listings only. Ranked by `rankLibraryMatches`: relevance, then area, then points price.
 */
export async function searchLibrary(
  pool: Pool,
  input: {
    q: string;
    region: "AU" | "ID";
    audiences: readonly Audience[];
    district: string | undefined;
    limit: number;
  },
): Promise<LibraryMatch[]> {
  const words = queryWords(input.q);
  if (words.length === 0) return [];
  const text = words.join(" ");
  const { rows } = await pool.query<Raw>(
    `WITH q AS (
       SELECT to_tsquery('simple', $1) AS loose, plainto_tsquery('simple', $2) AS tight, $2::text AS text
     ), l AS (
       SELECT l.*, to_tsvector('simple', l.title || ' ' || l.description) AS doc,
              lower(l.title || ' ' || l.category) AS words
         FROM store.listings l
        WHERE l.lifecycle_state = 'active' AND l.expires_at > now()
          AND l.region = $3 AND l.audience = ANY($4::text[])
     )
     SELECT l.id, l.title, l.merchant_name, l.category, l.image_url, l.currency,
            l.face_value_minor::text,
            greatest(coalesce((SELECT points FROM platform.listing_points lp WHERE lp.listing_id = l.id),
                              l.price_in_points), l.min_price_points)::text AS points,
            ts_rank(l.doc, q.loose)::float8 AS fts,
            public.word_similarity(q.text, l.words)::float8 AS trgm,
            public.word_similarity(q.text, lower(l.category))::float8 AS category_sim,
            (l.doc @@ q.tight) AS all_words,
            ($5::text IS NOT NULL AND EXISTS (
              SELECT 1 FROM store.listing_location ll
                JOIN store.merchant_location ml ON ml.id = ll.location_id
               WHERE ll.listing_id = l.id AND lower(ml.district) = lower($5))) AS in_area
       FROM l, q
      WHERE l.doc @@ q.loose
         OR public.word_similarity(q.text, l.words) >= $6
         OR public.word_similarity(q.text, lower(l.category)) >= $6
      LIMIT 200`,
    [
      looseTsQuery(words),
      text,
      input.region,
      input.audiences,
      input.district ?? null,
      MIN_SPELLING,
    ],
  );
  const matches: LibraryMatch[] = rows.map((r) => {
    const { relevance, matchedBy } = relevanceOf({
      allWords: r.all_words,
      fts: r.fts,
      trgm: r.trgm,
      categorySim: r.category_sim,
    });
    return {
      listingId: r.id,
      title: r.title,
      merchantName: r.merchant_name,
      category: r.category,
      imageUrl: r.image_url,
      currency: r.currency,
      faceValueMinor: Number(r.face_value_minor) as LibraryMatch["faceValueMinor"],
      pricePoints: Number(r.points) as LibraryMatch["pricePoints"],
      inYourArea: r.in_area,
      relevance,
      matchedBy,
    };
  });
  return rankLibraryMatches(matches).slice(0, input.limit);
}
