/**
 * Promotion: from a project's notes to the catalogue that ships with the package.
 *
 * A lesson lives in one project. A catalog entry lives in every project. Moving
 * one to the other is a judgement call, so it is a *review*, not a sync:
 *
 *   propose → list (with the ledger evidence) → approve / reject → merge
 *
 * Three tiers, and the difference between them is who can change them:
 *
 *   project  `<cwd>/.stata-copilot/lessons.json`           the agent, freely
 *   user     `~/.stata-copilot/catalog.json`               only on approval here
 *   builtin  `src/errors-catalog.mjs` (this package)       only by a release
 *
 * The user tier is live immediately — approval refreshes the diagnosis for the
 * next run, in every project. The builtin tier cannot be written at runtime
 * (it is code inside the package), so an approval there produces a reviewable
 * patch for `src/errors-catalog.mjs` instead of pretending to install it.
 *
 * Nothing in this module writes a catalog without an explicit `decide()`. That
 * is the whole point: a lesson that "sounds right" is not yet a rule.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ERROR_CATALOG } from './errors-catalog.mjs';

const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
};

const writeJson = async (file, payload) => {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
};

/**
 * Where approved-for-everything entries live. `STATA_COPILOT_CATALOG` overrides
 * the location — tests use it so they never write the real home directory, and a
 * user can keep the catalogue next to the project if they prefer.
 */
export const userCatalogPath = () =>
  process.env.STATA_COPILOT_CATALOG ?? path.join(os.homedir(), '.stata-copilot', 'catalog.json');

export async function readUserCatalog() {
  const data = await readJson(userCatalogPath(), { version: 1, entries: {} });
  const entries = data?.entries && typeof data.entries === 'object' ? data.entries : {};
  return { version: 1, entries };
}

export async function writeUserCatalog(catalog) {
  await writeJson(userCatalogPath(), { version: 1, entries: catalog?.entries ?? {} });
}

/**
 * Builtin first, user second: an approved entry wins over the shipped one when
 * both describe the same code, because the user saw that Stata version fail.
 */
export function mergedCatalog(userCatalog = { entries: {} }) {
  const entries = userCatalog?.entries ?? {};
  const merged = { ...ERROR_CATALOG };
  for (const [code, entry] of Object.entries(entries)) {
    merged[Number(code)] = entry;
  }
  return merged;
}

const makeId = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const listOf = (value) =>
  (Array.isArray(value) ? value : value == null ? [] : [value]).map((item) => String(item).trim()).filter(Boolean);

/** Turn a project lesson into the catalogue shape (what `diagnose` returns). */
export function catalogEntryFromLesson(lesson, { cause = null } = {}) {
  const fixes = listOf([lesson.fix, lesson.code].filter(Boolean));
  return {
    returnCode: lesson.errorCode == null ? null : Number(lesson.errorCode),
    title: String(lesson.title ?? '').trim(),
    cause: String(cause ?? lesson.problem ?? '').trim(),
    fixes: fixes.slice(0, 4),
    source: {
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      project: lesson.project ?? null,
      approvedAt: null,
    },
  };
}

/**
 * The ledger is the only independent witness available: a failure carrying this
 * code, and a later success. A lesson written from memory is allowed, but it is
 * labelled `verified: false` and cannot be approved for the builtin tier.
 */
export function ledgerEvidence(entries = [], { errorCode = null } = {}) {
  const code = errorCode == null ? null : Number(errorCode);
  const failures = entries.filter((row) => row.ok === false && (code == null || Number(row.errorCode ?? row.returnCode) === code));
  if (!failures.length) return { verified: false, failures: [], laterSuccess: null };
  const lastFailure = failures[failures.length - 1];
  const success = entries.find((row) => {
    if (row.ok !== true) return false;
    if (!lastFailure.at || !row.at) return false;
    return String(row.at) >= String(lastFailure.at);
  });
  return {
    verified: Boolean(success),
    failures: failures.slice(-3).map((row) => ({ at: row.at ?? null, file: row.file ?? null, code: Number(row.errorCode ?? row.returnCode) || null })),
    laterSuccess: success ? { at: success.at ?? null, file: success.file ?? null } : null,
  };
}

/** A patch a maintainer can paste, not a file this process may write. */
export function renderCatalogPatch(entry) {
  const code = entry.returnCode ?? 'null';
  const fixes = listOf(entry.fixes).map((fix) => `      ${JSON.stringify(fix)},`).join('\n');
  return [
    `  ${code}: {`,
    `    title: ${JSON.stringify(entry.title)},`,
    `    cause: ${JSON.stringify(entry.cause)},`,
    '    fixes: [',
    fixes,
    '    ],',
    '  },',
  ].join('\n');
}

/**
 * What approving this proposal would actually change.
 *
 * A reviewer cannot judge `{title, cause, fixes}` in the abstract — the question
 * is always "different from what?". So the diff is taken against the catalogue as
 * it reads on this machine (user tier over builtin), field by field, and `fixes`
 * as a set rather than by position: reordering a fix is not a change, rewording
 * one is.
 */
