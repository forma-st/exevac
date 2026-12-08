/* Vérification de bout en bout de l'API, contre un serveur lancé en ACCÈS LIBRE (REQUIRE_LOGIN absent) :
     npm run build && npm start        puis        node scripts/smoke.mjs [http://localhost:3000]
   Crée un rapport de test, le relit (JSON, PDF, photo), vérifie les refus attendus, puis le supprime. */
import { randomUUID } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
let failed = 0;
const ok = (name, cond, detail = "") => { console.log(`${cond ? "ok  " : "ÉCHEC"} ${name}${cond ? "" : ` — ${detail}`}`); if (!cond) failed++; };
const call = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init, headers: { Origin: ORIGIN, ...init.headers } });
const post = (path, body, headers = {}) => call(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const photoForm = (id, bytes) => { const f = new FormData(); f.set("id", id); f.set("file", new Blob([bytes], { type: "image/jpeg" }), "p.jpg"); return f; };

const id = randomUUID(), photoId = randomUUID(), other = randomUUID(), now = Date.now();
const report = { id, client: "TEST automatique", date: "2026-01-15", author: "Robot", startedAt: now - 240_000, stoppedAt: now, updatedAt: now, procedures: ["oui", "non"], photos: [{ id: photoId, caption: "Sortie", takenAt: now }] };

let r = await call("/api/evacuation/session");
ok("session (accès libre)", r.status === 200, `statut ${r.status} : le serveur est-il en accès libre ?`);

r = await post("/api/evacuation/reports", report);
const sent = await r.json();
ok("transfert d'un rapport", r.status === 200 && sent.missingPhotos?.[0] === photoId, JSON.stringify(sent));
ok("refus : autre origine (CSRF)", (await post("/api/evacuation/reports", report, { Origin: "https://exemple.invalid" })).status === 403);
ok("refus : origine illisible", (await post("/api/evacuation/reports", report, { Origin: "null" })).status === 403);
ok("refus : rapport trop volumineux", (await post("/api/evacuation/reports", { ...report, scenario: "x".repeat(300_000) })).status === 413);
ok("refus : JSON illisible", (await post("/api/evacuation/reports", "{oups")).status === 400);
ok("refus : identifiant invalide", (await post("/api/evacuation/reports", { ...report, id: "../x" })).status === 400);

ok("refus : photo qui n'est pas un JPEG", (await call(`/api/evacuation/reports/${id}/photos`, { method: "POST", body: photoForm(photoId, Buffer.from("<svg onload=alert(1)>")) })).status === 400);
ok("refus : photo absente du rapport", (await call(`/api/evacuation/reports/${id}/photos`, { method: "POST", body: photoForm(randomUUID(), JPEG) })).status === 409);
ok("envoi d'une photo", (await call(`/api/evacuation/reports/${id}/photos`, { method: "POST", body: photoForm(photoId, JPEG) })).status === 200);
// un second rapport ne peut pas s'approprier une photo existante
await post("/api/evacuation/reports", { ...report, id: other });
ok("refus : identifiant de photo d'un autre rapport", (await call(`/api/evacuation/reports/${other}/photos`, { method: "POST", body: photoForm(photoId, JPEG) })).status === 409);

r = await call(`/api/evacuation/reports/${id}`);
const exp = await r.json();
ok("export JSON", exp.schema === "formast.rapport-evacuation/v1" && exp.chronologie?.tempsEvacuationSecondes === 240 && exp.photos?.length === 1, JSON.stringify(exp).slice(0, 200));
ok("axes relevés automatiquement", exp.axesAmeliorationReleves?.length === 1);
r = await call(`/api/evacuation/reports/${id}/pdf`);
ok("PDF", r.status === 200 && Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString() === "%PDF-" && /attachment; filename="Rapport-evacuation-TEST-automatique-2026-01-15\.pdf"/.test(r.headers.get("content-disposition") ?? ""));
r = await call(`/api/evacuation/reports/${id}/photos/${photoId}`);
ok("photo relue", r.status === 200 && r.headers.get("content-type") === "image/jpeg" && r.headers.get("x-content-type-options") === "nosniff");
r = await call(`/api/evacuation/reports?since=${new Date(now - 60_000).toISOString()}`);
const list = (await r.json()).reports ?? [];
ok("liste depuis une date (ordre croissant)", list.some((x) => x.id === id) && list.every((x, i) => i === 0 || x.updatedAt >= list[i - 1].updatedAt));
ok("rapport inconnu : 404", (await call(`/api/evacuation/reports/${randomUUID()}`)).status === 404);

r = await call("/evacuation");
const csp = r.headers.get("content-security-policy") ?? "";
ok("en-têtes de sécurité", csp.includes("default-src 'self'") && r.headers.get("x-robots-tag")?.includes("noindex") && r.headers.get("x-frame-options") === "SAMEORIGIN");

for (const x of [id, other]) ok(`suppression ${x === id ? "du rapport" : "du second rapport"}`, (await call(`/api/evacuation/reports/${x}`, { method: "DELETE" })).status === 200);
ok("rapport supprimé : 404", (await call(`/api/evacuation/reports/${id}`)).status === 404);
ok("photo supprimée avec le rapport", (await call(`/api/evacuation/reports/${id}/photos/${photoId}`)).status === 404);

console.log(failed ? `\n${failed} vérification(s) en échec` : "\nTout est conforme.");
process.exit(failed ? 1 : 0);
