/**
 * The lesson store: what this project learned about Stata, and why.
 *
 * The loop this closes is: run → fail → diagnose → write down the cause →
 * *next* run finds the note before repeating the mistake. Two things make that
 * more than a log file:
 *
 *   - a lesson is written in the shape a future run needs (problem, cause/fix,
 *     the working snippet, tags), not in the shape of a transcript;
 *   - `uses` is incremented when a lesson is actually retrieved, so the store
 *     accumulates evidence of which notes earn their place.
 *
 * Storage is a project file, `<cwd>/.stata-copilot/lessons.json`, plus a
 * generated `LESSONS.md` mirror. JSON is what the search reads; markdown is what
 * a coauthor reads in the repo, and it is regenerated from the JSON so the two
 * cannot drift.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { diagnose } from './errors-catalog.mjs';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'then',
  'than', 'has', 'have', 'was', 'were', 'are', 'not', 'you', 'your', 'its',
  'can', 'use', 'using', 'but', 'all', 'any', 'may', 'also', 'does', 'did',
]);

/** Latin words plus CJK bigrams — enough for mixed Chinese/English notes. */
export function tokenize(text) {
  const source = String(text ?? '').toLowerCase();
  const out = [];
  for (const word of source.match(/[a-z][a-z0-9_]{1,}/g) ?? []) {
    if (!STOPWORDS.has(word)) out.push(word);
  }
  for (const run of source.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (run.length === 1) out.push(run);
    for (let i = 0; i < run.length - 1; i += 1) out.push(run.slice(i, i + 2));
  }
  return out;
}

const normalizeTitle = (title) =>
  String(title ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, '')
    .trim();

