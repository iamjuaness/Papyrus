import { describe, expect, it } from "vitest";
import { pickVoice, splitSentences } from "./speech";

const say = (text: string) =>
  splitSentences(text, "es").map((s) => text.slice(s.start, s.end));

describe("splitSentences", () => {
  it("splits sentences and drops what has nothing to say", () => {
    expect(say("  Llegó tarde. ¿Por qué? ")).toEqual(["Llegó tarde.", "¿Por qué?"]);
    expect(say("* * *")).toEqual([]);
  });

  it("does not stop at an abbreviation", () => {
    expect(say("El Sr. García salió. Volvió.")).toEqual([
      "El Sr. García salió.",
      "Volvió.",
    ]);
  });

  it("cuts a very long sentence without losing words", () => {
    const text = `${"una palabra más, ".repeat(60)}fin.`;
    const parts = say(text);
    expect(parts.every((p) => p.length <= 280)).toBe(true);
    expect(parts.join(" ")).toBe(text);
  });

  it("accepts a language tag that is not valid", () => {
    expect(splitSentences("Hola.", "not a tag!")).toHaveLength(1);
  });
});

describe("pickVoice", () => {
  const voices = [
    { name: "David", lang: "en-US", default: true },
    { name: "Helena", lang: "es-ES" },
    { name: "Sabina", lang: "es-MX" },
  ];

  it("keeps the chosen voice, else matches the language of the book", () => {
    expect(pickVoice(voices, "es", "Sabina")?.name).toBe("Sabina");
    expect(pickVoice(voices, "es-MX", undefined)?.name).toBe("Sabina");
    expect(pickVoice(voices, "es", "Borrada")?.name).toBe("Helena");
    expect(pickVoice(voices, "fr", undefined)?.name).toBe("David");
  });
});
