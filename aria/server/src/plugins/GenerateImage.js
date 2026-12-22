// src/plugins/GenerateImage.js
// Standalone image generation plugin using live NVIDIA NIM FLUX endpoints

import fs from 'fs';
import path from 'path';
import Logger from '../utils/Logger.js';
import { getNvidiaApiKey } from '../layers/OutputLayer.js';


export default {
    name: 'generate_image',
    description: 'Generates a standalone image or diagram from a detailed text prompt. Params: { prompt: string }',
    schema: {
        prompt: { type: 'string', required: true, description: 'The description of the image/diagram to generate' }
    },
    async execute({ prompt, signal }, workspaceDir) {
        const ws = workspaceDir || process.cwd();

        const apiKey = getNvidiaApiKey(ws);
        if (!apiKey) {
            return `x No NVIDIA API key found in .env. Please configure image="nvapi-..." or NVIDIA_API_KEY first.`;
        }

        // Use user's raw prompt directly (prompt enhancer disabled)
        let descriptivePrompt = prompt;

        // Ensure prompt length is within the 800-character limit of the NVIDIA API (specifically for FLUX.2-klein-4b)
        if (descriptivePrompt.length > 790) {
            descriptivePrompt = descriptivePrompt.slice(0, 790).trim();
            const lastSpace = descriptivePrompt.lastIndexOf(' ');
            if (lastSpace > 700) {
                descriptivePrompt = descriptivePrompt.slice(0, lastSpace).trim();
            }
        }

        let payload = {
            "prompt": descriptivePrompt,
            "height": 1024,
            "width": 1024
        };

        const modelsToTry = [
            { name: 'FLUX.3-image-klein', url: "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux-3-image-klein", steps: 4 },
            { name: 'FLUX.2-klein-4b', url: "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b", steps: 4 }
        ];

        let b64 = '';
        let finalPromptUsed = descriptivePrompt;
        let usedModelName = '';
        let sawFiltered = false;
        const attemptErrors = [];

        for (const model of modelsToTry) {
            const prompts = [descriptivePrompt];
            if (prompt !== descriptivePrompt) prompts.push(prompt);

            for (let i = 0; i < prompts.length; i++) {
                const candidatePrompt = prompts[i];
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 60000);
                const onAbort = () => controller.abort();
                if (signal) {
                    if (signal.aborted) controller.abort();
                    else signal.addEventListener('abort', onAbort, { once: true });
                }

                try {
                    Logger.stage('GenerateImage', `Requesting image generation using ${model.name} (attempt ${i + 1})...`);
                    payload.prompt = candidatePrompt;
                    payload.steps = model.steps;

                    const res = await fetch(model.url, {
                        method: 'POST',
                        headers: {
                            "Authorization": `Bearer ${apiKey}`,
                            "Accept": "application/json",
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(payload),
                        signal: controller.signal
                    });

                    if (!res.ok) {
                        const errBody = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 140);
                        attemptErrors.push(`${model.name}: HTTP ${res.status}${errBody ? ` (${errBody})` : ''}`);
                        Logger.warn(`[GenerateImage] ${model.name} failed with status ${res.status}. Trying next fallback...`);
                        break; // move to next model
                    }

                    const data = await res.json();
                    const artifact = data.artifacts?.[0];
                    const imgB64 = artifact?.base64 || data.data?.[0]?.b64_json;
                    if (!imgB64) {
                        attemptErrors.push(`${model.name}: missing base64 image data (${Object.keys(data).join(', ')})`);
                        break;
                    }

                    const buf = Buffer.from(imgB64, 'base64');
                    const wasFiltered = artifact?.finishReason === 'CONTENT_FILTERED' || buf.length === 6428;
                    if (wasFiltered) {
                        sawFiltered = true;
                        attemptErrors.push(`${model.name}: CONTENT_FILTERED`);
                        Logger.warn(`[GenerateImage] ${model.name} returned CONTENT_FILTERED.${i + 1 < prompts.length ? ' Retrying with original prompt...' : ' Trying next fallback...'}`);
                        continue;
                    }

                    b64 = imgB64;
                    usedModelName = model.name;
                    finalPromptUsed = candidatePrompt;
                    break;
                } catch (err) {
                    if (signal?.aborted) {
                        return 'x Image generation cancelled.';
                    }
                    attemptErrors.push(`${model.name}: ${err.message}`);
                    Logger.warn(`[GenerateImage] Error calling ${model.name}: ${err.message}. Trying next fallback...`);
                    break;
                } finally {
                    clearTimeout(timeoutId);
                    if (signal) signal.removeEventListener('abort', onAbort);
                }
            }
            if (b64) break;
        }

        if (!b64) {
            if (sawFiltered) {
                return `x NVIDIA API returned CONTENT_FILTERED across ${modelsToTry.map(m => m.name).join(' & ')}. (Even harmless test prompts currently return CONTENT_FILTERED, indicating an upstream NVIDIA hosted content-safety screening outage.)`;
            }
            const detail = attemptErrors.length ? attemptErrors.join(' | ') : 'Fetch error';
            return `x NVIDIA API generation failed: ${detail}`;
        }

        try {
            // Ensure images folder exists in workspace
            const imagesDir = path.join(ws, 'images');
            if (!fs.existsSync(imagesDir)) {
                fs.mkdirSync(imagesDir, { recursive: true });
            }

            // Generate a descriptive, clean filename from the prompt
            const slug = prompt
                .toLowerCase()
                .replace(/[^a-z0-9\s-]/g, '') // remove special characters
                .trim()
                .replace(/\s+/g, '_') // replace spaces/hyphens with underscores
                .slice(0, 40) // limit length
                .replace(/_+$/, ''); // remove trailing underscores
            
            const baseName = slug || 'generated_image';
            let filename = `${baseName}.png`;
            let counter = 1;
            while (fs.existsSync(path.join(imagesDir, filename))) {
                filename = `${baseName}_${counter}.png`;
                counter++;
            }
            const filepath = path.join(imagesDir, filename);
            fs.writeFileSync(filepath, Buffer.from(b64, 'base64'));

            const usedModelInfo = `${usedModelName} (steps: ${payload.steps}, 1024x1024)`;
            return `* Image successfully generated!\n- **Model Used**: ${usedModelInfo}\n- **Saved to**: \`images/${filename}\`\n- **Original Prompt**: "${prompt}"\n- **Enriched Prompt used**: "${finalPromptUsed}"`;
        } catch (err) {
            return `x Failed to process generated image: ${err.message}`;
        }
    }
};

