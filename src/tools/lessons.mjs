import { text } from '../lib/content.mjs';
import { LessonStore } from '../lessons.mjs';
import { ProposalStore, readUserCatalog } from '../promote.mjs';

/**
 * The read side of the lesson store: search before writing tricky Stata, fetch
 * one lesson by id (which records the reuse), or see what the ledger suggests
 * writing up.
 */
export default {
  name: 'stata_lessons',
  title: 'Search this project\'s Stata lessons',
  description:
    "Search the project's accumulating lesson library before writing tricky Stata. Returns lessons written by earlier runs (problem, fix, working snippet, tags, reuse count). Pass `id` to read one in full — that counts as a reuse. Pass `drafts: true` to get lesson drafts derived from the run ledger (a do-file that failed and later succeeded), which you then write up with stata_lesson_add. Pass `promotions: true` to see what has been proposed for the shared catalogue and what is still waiting for a decision.",
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Keywords (Chinese or English) — e.g. "destring merge key" or "变量重定义 r(110)".' },
      id: { type: 'string', description: 'Lesson id from a previous search, e.g. "l-m4x1-ab2c".' },
      tag: { type: 'string', description: 'Only lessons carrying this tag.' },
      limit: { type: 'number', minimum: 1, maximum: 50, description: 'How many lessons (default 5 for a search, 20 for a list).' },
      drafts: { type: 'boolean', description: 'Return lesson drafts derived from the ledger instead of stored lessons.' },
      promotions: { type: 'boolean', description: 'Return catalogue proposals and their decision status instead of lessons.' },
      cwd: { type: 'string', description: 'Project directory holding .stata-copilot/lessons.json (default: the server working directory).' },
    },
    additionalProperties: false,
  },
  async handler(ctx, args) {
    const cwd = args.cwd ?? ctx.config?.cwd ?? process.cwd();
    const store = new LessonStore({ cwd });

    if (args.promotions) {
      const [proposals, catalog] = await Promise.all([
        new ProposalStore({ cwd }).list({ limit: args.limit ?? 20 }),
        readUserCatalog(),
      ]);
      return {
        content: [
          text({
            pending: proposals.filter((p) => p.status === 'pending').length,
            proposals,
            userCatalog: { entries: Object.keys(catalog.entries ?? {}).length, note: 'approved entries are live in every project' },
            next: 'Decide with stata_lesson_promote { proposal, decision, note }; propose a new one with stata_lesson_promote { lesson, scope }.',
          }),
        ],
      };
    }

    if (args.id) {
      const lesson = await store.get(String(args.id));
      if (!lesson) return { isError: true, content: [text({ error: `No lesson ${args.id}`, hint: 'Search first with stata_lessons {query}.' })] };
      return { content: [text(lesson)] };
    }

    if (args.drafts) {
      const drafts = await store.suggestDrafts(ctx.session.ledger.entries, { limit: args.limit ?? 5 });
      return {
        content: [
          text({
            drafts,
            note: drafts.length
              ? 'Each draft is a do-file that failed and later succeeded. Write the cause and the change with stata_lesson_add; do not invent one.'
              : 'No failure→success pair in the ledger yet. A lesson can still be written by hand with stata_lesson_add.',
          }),
        ],
      };
    }

    if (args.query) {
      const hits = await store.search(String(args.query), { limit: args.limit ?? 5, tag: args.tag ?? null });
      return { content: [text({ query: args.query, total: (await store.load()).length, hits })] };
    }

    const [lessons, summary] = await Promise.all([store.list({ limit: args.limit ?? 20, tag: args.tag ?? null }), store.summary()]);
    return { content: [text({ summary, lessons })] };
  },
};
