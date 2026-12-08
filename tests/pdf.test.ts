import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { emptyReport, newId } from "@/lib/evacuation/model";
import { buildReportPdf } from "@/lib/evacuation/pdf";

// plus petit JPEG valide (1×1 px)
const JPEG = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64"));

describe("buildReportPdf", () => {
  it("rapport vide : les 4 pages du modèle", async () => {
    const pdf = await buildReportPdf(emptyReport(""));
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(4);
  });
  it("texte hors police, déroulé long et photo illisible : aucun plantage, pages annexes ajoutées", async () => {
    const r = emptyReport("Zoé 😀 Ωmega");
    r.client = "Société Générale — « Tour » 你好";
    r.scenario = "mot".repeat(900) + "\n\tligne\r\nsuivante";
    r.startedAt = 1_800_000_000_000;
    r.checkpoints = Array.from({ length: 30 }, (_, i) => ({ id: newId(), label: `Repère ${i}`, note: "note ".repeat(40), at: r.startedAt! + i * 1000 }));
    r.stoppedAt = r.startedAt + 60_000;
    r.procedures = r.procedures.map(() => "non");
    r.charges = r.charges.map(() => "sp");
    const photos = [
      { bytes: JPEG, caption: "Sortie nord", takenAt: r.startedAt },
      { bytes: new Uint8Array([0xff, 0xd8, 1, 2, 3]), caption: "corrompue", takenAt: r.startedAt },
    ];
    const doc = await PDFDocument.load(await buildReportPdf(r, photos));
    expect(doc.getPageCount()).toBeGreaterThan(4);
  });
});
