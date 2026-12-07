import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { installVoice, synthesize, voiceInstalled } from "../library/api";
import { onPage, type FoliateView } from "./foliate";
import {
  localVoices,
  NATURAL,
  pickVoice,
  prefix as language,
  readSentences,
  type Sentence,
} from "./speech";

export type Sleep = "off" | "chapter" | "15" | "30" | "45" | "60";
export type VoiceState = "off" | "playing" | "paused";

/** Voice chosen for each language, and the last sentence heard of each book. */
const VOICES_KEY = "voice.byLanguage";
const placeKey = (book: number) => `voice.place.${book}`;
/** The last sentence heard, unless the reader has since moved on by hand. */
export const voicePlace = (book: number) => localStorage.getItem(placeKey(book));

function loadChosen(): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(VOICES_KEY) ?? "{}") ?? {}) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

/** The text layer of a PDF page is drawn after the page loads. */
async function drawn(docs: Document[]) {
  for (let i = 0; i < 40; i++) {
    if (docs.every((doc) => doc.querySelector(".endOfContent"))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function mark(sentence: Sentence | null, previous: Document | null) {
  previous?.defaultView?.CSS.highlights.delete("voice");
  const doc = sentence?.range.startContainer.ownerDocument;
  const page = doc?.defaultView;
  if (!sentence || !doc || !page) return null;
  if (!doc.getElementById("voice-style")) {
    const style = doc.createElement("style");
    style.id = "voice-style";
    style.textContent = "::highlight(voice) { background: rgb(242 200 17 / 40%); }";
    doc.head.append(style);
  }
  page.CSS.highlights.set("voice", new page.Highlight(sentence.range));
  return doc;
}

type Queued = Sentence & { doc: Document; key: () => string };

type Options = {
  book: number;
  /** PDF: pages are turned whole and have no places inside them. */
  fixed: boolean;
  view: RefObject<FoliateView | null>;
  rate: number;
  /** Called for each sentence: listening counts as reading. */
  onSentence: () => void;
  onProblem: (message: string) => void;
};

/**
 * Reads the book aloud with the voices of Windows, one sentence at a time, turning the
 * pages as it goes.
 */
export function useVoice(options: Options) {
  const [state, setState] = useState<VoiceState>("off");
  const [sleep, setSleep] = useState<Sleep>("off");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState("");
  const [natural, setNatural] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [spanish, setSpanish] = useState(false);
  /** Plays the natural voice; the sentence after the current one is made in advance. */
  const player = useRef<HTMLAudioElement | null>(null);
  const ahead = useRef(new Map<string, Promise<ArrayBuffer>>());
  const latest = useRef(options);
  const session = useRef({
    /** Grows on every stop or restart: callbacks of an older one do nothing. */
    run: 0,
    queue: [] as Queued[],
    index: 0,
    lang: "",
    marked: null as Document | null,
    chapter: undefined as string | undefined,
    sleep: "off" as Sleep,
    state: "off" as VoiceState,
    utterance: null as SpeechSynthesisUtterance | null,
  });
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    if (!("speechSynthesis" in globalThis)) return;
    const load = () => setVoices(localVoices());
    load();
    speechSynthesis.addEventListener("voiceschanged", load);
    return () => speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  useEffect(() => {
    voiceInstalled().then(
      (installed) => setNatural(installed === true),
      () => {},
    );
  }, []);

  const change = useCallback((next: VoiceState) => {
    session.current.state = next;
    setState(next);
  }, []);

  const silence = useCallback(() => {
    session.current.run++;
    globalThis.speechSynthesis?.cancel();
    const audio = player.current;
    if (audio) {
      audio.pause();
      URL.revokeObjectURL(audio.src);
      player.current = null;
    }
  }, []);

  const pause = useCallback(() => {
    if (session.current.state !== "playing") return;
    silence();
    change("paused");
  }, [change, silence]);

  const stop = useCallback(() => {
    const s = session.current;
    silence();
    s.queue = [];
    change("off");
  }, [change, silence]);

  /** Moving by hand: the voice waits, and its old place no longer counts. */
  const moved = useCallback(() => {
    pause();
    session.current.marked = mark(null, session.current.marked);
    localStorage.removeItem(placeKey(latest.current.book));
  }, [pause]);

  // Closing the book silences it.
  useEffect(() => stop, [stop]);

  /** The sentences of what is on screen. */
  const load = useCallback(async () => {
    const reader = latest.current.view.current;
    if (!reader) return [];
    const { fixed } = latest.current;
    const contents = reader.renderer.getContents();
    if (fixed) await drawn(contents.map((c) => c.doc));
    const queue: Queued[] = [];
    for (const { doc, index } of contents) {
      const metadata = [reader.book.metadata?.language].flat()[0];
      const lang = doc.documentElement.lang || metadata || navigator.language;
      session.current.lang = lang;
      setSpanish(language(lang) === "es");
      for (const sentence of readSentences(doc, lang)) {
        const position = queue.length;
        queue.push({
          ...sentence,
          doc,
          key: () =>
            fixed
              ? `${reader.lastLocation?.cfi}#${position}`
              : reader.getCFI(index, sentence.range),
        });
      }
    }
    return queue;
  }, []);

  /** Marks on the page where listening stopped. */
  const show = useCallback(async () => {
    const saved = voicePlace(latest.current.book);
    if (!saved) return;
    const sentence = (await load()).find((q) => q.key() === saved);
    if (sentence) session.current.marked = mark(sentence, session.current.marked);
  }, [load]);

  /** Moves to the next stretch of text. False at the end of the book. */
  const advance = useCallback(async () => {
    const reader = latest.current.view.current;
    if (!reader) return false;
    const before = reader.renderer.getContents()[0]?.doc;
    // A narrow window shows a PDF spread one side at a time: two turns may be needed.
    for (let turns = 0; turns < (latest.current.fixed ? 2 : 1); turns++) {
      await (latest.current.fixed ? reader.next() : reader.renderer.nextSection?.());
      if (reader.renderer.getContents()[0]?.doc !== before) return true;
    }
    return false;
  }, []);

  const again = useRef(async () => {});
  const speak = useCallback(async () => {
    silence();
    const run = session.current.run;
    const s = session.current;
    // Pictures and covers have no text: skip them, but not a whole scanned book.
    for (let empty = 0; s.index >= s.queue.length;) {
      const more = await advance();
      if (run !== s.run) return;
      if (!more) return stop();
      s.queue = await load();
      s.index = 0;
      if (run !== s.run) return;
      if (s.queue.length === 0 && ++empty >= 10) {
        stop();
        return latest.current.onProblem("No hay texto para leer en estas páginas.");
      }
    }
    const reader = latest.current.view.current;
    const sentence = s.queue[s.index];
    if (!reader) return;
    if (!latest.current.fixed) {
      await reader.renderer.scrollToAnchor?.(sentence.range);
      if (run !== s.run) return;
    }
    const chapter = reader.lastLocation?.tocItem?.href;
    if (s.sleep === "chapter") {
      if (s.chapter === undefined) s.chapter = chapter;
      else if (chapter !== s.chapter) {
        s.chapter = undefined;
        return change("paused");
      }
    }
    s.marked = mark(sentence, s.marked);
    localStorage.setItem(placeKey(latest.current.book), sentence.key());
    latest.current.onSentence();
    const next = () => {
      if (run !== s.run) return;
      s.index++;
      void again.current();
    };
    const fail = (reason: unknown) => {
      if (run !== s.run) return;
      change("paused");
      latest.current.onProblem(`La voz falló: ${String(reason)}`);
    };

    const picked = loadChosen()[language(s.lang)];
    if (picked === NATURAL && language(s.lang) === "es") {
      setVoice(NATURAL);
      const make = (text: string) => {
        const made = ahead.current.get(text) ?? synthesize(text);
        ahead.current.set(text, made);
        return made;
      };
      try {
        const sound = make(sentence.text);
        const following = s.queue[s.index + 1]?.text;
        for (const text of ahead.current.keys())
          if (text !== sentence.text && text !== following) ahead.current.delete(text);
        if (following) make(following).catch(() => {});
        const wav = await sound;
        if (run !== s.run) return;
        const audio = new Audio(
          URL.createObjectURL(new Blob([wav], { type: "audio/wav" })),
        );
        player.current = audio;
        // The pitch stays the same at any speed.
        audio.defaultPlaybackRate = audio.playbackRate = latest.current.rate;
        audio.onended = next;
        audio.onerror = () => fail("no se pudo reproducir");
        await audio.play();
      } catch (reason) {
        ahead.current.delete(sentence.text);
        fail(reason);
      }
      return;
    }

    const utterance = new SpeechSynthesisUtterance(sentence.text);
    const chosen = pickVoice(localVoices(), s.lang, picked);
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
      setVoice(chosen.name);
    }
    utterance.rate = latest.current.rate;
    utterance.onend = next;
    utterance.onerror = (event) => fail(event.error);
    // Chromium forgets the events of an utterance nothing refers to.
    s.utterance = utterance;
    globalThis.speechSynthesis.speak(utterance);
  }, [advance, change, load, silence, stop]);
  useEffect(() => {
    again.current = speak;
  }, [speak]);

  /**
   * Starts from `from`, from the sentence heard last if it is still on screen, or from
   * the top of the page.
   */
  const play = useCallback(
    async (from?: Range) => {
      const { view, fixed, book, onProblem } = latest.current;
      const reader = view.current;
      if (!reader) return;
      if (!("speechSynthesis" in globalThis) || localVoices().length === 0)
        return onProblem(
          "Windows no tiene voces instaladas. Añádelas en Configuración › Hora e idioma › Voz.",
        );
      silence();
      change("playing");
      const run = session.current.run;
      const queue = await load();
      if (run !== session.current.run) return;
      const page = reader.lastLocation;
      const saved = localStorage.getItem(placeKey(book));
      let index = from
        ? queue.findIndex(
            (q) =>
              q.doc === from.startContainer.ownerDocument &&
              q.range.compareBoundaryPoints(Range.START_TO_END, from) > 0,
          )
        : queue.findIndex(
            (q) => q.key() === saved && (fixed || (!!page && onPage(saved, page.cfi))),
          );
      if (index < 0) {
        const visible = page?.range;
        index = queue.findIndex(
          (q) =>
            fixed ||
            !visible ||
            q.range.compareBoundaryPoints(Range.START_TO_END, visible) > 0,
        );
      }
      session.current.queue = queue;
      session.current.index = index < 0 ? queue.length : index;
      session.current.chapter = undefined;
      void speak();
    },
    [change, load, silence, speak],
  );

  const toggle = useCallback(() => {
    // After a pause the page may have changed: `play` finds the right place again.
    if (session.current.state === "playing") pause();
    else void play();
  }, [pause, play]);

  /** Jumps one sentence back or forward. */
  const skip = useCallback(
    (step: 1 | -1) => {
      const s = session.current;
      if (s.queue.length === 0) return;
      s.index = Math.max(0, s.index + step);
      change("playing");
      void speak();
    },
    [change, speak],
  );

  const chooseVoice = useCallback(
    (name: string) => {
      const s = session.current;
      localStorage.setItem(
        VOICES_KEY,
        JSON.stringify({ ...loadChosen(), [language(s.lang)]: name }),
      );
      setVoice(name);
      if (s.state === "playing") void speak();
    },
    [speak],
  );

  /** Downloads the natural voice and starts using it. */
  const install = useCallback(async () => {
    setInstalling(true);
    try {
      await installVoice();
      setNatural(true);
      chooseVoice(NATURAL);
    } catch (reason) {
      latest.current.onProblem(String(reason));
    } finally {
      setInstalling(false);
    }
  }, [chooseVoice]);

  // A new speed applies at once.
  useEffect(() => {
    if (session.current.state === "playing") void speak();
  }, [options.rate, speak]);

  useEffect(() => {
    session.current.sleep = sleep;
    session.current.chapter = undefined;
    if (sleep === "off" || sleep === "chapter") return;
    const timer = window.setTimeout(
      () => {
        pause();
        setSleep("off");
      },
      Number(sleep) * 60_000,
    );
    return () => window.clearTimeout(timer);
  }, [sleep, pause]);

  return {
    state,
    session,
    voices,
    voice,
    sleep,
    setSleep,
    chooseVoice,
    natural,
    installing,
    spanish,
    install,
    play,
    pause,
    moved,
    show,
    toggle,
    skip,
    stop,
  };
}
