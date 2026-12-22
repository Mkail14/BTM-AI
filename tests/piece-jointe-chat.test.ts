import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHAT_ATTACHMENT_MAX_BYTES, CHAT_ATTACHMENTS_MAX_TOTAL_BYTES, type SentFile, withAttachmentLabel, withSentFile } from "@/lib/chat/attachment";
import { chatRequestSchema } from "@/lib/chat/validation";

const pdf = { name: "facture.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF-1.7").toString("base64") };

describe("photos ou documents joints à une question", () => {
  it("accepte une photo ou un PDF avec la question", () => {
    assert.equal(chatRequestSchema.safeParse({ message: "C'est quoi ce papier ?", attachments: [pdf] }).success, true);
    assert.equal(chatRequestSchema.safeParse({ message: "Et ça ?", attachments: [{ ...pdf, mimeType: "image/jpeg" }] }).success, true);
  });

  // 2026-12-22 : un CV et la photo du modèle à copier ne partaient pas ensemble.
  it("accepte un CV et un modèle envoyés ensemble, 5 fichiers au plus (plus l'image de page de chaque PDF)", () => {
    const cvAndModel = [{ ...pdf, name: "CV.pdf" }, { ...pdf, name: "modele.jpg", mimeType: "image/jpeg" }];
    assert.equal(chatRequestSchema.safeParse({ message: "Refais mon CV comme ce modèle", attachments: cvAndModel }).success, true);
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: Array(11).fill(pdf) }).success, false);
  });

  it("refuse un autre format, un contenu abîmé ou trop lourd", () => {
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: [{ ...pdf, mimeType: "application/zip" }] }).success, false);
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: [{ ...pdf, data: "pas du base64 !" }] }).success, false);
    const heavy = "A".repeat(Math.ceil(CHAT_ATTACHMENT_MAX_BYTES / 3) * 4 + 4);
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: [{ ...pdf, data: heavy }] }).success, false);
    // Deux fichiers de 3,5 Mo : chacun passe, ensemble ils dépassent 6 Mo.
    const big = { ...pdf, data: "A".repeat(Math.ceil((3.5 * 1024 * 1024) / 3) * 4) };
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: [big] }).success, true);
    assert.equal(chatRequestSchema.safeParse({ message: "?", attachments: [big, big] }).success, false);
  });

  it("garde le nom des fichiers dans la conversation, pas leur contenu", () => {
    assert.equal(withAttachmentLabel("Résume-le", ["facture.pdf"]), "📎 facture.pdf\nRésume-le");
    assert.equal(withAttachmentLabel("Copie le modèle", ["CV.pdf", "modele.jpg"]), "📎 CV.pdf\n📎 modele.jpg\nCopie le modèle");
    assert.equal(withAttachmentLabel("Bonjour", undefined), "Bonjour");
    assert.equal(withAttachmentLabel("Bonjour", []), "Bonjour");
  });

  it("dans la barre : plusieurs vignettes, mais pas au-delà des limites", () => {
    const file = (name: string, bytes = 9): SentFile => ({ name, attachment: { ...pdf, name, data: "A".repeat(Math.ceil(bytes / 3) * 4) }, unreadable: null });
    const two = withSentFile(withSentFile([], file("CV.pdf")), file("modele.jpg"));
    assert.deepEqual(two.map((one) => one.name), ["CV.pdf", "modele.jpg"]);
    const heavy = withSentFile([file("a.pdf", 4 * 1024 * 1024)], file("b.pdf", CHAT_ATTACHMENTS_MAX_TOTAL_BYTES - 1024 * 1024));
    assert.equal(heavy[1].attachment, null);
    assert.match(heavy[1].unreadable ?? "", /6 Mo en tout/);
    const five = Array.from({ length: 5 }, (_, i) => file(`${i}.pdf`));
    assert.equal(withSentFile(five, file("6.pdf")).length, 5);
  });
});
