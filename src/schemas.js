// JSON schemas for what the language model returns. Kept strict-mode compatible
// (every property required, no extra properties) so providers with structured
// outputs can enforce them.

export const BRIEF_FIELDS = [
  'subject', 'action', 'setting', 'style', 'mood', 'lighting', 'camera', 'composition',
  'text_in_image', 'colors', 'motion', 'audio', 'must_include', 'must_avoid',
];

const str = { type: 'string' };
const strList = { type: 'array', items: str };

export const BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: BRIEF_FIELDS,
  properties: Object.fromEntries(BRIEF_FIELDS.map((f) => [f, str])),
};

export const TRANSLATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['brief', 'prompt', 'negative_prompt', 'params', 'assumptions', 'notes'],
  properties: {
    brief: BRIEF_SCHEMA,
    prompt: str,
    negative_prompt: str,
    params: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'value'],
        properties: { name: str, value: str },
      },
    },
    assumptions: strList,
    notes: str,
  },
};

export const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'matches', 'issues', 'fix'],
  properties: {
    score: { type: 'integer' },
    matches: strList,
    issues: strList,
    fix: str,
  },
};

export const ROUTE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['target', 'reason'],
  properties: { target: str, reason: str },
};
