import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { DEFAULT_PERSONALITY } from "@/lib/ai/personalities";
import { liveToolDeclarations } from "../src/server/services/voice-live/tools";

// 2026-12-02 : à l'écrit, Tamilya disait s'il y avait de l'eau ; au vocal, jamais (le planning n'était pas lu).
describe("eau courante au vocal", () => {
  const water = { place: "Koungou", summary: "Carte de l'eau (planning officiel de la SMAE) :\n- Koungou (secteur 3) : eau jusqu'à 18h" };

  it("vocal classique : le planning est donné, sans carte", () => {
    const spoken = buildSystemPrompt(DEFAULT_PERSONALITY, { water, voice: true });
    assert.ok(spoken.includes("Koungou (secteur 3) : eau jusqu'à 18h"));
    assert.ok(spoken.includes("Tu lui parles à voix haute"));
    assert.ok(!spoken.includes("```carte-eau"));
    // À l'écrit, rien ne change : la carte reste.
    assert.ok(buildSystemPrompt(DEFAULT_PERSONALITY, { water }).includes("```carte-eau\nKoungou"));
  });

  it("vocal en direct : le bouton eau_courante, seulement si le compte a l'eau", () => {
    const names = (access: { water?: boolean }) => liveToolDeclarations({ food: false, barge: false, ...access }).map((d) => d.name);
    assert.ok(names({ water: true }).includes("eau_courante"));
    assert.ok(!names({}).includes("eau_courante"));
  });
});
