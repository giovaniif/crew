export interface Phrases {
  code: string;
  table: string;
  link: string;
  rest: string;
  approval: string;
  approvalFor(what: string): string;
  failed: string;
  failedFor(why: string): string;
  done: string;
  sample: string;
}

const EN: Phrases = {
  code: "Code block omitted.",
  table: "Table omitted.",
  link: "a link",
  rest: "The rest is on screen.",
  approval: "Needs your approval.",
  approvalFor: (what) => `Needs your approval: ${what}`,
  failed: "The turn failed.",
  failedFor: (why) => `The turn failed: ${why}`,
  done: "Done.",
  sample: "Hi! This is how I read answers to you.",
};

const PT: Phrases = {
  code: "O código está na tela.",
  table: "A tabela está na tela.",
  link: "um link",
  rest: "O resto está na tela.",
  approval: "Preciso da sua aprovação.",
  approvalFor: (what) => `Preciso da sua aprovação: ${what}`,
  failed: "Não deu certo.",
  failedFor: (why) => `Não deu certo: ${why}`,
  done: "Pronto.",
  sample: "Oi! É assim que eu leio as respostas para você.",
};

const ES: Phrases = {
  code: "El código está en pantalla.",
  table: "La tabla está en pantalla.",
  link: "un enlace",
  rest: "El resto está en pantalla.",
  approval: "Necesito tu aprobación.",
  approvalFor: (what) => `Necesito tu aprobación: ${what}`,
  failed: "No salió bien.",
  failedFor: (why) => `No salió bien: ${why}`,
  done: "Listo.",
  sample: "¡Hola! Así te leo las respuestas.",
};

export function phrasesFor(language?: string): Phrases {
  return { pt: PT, es: ES }[language ?? ""] ?? EN;
}
