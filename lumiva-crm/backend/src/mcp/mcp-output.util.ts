type Obj = Record<string, unknown>;

/** Ключи, которые не должны уйти во внешний ИИ ни в каком инструменте — страховка поверх белых списков. */
const FORBIDDEN_KEY =
  /password|passwd|secret|token|api_?key|credential|passport|kimlik|visa_?number|migration_?card|birth_?(date|place|day)|father_?name|mother_?name|document_?(number|no|issue)|^tenant_?id$/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Obj)
        .filter(([k]) => !FORBIDDEN_KEY.test(k))
        .map(([k, v]) => [k, redact(v)]),
    );
  }
  return value;
}

export const pick =
  (fields: string[]) =>
  (row: unknown): Obj => {
    const src = (row ?? {}) as Obj;
    return Object.fromEntries(
      fields.filter((f) => src[f] !== undefined).map((f) => [f, src[f]]),
    );
  };

/** Ошибка инструмента ({ ok:false } или { error }) — её белые списки не трогают. */
export const isToolError = (v: unknown): v is Obj =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  ((v as Obj).ok === false || typeof (v as Obj).error === 'string');

export const omit = (row: unknown, fields: string[]): Obj =>
  Object.fromEntries(
    Object.entries((row ?? {}) as Obj).filter(([k]) => !fields.includes(k)),
  );
