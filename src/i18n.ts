import { nl } from "./nl";

export type Lang = "nl" | "en";
/** Texts are written in English in the code; nl.ts holds the Dutch. {name} is filled in from `vars`. */
export type T = (text: string, vars?: Record<string, string | number>) => string;

const make =
  (lang: Lang): T =>
  (text, vars) => {
    const s = lang === "nl" ? (nl[text] ?? text) : text;
    return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")) : s;
  };
const both = { nl: make("nl"), en: make("en") };
export const translator = (lang: Lang) => both[lang];
