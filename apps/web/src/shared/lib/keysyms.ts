export const keysyms = (text: string): number[] =>
  [...text.replace(/[\r\n]+$/, "").replace(/\r\n?|\n/g, " ")].map((c) => {
    const code = c.codePointAt(0)!;
    if (c === "\t") return 0xff09;
    return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? code : 0x01000000 | code;
  });

export const MODIFIERS: [number, string][] = [
  [0xffe3, "ControlLeft"],
  [0xffe4, "ControlRight"],
  [0xffe9, "AltLeft"],
  [0xffea, "AltRight"],
  [0xffeb, "MetaLeft"],
  [0xffec, "MetaRight"],
];

const isV = (e: Pick<KeyboardEvent, "key" | "code">) => (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === "v" : e.code === "KeyV");

export const isPaste = (e: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">, mac: boolean) =>
  isV(e) && !e.altKey && !e.shiftKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
