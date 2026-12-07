import { fal, replicate, openai, gemini } from './api.js';
import { comfyui, a1111, copy } from './local.js';

export const CONNECTORS = [fal, replicate, openai, gemini, comfyui, a1111, copy];

export function getConnector(id) {
  return CONNECTORS.find((c) => c.id === id) || null;
}
