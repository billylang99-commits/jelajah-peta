import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface GroundedReviewSnippet {
  text?: string;
  uri?: string;
  author?: string;
}

interface GroundedPlace {
  name?: string;
  url: string;
  reviewSnippets?: GroundedReviewSnippet[];
}

function normalizeReviewSnippets(raw: unknown): GroundedReviewSnippet[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const parsed: GroundedReviewSnippet[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      parsed.push({ text: item.trim() });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const text =
        typeof obj.text === 'string'
          ? obj.text
          : typeof obj.snippet === 'string'
            ? obj.snippet
            : typeof obj.review === 'string'
              ? obj.review
              : undefined;
      const uri =
        typeof obj.uri === 'string'
          ? obj.uri
          : typeof obj.url === 'string'
            ? obj.url
            : typeof obj.google_maps_uri === 'string'
              ? obj.google_maps_uri
              : undefined;
      const author = typeof obj.author === 'string' ? obj.author : undefined;
      if (text || uri) {
        parsed.push({ text, uri, author });
      }
    }
  }
  return parsed.length > 0 ? parsed : undefined;
}

app.post('/api/maps-grounding', async (req, res) => {
  try {
    const { query, latitude, longitude, areaLabel } = req.body as {
      query?: string;
      latitude?: number;
      longitude?: number;
      areaLabel?: string;
    };

    const trimmedQuery = typeof query === 'string' ? query.trim() : '';
    if (!trimmedQuery) {
      return res.status(400).json({ error: 'Pertanyaan tidak boleh kosong.' });
    }
    if (trimmedQuery.length > 600) {
      return res.status(400).json({ error: 'Pertanyaan terlalu panjang (maksimal 600 karakter).' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Layanan Tanya Peta belum memiliki kunci API Gemini. Periksa pengaturan Secrets Anda.',
      });
    }

    const hasCoords =
      typeof latitude === 'number' &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      typeof longitude === 'number' &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180;

    const mapsTool = hasCoords
      ? {
          type: 'google_maps' as const,
          latitude,
          longitude,
        }
      : {
          type: 'google_maps' as const,
        };

    const contextHint = areaLabel
      ? `Area peta yang sedang dilihat pengguna adalah sekitar ${areaLabel}.`
      : hasCoords
        ? `Koordinat pusat peta saat ini berada di (${latitude.toFixed(4)}, ${longitude.toFixed(4)}).`
        : '';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: trimmedQuery,
      system_instruction:
        'Kamu adalah pemandu lokasi lokal yang ramah, ringkas, dan akurat berbahasa Indonesia. ' +
        'Gunakan data Google Maps terkini untuk menjawab pertanyaan seputar tempat, kuliner, wisata, fasilitas, atau area di sekitar lokasi pengguna. ' +
        'Sebutkan nama tempat, keunggulan singkat, kisaran suasana/rating jika tersedia dari hasil Google Maps, dan jangan pernah mengarang tempat yang tidak ada di hasil Google Maps. ' +
        contextHint,
      tools: [mapsTool],
      store: false,
    });

    const placesByUrl = new Map<string, GroundedPlace>();

    for (const step of interaction.steps ?? []) {
      const typedStep = step as Record<string, unknown>;
      if (typedStep.type === 'google_maps_result') {
        const results = Array.isArray(typedStep.result) ? typedStep.result : [];
        for (const resItem of results) {
          const itemObj = resItem as Record<string, unknown>;
          const placesList = Array.isArray(itemObj.places) ? itemObj.places : [];
          for (const rawPlace of placesList) {
            const p = rawPlace as Record<string, unknown>;
            const url = typeof p.url === 'string' ? p.url : undefined;
            if (url) {
              placesByUrl.set(url, {
                name: typeof p.name === 'string' ? p.name : undefined,
                url,
                reviewSnippets: normalizeReviewSnippets(p.review_snippets),
              });
            }
          }
        }
      } else if (typedStep.type === 'model_output') {
        const contentBlocks = Array.isArray(typedStep.content) ? typedStep.content : [];
        for (const block of contentBlocks) {
          const b = block as Record<string, unknown>;
          if (b.type === 'text' && Array.isArray(b.annotations)) {
            for (const rawAnn of b.annotations) {
              const ann = rawAnn as Record<string, unknown>;
              if (
                ann.type === 'place_citation' &&
                typeof ann.url === 'string' &&
                !placesByUrl.has(ann.url)
              ) {
                placesByUrl.set(ann.url, {
                  name: typeof ann.name === 'string' ? ann.name : undefined,
                  url: ann.url,
                  reviewSnippets: normalizeReviewSnippets(ann.review_snippets),
                });
              } else if (
                ann.type === 'url_citation' &&
                typeof ann.url === 'string' &&
                !placesByUrl.has(ann.url)
              ) {
                placesByUrl.set(ann.url, {
                  name: typeof ann.title === 'string' ? ann.title : undefined,
                  url: ann.url,
                });
              }
            }
          }
        }
      }
    }

    return res.json({
      answer: interaction.output_text ?? 'Tidak ada jawaban yang ditemukan untuk area ini.',
      places: Array.from(placesByUrl.values()),
    });
  } catch (err: unknown) {
    console.error('Maps Grounding error:', err);
    const message = err instanceof Error ? err.message : 'Gagal menghubungi layanan Tanya Peta.';
    const status =
      message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
        ? 429
        : message.includes('403') || message.includes('PERMISSION_DENIED')
          ? 403
          : 500;
    return res.status(status).json({
      error:
        status === 429
          ? 'Batas permintaan sementara tercapai. Silakan coba lagi sebentar lagi.'
          : 'Gagal mengambil rekomendasi dari Google Maps. Silakan coba lagi.',
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
