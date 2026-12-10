import { text } from '../lib/content.mjs';
import { LessonStore } from '../lessons.mjs';

/**
 * The write side: one call, one lesson. Written for how a failure actually
 * feels — you know the symptom and the fix right after fixing it, and you will
 * never come back to write it up later.
 */
export default {
  name: 'stata_lesson_add',
  title: 'Record a Stata lesson',
  description:
    'Record one lesson learned during this session: what failed, why, and the code that worked. Written to <cwd>/.stata-copilot/lessons.json (+ a LESSONS.md mirror) so the next run — or the next agent — finds it with stata_lessons. Call it right after you fix something non-obvious; do not batch it up.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'One-line headline, searchable: "merge key type mismatch between CLDS waves".' },
      problem: { type: 'string', description: 'The symptom as it appeared: the command, the r(code), the wrong number.' },
      fix: { type: 'string', description: 'The cause and the change that fixed it. This is the part a future run needs.' },
      code: { type: 'string', description: 'Optional working snippet (the after version).' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags: merge, panel, destring, esttab…' },
      errorCode: { type: 'number', description: 'Stata return code, if there was one (601, 110…).' },
      cwd: { type: 'string', description: 'Project directory holding .stata-copilot/ (default: the server working directory).' },
    },
    required: ['title', 'problem', 'fix'],
    additionalProperties: false,
  },
  async handler(ctx, args) {
    const store = new LessonStore({ cwd: args.cwd ?? ctx.config?.cwd ?? process.cwd() });
    const result = await store.add({
      title: args.title,
      problem: args.problem,
      fix: args.fix,
      code: args.code ?? '',
      tags: args.tags ?? [],
      errorCode: args.errorCode ?? null,
      source: 'agent',
    });
    return {
      content: [
        text({
          ...result,
          hint: result.added
            ? 'Stored. It is searchable by the next run through stata_lessons.'
            : 'An identical title already exists; update that lesson instead of adding a near-duplicate.',
        }),
      ],
    };
  },
};
