import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTextForSpeech } from './speechText.js';

test('preserves natural pauses across headings, bullets, and line breaks', () => {
    const md = `### Open Windows\n- Google Chrome\n- Visual Studio Code\n\nYour name is Deep.`;
    const spoken = formatTextForSpeech(md);
    assert.equal(spoken, 'Open Windows. Google Chrome. Visual Studio Code. Your name is Deep.');
});

test('formats numbered lists with pauses instead of running words together', () => {
    const md = `Steps:\n1. Open Brave\n2. Search YouTube`;
    const spoken = formatTextForSpeech(md);
    assert.equal(spoken, 'Steps: 1, Open Brave. 2, Search YouTube.');
});

test('truncates on a sentence boundary when maxChars is set', () => {
    const longText = 'First sentence is clear. Second sentence gives details. Third sentence is very long and should be trimmed gracefully at a boundary.';
    const spoken = formatTextForSpeech(longText, { maxChars: 70 });
    assert.equal(spoken, 'First sentence is clear. Second sentence gives details.');
});

test('summarizes verbose 14-tab report to headline count and active tabs only', () => {
    const report = `You have **14 tabs open** across Chrome (1), Brave (13), including **1 private**.

**Chrome · Window: Aria — Workflow Dashboard - Google Chrome** (1 tab)
- **[Active]** Aria — Workflow Dashboard *(Private)*

**Brave · Window: TIX ID Web Design (Community) – Figma - Brave** (11 tabs)
- Woh Lamhe Woh Baatein • Video playing
- travel-website-4um7.onrender.com/components/destination-page.html
- **[Active]** TIX ID Web Design (Community) – Figma
- TIX ID Web Design (Community) - Desktop Design 💎

**Brave · Window: ChatGPT - Brave** (2 tabs)
- **[Active]** ChatGPT: Chat, Work, Create & Code with AI`;

    const spoken = formatTextForSpeech(report);
    assert.equal(
        spoken,
        'You have 14 tabs open across Chrome, Brave, including 1 private. Active tabs are Aria — Workflow Dashboard, TIX ID Web Design – Figma, and ChatGPT: Chat, Work, Create & Code with AI.'
    );
});
