import { describe, expect, it } from "vitest";
import { parseEmails } from "@/lib/mailer";
import { base32Decode, base32Encode, decrypt, encrypt, newRecoveryCodes, newTotpSecret, passwordProblem, totpCode, useRecoveryCode, verifyTotp } from "@/lib/security";

describe("adresses e-mail", () => {
  it("ne garde que les adresses valides, sans doublon", () => {
    expect(parseEmails("A@x.fr; a@x.fr, b@y.com\nc@z")).toEqual(["a@x.fr", "b@y.com"]);
  });
  it("refuse les tentatives d'injection d'en-têtes ou de destinataires cachés", () => {
    expect(parseEmails('"x"<evil@a.fr>')).toEqual([]);
    expect(parseEmails("a@x.fr\r\nBcc:evil@a.fr")).toEqual(["a@x.fr"]);
    expect(parseEmails("a@x.fr(comment)@b.fr")).toEqual([]);
  });
});

describe("double authentification", () => {
  it("vecteur de test RFC 6238 (SHA-1)", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    expect(totpCode(secret, Math.floor(59 / 30))).toBe("287082");
  });
  it("accepte le code courant, refuse le rejeu et les codes mal formés", () => {
    const secret = newTotpSecret();
    const step = Math.floor(Date.now() / 30_000);
    expect(verifyTotp(secret, totpCode(secret, step))).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step), step)).toBeNull();
    expect(verifyTotp(secret, "12345")).toBeNull();
    expect(verifyTotp(secret, "abcdef")).toBeNull();
  });
  it("un code de secours ne sert qu'une fois", () => {
    const { codes, stored } = newRecoveryCodes(3);
    const rest = useRecoveryCode(stored, codes[0].toUpperCase())!;
    expect(JSON.parse(rest)).toHaveLength(2);
    expect(useRecoveryCode(rest, codes[0])).toBeNull();
  });
});

describe("secrets et mots de passe", () => {
  it("chiffrement aller-retour, altération détectée", () => {
    const blob = encrypt("JBSWY3DPEHPK3PXP");
    expect(decrypt(blob)).toBe("JBSWY3DPEHPK3PXP");
    const [iv, tag, data] = blob.split(".");
    expect(() => decrypt([iv, tag, data.slice(0, -2) + (data.endsWith("AA") ? "BB" : "AA")].join("."))).toThrow();
  });
  it("règles de mot de passe", () => {
    expect(passwordProblem("court")).toMatch(/au moins/);
    expect(passwordProblem("aaaaaaaaaaaa")).toMatch(/simple/);
    expect(passwordProblem("jean.dupont-2026", "jean.dupont@x.fr")).toMatch(/identifiant/);
    expect(passwordProblem("Tr0mpette-verte!")).toBeNull();
  });
});
