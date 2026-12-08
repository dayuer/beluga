import { z } from 'zod';
import { tool } from '../../agent/tool-kit.js';
import { WORK_DOMAINS } from './schema.js';
import type { ConsultInput } from './types.js';

/**
 * 挂载在 `beluga_board` 上的跨界只读专家会诊工具（仅限自有运行且非 checkOnly 时提供）。
 */

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

export function consultSpecialistToolDef(consult: (input: ConsultInput) => Promise<string>) {
  return tool(
    'consult_specialist',
    'Consult another specialist model on duty (read-only) when you hit a cross-domain question, tricky architecture edge case, or native/UI detail outside your main strength.',
    {
      domain: z.enum(WORK_DOMAINS).describe('Specialty needed: architecture, backend, ui, review, testing, or docs'),
      question: z.string().min(5).max(4000).describe('Concrete question to ask the specialist'),
      context: z.string().max(6000).optional().describe('Relevant file paths, error output, or constraints'),
    },
    async (a) => {
      try {
        const text = await consult({ domain: a.domain, question: a.question, ...(a.context ? { context: a.context } : {}) });
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }], isError: true };
      }
    },
    { annotations: READ_ONLY },
  );
}