export function diffEntry(before, after) {
  const code = after?.returnCode ?? before?.returnCode ?? null;
  if (!before) {
    return {
      code,
      status: 'new',
      summary: 'no entry for this code yet',
      fields: [
        { field: 'title', status: 'added', before: null, after: String(after?.title ?? '').trim() },
        { field: 'cause', status: 'added', before: null, after: String(after?.cause ?? '').trim() },
        {
          field: 'fixes',
          status: 'added',
          lines: listOf(after?.fixes).map((text) => ({ status: 'added', text })),
        },
      ],
    };
  }

  const fields = [];
  for (const field of ['title', 'cause']) {
    const a = String(before[field] ?? '').trim();
    const b = String(after[field] ?? '').trim();
    fields.push({ field, status: a === b ? 'same' : 'changed', before: a, after: b });
  }

  const beforeFixes = listOf(before.fixes);
  const afterFixes = listOf(after.fixes);
  const lines = [];
  for (const text of beforeFixes) if (!afterFixes.includes(text)) lines.push({ status: 'removed', text });
  for (const text of afterFixes) if (!beforeFixes.includes(text)) lines.push({ status: 'added', text });
  for (const text of afterFixes) if (beforeFixes.includes(text)) lines.push({ status: 'same', text });
  const fixesStatus = lines.some((line) => line.status !== 'same') ? 'changed' : 'same';
  fields.push({ field: 'fixes', status: fixesStatus, lines });

  const changed = fields.some((field) => field.status !== 'same');
  return {
    code,
    status: changed ? 'changed' : 'same',
    summary: changed ? 'would replace the current entry' : 'the catalogue already says this; approving only re-stamps it',
    fields,
  };
}

const DIFF_MARK = { added: '+', removed: '-', same: '=' };

/** The diff as text, so a review can be read without decoding JSON. */
export function renderDiff(diff) {
  if (!diff) return '';
  const head =
    diff.status === 'new'
      ? `r(${diff.code ?? '—'}) — new entry`
      : diff.status === 'same'
        ? `r(${diff.code ?? '—'}) — no change`
        : `r(${diff.code ?? '—'}) — changed`;
  const out = [head];
  if (diff.summary) out.push(`  ${diff.summary}`);
  for (const field of diff.fields ?? []) {
    if (field.status === 'same' && !field.lines) {
      out.push(`  ${field.field}: unchanged — ${field.after || field.before}`);
      continue;
    }
    out.push(`  ${field.field}`);
    if (field.lines) {
      for (const line of field.lines) out.push(`    ${DIFF_MARK[line.status]} ${line.text}`);
    } else if (field.status === 'same') {
      out.push(`    = ${field.after}`);
    } else if (field.status === 'added') {
      out.push(`    + ${field.after}`);
    } else {
      out.push(`    - ${field.before}`, `    + ${field.after}`);
    }
  }
  return out.join('\n');
}

export class ProposalStore {
  constructor({ cwd = process.cwd(), log = null } = {}) {
    this.cwd = path.resolve(cwd);
    this.log = log;
    this.dir = path.join(this.cwd, '.stata-copilot');
    this.file = path.join(this.dir, 'promotions.json');
    this.markdown = path.join(this.dir, 'PROMOTIONS.md');
    this.proposals = null;
  }

  async load({ reload = false } = {}) {
    if (this.proposals && !reload) return this.proposals;
    const data = await readJson(this.file, { version: 1, proposals: [] });
    this.proposals = Array.isArray(data?.proposals) ? data.proposals : [];
    return this.proposals;
  }

  async save() {
    await writeJson(this.file, { version: 1, proposals: this.proposals ?? [] });
    await this.writeMarkdown();
  }

  async writeMarkdown() {
    const proposals = this.proposals ?? [];
    const pending = proposals.filter((p) => p.status === 'pending');
    const merged = mergedCatalog(await readUserCatalog());
    const lines = [
      '# Catalogue proposals',
      '',
      'Generated from `promotions.json` — start a proposal with `stata_lesson_promote`,',
      'and decide it with `stata_lesson_promote { decision }`. Nothing here is live until approved.',
      '',
      `Pending: ${pending.length} of ${proposals.length}.`,
      '',
    ];
    for (const proposal of proposals) {
      lines.push(`## ${proposal.entry.title} — r(${proposal.entry.returnCode ?? '—'})`, '');
      lines.push(
        `- id: \`${proposal.id}\` · status: **${proposal.status}** · scope: ${proposal.scope}` +
          ` · evidence: ${proposal.evidence?.verified ? 'ledger-verified' : 'unverified'}`,
      );
      if (proposal.decidedAt) lines.push(`- decided: ${proposal.decidedAt}${proposal.note ? ` — ${proposal.note}` : ''}`);
      lines.push('', '**Cause.** ' + proposal.entry.cause, '');
      lines.push('**Fixes.**', ...listOf(proposal.entry.fixes).map((fix) => `- ${fix}`), '');
      const diff = diffEntry(merged[Number(proposal.entry.returnCode)] ?? null, proposal.entry);
      lines.push('**What approving this changes.**', '```text', renderDiff(diff), '```', '');
      if (proposal.scope === 'upstream') {
        lines.push('```js', renderCatalogPatch(proposal.entry), '```', '');
      }
    }
    await writeFile(this.markdown, lines.join('\n'), 'utf8');
  }