const makeId = () => `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
};

export class LessonStore {
  constructor({ cwd = process.cwd(), log = null } = {}) {
    this.cwd = path.resolve(cwd);
    this.log = log;
    this.dir = path.join(this.cwd, '.stata-copilot');
    this.file = path.join(this.dir, 'lessons.json');
    this.markdown = path.join(this.dir, 'LESSONS.md');
    this.records = null;
  }

  async load({ reload = false } = {}) {
    if (this.records && !reload) return this.records;
    const data = await readJson(this.file, { version: 1, lessons: [] });
    this.records = Array.isArray(data?.lessons) ? data.lessons : [];
    return this.records;
  }

  async save() {
    await mkdir(this.dir, { recursive: true });
    const payload = JSON.stringify({ version: 1, lessons: this.records ?? [] }, null, 2);
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, payload, 'utf8');
    await rename(tmp, this.file);
    await this.writeMarkdown();
  }

  /** The human-readable mirror; regenerated every save so it cannot drift. */
  async writeMarkdown() {
    const lessons = [...(this.records ?? [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const lines = [
      '# Stata lessons',
      '',
      'Generated from `lessons.json` by stata-copilot — edit a lesson through `stata_lesson_add`,',
      'not here, or the next save overwrites the change.',
      '',
      `Lessons: ${lessons.length}.`,
      '',
    ];
    for (const lesson of lessons) {
      lines.push(`## ${lesson.title}`, '');
      lines.push(`- id: \`${lesson.id}\` · tags: ${lesson.tags.length ? lesson.tags.join(', ') : '—'} · used ${lesson.uses}×`);
      if (lesson.errorCode) lines.push(`- Stata code: r(${lesson.errorCode})`);
      lines.push('', '**Problem.** ' + lesson.problem, '', '**Fix.** ' + lesson.fix, '');
      if (lesson.code) lines.push('```stata', lesson.code.trim(), '```', '');
    }
    await writeFile(this.markdown, lines.join('\n'), 'utf8');
  }

  /** Add one lesson; an identical title returns the existing record instead. */
  async add({ title, problem, fix, code = '', tags = [], errorCode = null, source = 'agent' }) {
    const cleanTitle = String(title ?? '').trim();
    if (cleanTitle.length < 6) throw new Error('title must be at least 6 characters');
    if (String(problem ?? '').trim().length < 10) throw new Error('problem must be at least 10 characters');
    if (String(fix ?? '').trim().length < 5) throw new Error('fix must be at least 5 characters');

    await this.load();
    const key = normalizeTitle(cleanTitle);
    const existing = this.records.find((lesson) => normalizeTitle(lesson.title) === key);
    if (existing) return { added: false, duplicateOf: existing.id, lesson: existing };

    const lesson = {
      id: makeId(),
      title: cleanTitle,
      problem: String(problem).trim(),
      fix: String(fix).trim(),
      code: String(code ?? '').trim(),
      tags: [...new Set((tags ?? []).map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))],
      errorCode: errorCode == null ? null : Number(errorCode) || null,
      source,
      createdAt: new Date().toISOString(),
      uses: 0,
      lastUsedAt: null,
    };
    this.records.push(lesson);
    await this.save();
    return { added: true, lesson };
  }

  /** Rank lessons against a query; `uses` breaks ties, not relevance. */
  async search(query, { limit = 5, tag = null } = {}) {
    await this.load();
    const queryTokens = new Set(tokenize(query));
    const pool = tag ? this.records.filter((lesson) => lesson.tags.includes(tag)) : this.records;
    if (!queryTokens.size) return pool.slice(-limit).reverse().map((lesson) => ({ ...lesson, score: 0 }));

    const scored = pool.map((lesson) => {
      const fields = [
        [lesson.title, 3],
        [lesson.tags.join(' '), 2],
        [lesson.problem, 2],
        [lesson.fix, 1],
        [lesson.code, 1],
      ];
      let hits = 0;
      for (const [value, weight] of fields) {
        const tokens = new Set(tokenize(value));
        for (const token of queryTokens) if (tokens.has(token)) hits += weight;
      }
      const score = hits / queryTokens.size + Math.min(lesson.uses, 20) * 0.01;
      return { ...lesson, score: Number(score.toFixed(3)) };
    });
    return scored
      .filter((lesson) => lesson.score > 0)
      .sort((a, b) => b.score - a.score || b.uses - a.uses)
      .slice(0, limit);
  }

  async list({ limit = 20, tag = null } = {}) {
    await this.load();
    const pool = tag ? this.records.filter((lesson) => lesson.tags.includes(tag)) : this.records;
    return pool.slice(-Math.max(1, limit)).reverse();
  }

  /** Fetch one lesson and record that it was used. */
  async get(id) {
    await this.load();
    const lesson = this.records.find((record) => record.id === id);
    if (!lesson) return null;
    lesson.uses += 1;
    lesson.lastUsedAt = new Date().toISOString();
    await this.save();
    return lesson;
  }

  /**
   * Draft lessons from the ledger: a do-file that failed and later succeeded is
   * the raw material of a lesson. The draft deliberately leaves `fix` for the
   * agent — the ledger knows *that* it worked, never *why*.
   */
  async suggestDrafts(entries = [], { limit = 5 } = {}) {
    const byFile = new Map();
    for (const row of entries) {
      const key = row.file ?? null;
      if (!key) continue;
      const current = byFile.get(key) ?? { failed: null, succeeded: null };
      if (row.ok === false && !current.failed) current.failed = row;
      if (row.ok === true && current.failed && !current.succeeded) current.succeeded = row;
      byFile.set(key, current);
    }
    const drafts = [];
    for (const [file, pair] of byFile) {
      if (!pair.failed || !pair.succeeded) continue;
      const diagnosis = diagnose(pair.failed.error ?? null, pair.failed.returnCode);
      drafts.push({
        file,
        failedAt: pair.failed.at ?? null,
        fixedAt: pair.succeeded.at ?? null,
        errorCode: diagnosis.code,
        title: `${path.basename(file)} — ${diagnosis.title}`,
        problem: String(pair.failed.error ?? '').trim().slice(0, 400) || `Failed with r(${diagnosis.code})`,
        suggestedFix: diagnosis.fixes,
        note: 'Fill in why it failed and what changed; the ledger has the symptom, not the cause.',
      });
      if (drafts.length >= limit) break;
    }
    return drafts;
  }

  async summary() {
    await this.load();
    const lessons = this.records ?? [];
    const last = lessons.reduce((acc, lesson) => (String(lesson.createdAt) > String(acc) ? lesson.createdAt : acc), '');
    return {
      count: lessons.length,
      path: this.file,
      tags: [...new Set(lessons.flatMap((lesson) => lesson.tags))].sort(),
      lastAdded: last || null,
      mostUsed: lessons.slice().sort((a, b) => b.uses - a.uses).slice(0, 3).map((lesson) => ({ id: lesson.id, title: lesson.title, uses: lesson.uses })),
    };
  }
}
