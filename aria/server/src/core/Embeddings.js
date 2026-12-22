// src/core/Embeddings.js
// Generates vector embeddings via NVIDIA NIM API (using all enabled embed models)
// with optional local Ollama fallback and cosine similarity math.

import { getNvidiaApiKey } from '../layers/OutputLayer.js';

const NVIDIA_EMBED_URL = 'https://integrate.api.nvidia.com/v1/embeddings';
const OLLAMA_EMBED_URL = 'http://127.0.0.1:11434/api/embeddings';

const DEFAULT_NVIDIA_EMBED_MODELS = [
    'nvidia/nemotron-3.5-embed-1b',
    'nvidia/llama-3.2-nv-embedqa-1b-v1',
    'nvidia/nemotron-3.5-embed-8b',
    'nvidia/embed-qa-4',
    'nvidia/nv-embedqa-mistral-7b-v2',
    'snowflake/arctic-embed-l',
];

export async function getEmbedding(text, model = null) {
    if (!text || typeof text !== 'string') return null;

    const nvKey = getNvidiaApiKey();
    if (nvKey) {
        const candidates = model
            ? [model, ...DEFAULT_NVIDIA_EMBED_MODELS.filter(m => m !== model)]
            : DEFAULT_NVIDIA_EMBED_MODELS;

        for (const m of candidates) {
            try {
                const res = await fetch(NVIDIA_EMBED_URL, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${nvKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        model: m,
                        input: [text.slice(0, 4000)],
                        input_type: 'query',
                    }),
                    signal: AbortSignal.timeout(10_000),
                });
                if (!res.ok) continue;
                const data = await res.json();
                const emb = data.data?.[0]?.embedding;
                if (Array.isArray(emb) && emb.length > 0) return emb;
            } catch {}
        }
    }

    // Fallback to local Ollama if no NVIDIA key or API unreachable
    try {
        const res = await fetch(OLLAMA_EMBED_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: model || 'nomic-embed-text', prompt: text }),
            signal: AbortSignal.timeout(3_000),
        });
        if (!res.ok) return null;
        const data = await res.json();
        return data.embedding || null;
    } catch {
        return null;
    }
}

/**
 * Calculates the cosine similarity between two vector arrays.
 * Returns a value between -1.0 and 1.0 (1.0 = identical).
 */
export function cosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}