  async list({ status = null, limit = 20, withDiff = true } = {}) {
    await this.load();
    const pool = status ? this.proposals.filter((p) => p.status === status) : this.proposals;
    const rows = pool.slice(-Math.max(1, limit)).reverse();
    if (!withDiff) return rows;
    const merged = mergedCatalog(await readUserCatalog());
    return rows.map((proposal) => {
      const diff = diffEntry(merged[Number(proposal.entry.returnCode)] ?? null, proposal.entry);
      return { ...proposal, diff, diffText: renderDiff(diff) };
    });
  }

  async get(id) {
    await this.load();
    return this.proposals.find((p) => p.id === id) ?? null;
  }

  /**
   * Create a pending proposal. It never writes a catalog: `decide` does that.
   * Returns the existing pending proposal when the same title is proposed twice.
   */
  async propose({ lesson, scope = 'user', cause = null, evidence = null, note = null }) {
    if (!lesson) throw new Error('lesson is required');
    if (!['user', 'upstream'].includes(scope)) throw new Error('scope must be "user" or "upstream"');
    if (lesson.errorCode == null) throw new Error('only lessons tied to a Stata return code can be promoted');

    await this.load();
    const entry = catalogEntryFromLesson(lesson);
    const existing = this.proposals.find(
      (p) => p.status === 'pending' && p.scope === scope && p.entry.title.toLowerCase() === entry.title.toLowerCase(),
    );
    if (existing) return { created: false, proposal: existing };

    const record = {
      id: makeId(),
      lessonId: lesson.id,
      scope,
      status: 'pending',
      entry: { ...entry, cause: String(cause ?? entry.cause).trim() },
      evidence: evidence ?? { verified: false, failures: [], laterSuccess: null },
      note: note ?? null,
      createdAt: new Date().toISOString(),
      decidedAt: null,
    };
    this.proposals.push(record);
    await this.save();
    const diff = diffEntry(mergedCatalog(await readUserCatalog())[Number(entry.returnCode)] ?? null, record.entry);
    return { created: true, proposal: record, diff, diffText: renderDiff(diff) };
  }

  /**
   * Approve or reject. Approval writes the user catalog (live everywhere) or
   * finalizes the upstream patch; rejection is recorded so the same lesson is
   * not proposed again by a future run.
   */
  async decide({ id, decision, note = null }) {
    if (!['approve', 'reject'].includes(decision)) throw new Error('decision must be "approve" or "reject"');
    await this.load();
    const proposal = this.proposals.find((p) => p.id === id);
    if (!proposal) throw new Error(`no proposal ${id}`);
    if (proposal.status !== 'pending') throw new Error(`proposal ${id} was already ${proposal.status}`);

    if (decision === 'reject') {
      proposal.status = 'rejected';
      proposal.decidedAt = new Date().toISOString();
      proposal.note = note;
      await this.save();
      return { proposal, written: null, diff: null, diffText: '' };
    }

    if (proposal.scope === 'upstream' && !proposal.evidence?.verified) {
      throw new Error('an unverified proposal cannot be approved for the builtin catalogue — run the failing code once and retry, or approve it as scope "user"');
    }

    // Taken before the write, so it shows what the approval actually replaced.
    const diff = diffEntry(mergedCatalog(await readUserCatalog())[Number(proposal.entry.returnCode)] ?? null, proposal.entry);

    let written = null;
    if (proposal.scope === 'user') {
      if (proposal.entry.returnCode == null) throw new Error('the entry has no return code');
      const catalog = await readUserCatalog();
      catalog.entries[String(proposal.entry.returnCode)] = {
        ...proposal.entry,
        source: { ...proposal.entry.source, project: this.cwd, approvedAt: new Date().toISOString() },
      };
      await writeUserCatalog(catalog);
      written = { tier: 'user', file: userCatalogPath(), code: proposal.entry.returnCode };
    } else {
      written = { tier: 'builtin', file: path.join(this.cwd, '.stata-copilot', 'PROMOTIONS.md'), patch: renderCatalogPatch(proposal.entry) };
    }

    proposal.status = 'approved';
    proposal.decidedAt = new Date().toISOString();
    proposal.note = note;
    await this.save();
    return { proposal, written, diff, diffText: renderDiff(diff) };
  }
}
