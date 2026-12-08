import { describe, expect, it } from "vitest";
import { CHARGES, EXPORT_SCHEMA, MAX_CHECKPOINTS, MAX_PHOTOS, PROCEDURES, autoAxes, axesText, emptyReport, evacTime, newId, pdfFileName, sanitizeReport, scenarioText, sinceStart, statusOf, timeline, toExport } from "@/lib/evacuation/model";

describe("sanitizeReport", () => {
  it("refuse ce qui n'est pas un rapport", () => {
    expect(sanitizeReport(null)).toBeNull();
    expect(sanitizeReport("x")).toBeNull();
    expect(sanitizeReport({ id: "pas-un-uuid" })).toBeNull();
  });
  it("laisse intact un rapport valide", () => {
    const r = emptyReport("Alice");
    expect(sanitizeReport(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
  it("borne les textes, les listes et rejette les types inattendus", () => {
    const r = sanitizeReport({
      id: newId().toUpperCase(), client: "x".repeat(5000), date: "21/10/2026", startedAt: "hier", procedures: ["oui", "peut-être", 3],
      checkpoints: Array.from({ length: 100 }, () => ({ id: newId(), label: 1 })),
      photos: [...Array.from({ length: 100 }, () => ({ id: newId() })), { id: "../../etc" }],
      axesExcluded: ["p1", "<script>", "c12", 4], __proto__: { admin: true },
    })!;
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.client).toHaveLength(200);
    expect(r.date).toBe("");
    expect(r.startedAt).toBeNull();
    expect(r.procedures).toHaveLength(PROCEDURES.length);
    expect(r.procedures.slice(0, 3)).toEqual(["oui", "", ""]);
    expect(r.charges).toHaveLength(CHARGES.length);
    expect(r.checkpoints).toHaveLength(MAX_CHECKPOINTS);
    expect(r.checkpoints[0].label).toBe("");
    expect(r.photos).toHaveLength(MAX_PHOTOS);
    expect(r.axesExcluded).toEqual(["p1", "c12"]);
    expect(Object.keys(r)).not.toContain("admin");
  });
});

describe("chronologie", () => {
  const base = () => {
    const r = emptyReport("Alice");
    r.startedAt = 1_800_000_000_000;
    return r;
  };
  it("temps écoulé depuis le départ", () => {
    expect(sinceStart(1000, 1000 + 207_000)).toBe("T+3 min 27 s");
    expect(sinceStart(null, 5)).toBe("");
  });
  it("le temps d'évacuation suit le repère clé, sinon l'arrêt, sinon la saisie manuelle", () => {
    const r = base();
    expect(evacTime(r)).toBe("");
    r.stoppedAt = r.startedAt! + 300_000;
    expect(evacTime(r)).toBe("5 min 00 s");
    r.checkpoints.find((c) => c.key)!.at = r.startedAt! + 234_000;
    expect(evacTime(r)).toBe("3 min 54 s");
    r.evacTimeManual = "4 min";
    expect(evacTime(r)).toBe("4 min");
  });
  it("déroulé dans l'ordre chronologique et statut", () => {
    const r = base();
    expect(statusOf(r)).toBe("EN_COURS");
    r.checkpoints[1].at = r.startedAt! + 20_000;
    r.checkpoints[0].at = r.startedAt! + 60_000;
    r.stoppedAt = r.startedAt! + 90_000;
    const t = timeline(r);
    expect(t.map((e) => e.at)).toEqual([...t.map((e) => e.at)].sort((a, b) => a - b));
    expect(t).toHaveLength(4);
    expect(statusOf(r)).toBe("TERMINE");
  });
});

describe("scénario et axes d'amélioration", () => {
  it("cases cochées puis précisions", () => {
    const r = emptyReport("");
    r.scenarioChoices = [true, false, true];
    r.scenario = "Fumée au 2e étage";
    expect(scenarioText(r)).toBe("Déclenchement DM · Simulation incendie\nFumée au 2e étage");
  });
  it("les réponses défavorables alimentent les axes, sauf celles écartées", () => {
    const r = emptyReport("");
    r.procedures[1] = "non";  // alarme non entendue
    r.procedures[11] = "oui"; // question inversée
    r.procedures[0] = "oui";  // favorable
    r.charges[2] = "non";
    expect(autoAxes(r).map((a) => a.key)).toEqual(["p1", "p11", "c2"]);
    r.axesExcluded = ["p11"];
    r.axes = "Refaire un exercice dans 6 mois";
    const text = axesText(r);
    expect(text.split("\n")).toHaveLength(3);
    expect(text).not.toContain("sans autorisation");
    expect(text.endsWith("Refaire un exercice dans 6 mois")).toBe(true);
  });
});

describe("export", () => {
  it("nom de fichier sans caractère dangereux", () => {
    expect(pdfFileName({ client: 'Mairie d\'Évry "../x"\r\n', date: "2026-10-21" })).toBe("Rapport-evacuation-Mairie-d-Evry-x-2026-10-21.pdf");
  });
  it("format d'échange stable", () => {
    const r = emptyReport("Alice");
    r.client = "ACME";
    r.startedAt = 1_800_000_000_000;
    r.stoppedAt = r.startedAt + 125_000;
    const e = toExport(r, { formateur: { id: "u1", nom: "Alice" }, photoUrl: (id) => `/p/${id}`, pdfUrl: "/pdf" });
    expect(e.schema).toBe(EXPORT_SCHEMA);
    expect(e.statut).toBe("TERMINE");
    expect(e.chronologie.tempsEvacuationSecondes).toBe(125);
    expect(e.procedures).toHaveLength(PROCEDURES.length);
    expect(e.chronologie.depart).toBe(new Date(r.startedAt).toISOString());
  });
});
