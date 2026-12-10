import { text } from '../lib/content.mjs';
import { LessonStore } from '../lessons.mjs';
import { ProposalStore, ledgerEvidence, readUserCatalog, userCatalogPath } from '../promote.mjs';

/**
 * The promotion tool: project note → review → catalog.
 *
 * `propose` and `decide` are separate on purpose. A proposal is a claim; an
 * approval is a decision someone made, recorded with a time and a note. In
 * between, the human (or the maintainer agent) sees the evidence: did this code
 * actually fail here, and did something later succeed?
 */
export default {
  name: 'stata_lesson_promote',
  title: 'Propose, review or decide the promotion of a lesson into the catalogue',
  description:
    "Move a project lesson into the shared diagnosis catalogue. `propose` turns lesson <id> into a pending proposal, collects the ledger evidence (a failure with that return code, and a later success) and shows a readable diff of what the catalogue would say afterwards. `list` shows the pending proposals with that diff. `approve` writes the entry into ~/.stata-copilot/catalog.json — live for every project at once, no release — or, for scope \"upstream\", finalizes a patch block for src/errors-catalog.mjs that ships with the next version. `reject` records the refusal so the same lesson is not proposed again. Approval is never automatic: the tool creates pending records and only an explicit approve/reject changes anything.",
  inputSchema: {
    type: 'object',
    properties: {
      lesson: { type: 'string', description: 'Lesson id to propose (from stata_lessons).' },
      scope: {
        type: 'string',
        enum: ['user', 'upstream'],
        description: 'user = this machine, all projects (default); upstream = the package catalogue, needs ledger-verified evidence and a release.',
      },
      cause: { type: 'string', description: 'Override the cause text (default: the lesson problem).' },
      evidence: { type: 'string', description: 'Extra evidence when the ledger cannot prove it, e.g. "reproduced twice on Stata 18 MP, fixed by ...".' },
      proposal: { type: 'string', description: 'Proposal id, for a decision.' },
      decision: { type: 'string', enum: ['approve', 'reject'], description: 'Decide a pending proposal.' },
      note: { type: 'string', description: 'Why — stored with the decision and shown by list.' },
      list: { type: 'boolean', description: 'List proposals and the current catalogue sizes.' },
      status: { type: 'string', enum: ['pending', 'approved', 'rejected'], description: 'Filter list by status.' },
      cwd: { type: 'string', description: 'Project directory holding .stata-copilot/ (default: the server working directory).' },
    },
    additionalProperties: false,
  },
  async handler(ctx, args) {
    const cwd = args.cwd ?? ctx.config?.cwd ?? process.cwd();
    const lessons = new LessonStore({ cwd });
    const proposals = new ProposalStore({ cwd });

    if (args.list) {
      const [items, catalog, sessionCatalog] = await Promise.all([
        proposals.list({ status: args.status ?? null, limit: 20 }),
        readUserCatalog(),
        ctx.session?.catalog?.(),
      ]);
      return {
        content: [
          text({
            pending: items.filter((p) => p.status === 'pending').length,
            proposals: items,
            catalog: {
              builtin: sessionCatalog?.builtinCount ?? null,
              user: Object.keys(catalog.entries ?? {}).length,
              userFile: userCatalogPath(),
            },
            file: proposals.file,
            markdown: proposals.markdown,
          }),
        ],
      };
    }

    if (args.proposal) {
      const decision = args.decision;
      if (!decision) throw new Error('pass decision: "approve" or "reject" with a proposal id');
      const { proposal, written, diff, diffText } = await proposals.decide({ id: String(args.proposal), decision, note: args.note ?? null });
      if (written?.tier === 'user') ctx.session?.refreshCatalog?.();
      return {
        content: [
          text({
            proposal,
            written,
            diff,
            diffText,
            next:
              written?.tier === 'user'
                ? 'Live now: the next failed run in any project uses this entry. The user catalogue overrides builtin entries for the same code.'
                : written?.tier === 'builtin'
                  ? 'Paste the patch into src/errors-catalog.mjs, bump the version, and release — a runtime process cannot rewrite code inside the package.'
                  : 'Recorded as rejected; it will not be proposed again.',
          }),
        ],
      };
    }

    if (args.lesson) {
      const records = await lessons.load();
      const lesson = records.find((record) => record.id === String(args.lesson));
      if (!lesson) throw new Error(`no lesson ${args.lesson} in ${lessons.file}`);
      if (lesson.errorCode == null) {
        throw new Error('only a lesson tied to a Stata return code can be promoted — set errorCode when adding it');
      }
      const evidence = ledgerEvidence(ctx.session?.ledger?.entries ?? [], { errorCode: lesson.errorCode });
      if (args.evidence) evidence.note = String(args.evidence).trim();
      const { created, proposal, diff, diffText } = await proposals.propose({
        lesson,
        scope: args.scope ?? 'user',
        cause: args.cause ?? null,
        evidence,
        note: args.evidence ?? null,
      });
      return {
        content: [
          text({
            created,
            proposal,
            diff,
            diffText,
            review: {
              entry: proposal.entry,
              evidence,
              verified: Boolean(evidence.verified),
              next: created
                ? `Read the diff above, then decide: stata_lesson_promote { proposal: "${proposal.id}", decision: "approve" } — or "reject" with a note.`
                : 'An identical pending proposal already exists; decide that one instead.',
            },
          }),
        ],
      };
    }

    throw new Error('pass lesson (to propose), proposal + decision (to decide), or list: true');
  },
};
