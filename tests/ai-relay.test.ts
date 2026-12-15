import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { relayUrl, signRelay, verifyRelay } from "../src/server/services/ai/relay";

describe("relais local vers le site en ligne", () => {
  const body = JSON.stringify({ system: "s", messages: [{ role: "user", content: "Bonjour" }], maxOutputTokens: 100 });
  const now = Date.now();

  it("accepte une demande signée avec le bon secret", () => {
    assert.equal(verifyRelay(body, String(now), signRelay(body, now, "secret"), "secret", now), true);
  });

  it("refuse un autre secret, un corps modifié ou une signature trop ancienne", () => {
    assert.equal(verifyRelay(body, String(now), signRelay(body, now, "autre"), "secret", now), false);
    assert.equal(verifyRelay(`${body} `, String(now), signRelay(body, now, "secret"), "secret", now), false);
    const old = now - 10 * 60_000;
    assert.equal(verifyRelay(body, String(old), signRelay(body, old, "secret"), "secret", now), false);
    assert.equal(verifyRelay(body, null, null, "secret", now), false);
  });

  it("ne sert qu'en développement local", () => {
    assert.equal(relayUrl({ NODE_ENV: "development", AI_RELAY_URL: "https://www.btm.yt/" }), "https://www.btm.yt");
    assert.equal(relayUrl({ NODE_ENV: "production", AI_RELAY_URL: "https://www.btm.yt" }), null);
    assert.equal(relayUrl({ NODE_ENV: "development" }), null);
  });
});

describe("relais : fichier joint", () => {
  // Essai du 2026-12-15 : le relais jetait le PDF joint, Tamilya ne voyait que son nom en local.
  it("garde la photo ou le PDF joint, et refuse un faux fichier", async () => {
    const { relayBodySchema } = await import("../src/server/controllers/ai/relay.controller");
    const base = { system: "s", maxOutputTokens: 100 };
    const pdf = { name: "CV.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") };
    const ok = relayBodySchema.safeParse({ ...base, messages: [{ role: "user", content: "refais ce cv", attachment: pdf }] });
    assert.ok(ok.success);
    assert.deepEqual(ok.data.messages[0].attachment, pdf);
    assert.equal(relayBodySchema.safeParse({ ...base, messages: [{ role: "user", content: "x", attachment: { ...pdf, mimeType: "text/html" } }] }).success, false);
    assert.equal(relayBodySchema.safeParse({ ...base, messages: [{ role: "user", content: "x", attachment: { ...pdf, data: "<script>" } }] }).success, false);
    const two = [{ role: "user", content: "a", attachment: pdf }, { role: "user", content: "b", attachment: pdf }];
    assert.equal(relayBodySchema.safeParse({ ...base, messages: two }).success, false);
  });
});

describe("relais local : PDF joint lu sur le poste", () => {
  // Essai du 2026-12-15 : en local, Tamilya ne voyait que le nom du PDF, le relais en ligne jetant le fichier.
  it("met le texte du PDF dans le message, et laisse une photo telle quelle", async () => {
    const { withPdfText } = await import("../src/server/services/ai/relay");
    const { pdfText } = await import("../src/server/services/ai/pdf-text");
    const { buildCvPdf } = await import("../src/lib/cv/pdf");
    const { parseCv } = await import("../src/lib/cv/model");
    const bytes = await buildCvPdf(parseCv("titre: Vendeur\n## Expériences\n- Vendeur | Boutique Kawéni | 2021 – 2023\n  - Conseil des clients")!, {
      firstName: "Ali",
      lastName: "Madi",
      phone: "",
      email: "",
      city: "Mamoudzou",
    });
    const pdf = { name: "CV vendeur.pdf", mimeType: "application/pdf", data: Buffer.from(bytes).toString("base64") };
    const text = await pdfText(pdf.data);
    assert.match(text ?? "", /Boutique Kawéni/);
    const photo = { name: "modele.png", mimeType: "image/png", data: "iVBORw0KGgo=" };
    const [withPdf, withPhoto] = await withPdfText([
      { role: "user", content: "refais ce cv pour être boulangère", attachment: pdf },
      { role: "user", content: "comme ce modèle", attachment: photo },
    ]);
    assert.equal(withPdf.attachment, undefined);
    assert.match(withPdf.content, /^\[Contenu du fichier joint « CV vendeur\.pdf » :\][\s\S]*Boutique Kawéni[\s\S]*refais ce cv pour être boulangère$/);
    assert.deepEqual(withPhoto.attachment, photo);
    const [unreadable] = await withPdfText([{ role: "user", content: "x", attachment: pdf }], async () => null);
    assert.match(unreadable.content, /n'a pas pu être lu/);
  });
});
