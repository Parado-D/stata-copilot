/**
 * The error catalogue: what a Stata return code usually means, and what to do
 * next.
 *
 * A bare `r(601)` in a transcript tells an agent nothing it can act on. The
 * catalogue turns the code into (a) the mechanism, (b) the two or three moves
 * that actually fix it, and (c) a one-line rule of thumb learned from this
 * project's runs. It is deliberately *diagnostic*, not exhaustive: a code we
 * have not seen is reported as unknown rather than guessed at.
 *
 * Keeping the catalogue here (not in a prompt, not in the skill) means the same
 * answer reaches every client — Claude Code, Codex, DSH, a bare curl session —
 * and a test can assert the whole table stays shaped the same way.
 */

/** @type {Record<number, {title: string, cause: string, fixes: string[], note?: string}>} */
export const ERROR_CATALOG = Object.freeze({
  9: {
    title: 'assertion is false',
    cause: '`assert <condition>` in the code did not hold — a deliberate check fired.',
    fixes: [
      'The check is telling you the data are not what the do-file assumes; do not delete the assert.',
      'Re-run the profile step (`stata_profile_data`) and compare N and the variable list with the assumption.',
      'If the assumption is out of date, change the assert and say why in the do-file comment.',
    ],
  },
  100: {
    title: 'varlist required',
    cause: 'A command that expects variable names was given none (often a macro that expanded to "").',
    fixes: [
      'Check that the local/global exists: `display "\`name\'"` before the command.',
      'On Windows batch, an undefined local expands to empty rather than erroring — this is the usual cause.',
      'If the list is built by a loop, print it once with `display` before using it.',
    ],
  },
  101: {
    title: 'too few variables specified',
    cause: 'The command needs at least N variables and got fewer (e.g. `reshape` without enough varlists).',
    fixes: ['Read the syntax for the exact minimum with `help <command>`', 'Build the varlist with `ds`/`ds, has(type)` and assert its length before the command.'],
  },
  109: {
    title: 'type mismatch',
    cause: 'A string was used where a number is required, or two incompatible types met (merge keys, `destring` targets).',
    fixes: [
      '`describe` the variables involved; `destring, replace` converts numeric-looking strings.',
      'For merge keys, make both sides the same type before merging — a string/numeric key fails silently-ish here.',
      'Factor variables need numeric (labelled) values, not strings.',
    ],
  },
  110: {
    title: 'already defined',
    cause: '`gen`/`generate` on a variable name that already exists — including the case where the same do-file ran twice in one session.',
    fixes: [
      'Use `capture drop <var>` before `gen`, or `replace` when the variable should already exist.',
      'Do not re-run a chapter in a dirty session: `stata_run_do` reloads the file, but a `stata_run` snippet can collide.',
      '`stata_lint` flags a second `gen` of the same name in one file.',
    ],
  },
  111: {
    title: 'variable not found (or no variables defined)',
    cause: 'Stata raises r(111) both when a name does not exist in the data in memory and when the dataset has no variables at all — a typo, a variable a merge dropped, or a `use`/`keep` that left nothing behind.',
    fixes: [
      '`describe, short` / `stata_profile_data` first: does the name exist, with that spelling, in the data actually loaded?',
      'If the dataset is empty, the failure is upstream: a `use` path, a `keep` that removed everything, or `clear` before the data step.',
      'After a merge, a `keep()` option can drop a variable the next step still uses; check the variable list before and after.',
    ],
  },
  119: {
    title: 'statement out of context',
    cause: 'A command appears where Stata does not allow it (e.g. `margins` before any estimation, `restore` with nothing preserved).',
    fixes: [
      'Check the ordering: estimate → post-estimation; `preserve` → modify → `restore`.',
      '`estimates restore <name>` is needed before a post-estimation command that uses old results.',
    ],
  },
  133: {
    title: 'unknown function',
    cause: 'A function name was misspelled, or belongs to a package that is not installed.',
    fixes: [
      '`help functions` lists built-ins; a user-written function needs its package installed.',
      'Check the package: `which <command>` and `ssc describe <package>`.',
      'A typo in `egen` subfunctions (`rowtotal`, `rowmean`) is a common case.',
    ],
  },
  198: {
    title: 'invalid syntax',
    cause: 'The parser could not read the statement — quoting, an unbalanced parenthesis, a missing comma, or an option the command does not have.',
    fixes: [
      'Read the caret: Stata prints it under the offending token; that is the token to fix, not the line after it.',
      'Test the pieces: run the command with the options removed one at a time.',
      'Inside a do-file, a Chinese full-width quote (`“`) or comma (`，`) looks identical to the ASCII one in an editor — replace it.',
    ],
    note: 'Batch mode (`/e`) reports r(198) for a missing do-file name, which reads like a syntax bug but is a path bug.',
  },
  199: {
    title: 'unrecognized command',
    cause: 'The command does not exist: package not installed, typo, or a line that is not Stata (pasted comment, continuation marker).',
    fixes: [
      '`which <command>` — if it fails, `ssc install` / `net install` the package.',
      'Inside `suest`/`tpm`/`defv` workflows this is usually a missing user package, not a syntax problem.',
      'A do-file that works interactively and fails in batch is often missing `set varabbrev off` plus a package path.',
    ],
  },
  200: {
    title: 'no observations',
    cause: 'The current sample is empty — a filter left nothing, or a `by` group is empty.',
    fixes: [
      '`count if <filter>` before the command to see whether the analytic sample survived the last step.',
      'A merge that dropped all rows (`keep(match)` with a mismatched key) is the usual cause in replication work.',
      '`tab <groupvar>, missing` shows whether the group used in `by` is empty.',
    ],
  },
  430: {
    title: 'convergence not achieved',
    cause: 'An iterative estimator (logit, mixed, glm) did not converge within its limit.',
    fixes: [
      'Check separation/collinearity first: a dummy that predicts the outcome perfectly makes convergence impossible.',
      'Raise `iterate()` modestly and report it; do not silently raise the limit until it "works".',
      'Scale predictors (e.g. weight/1000) — magnitudes in the 10^5 range slow or block convergence.',
    ],
  },
  459: {
    title: 'not sorted',
    cause: 'The data are not sorted the way the command needs (`by`, `merge`, `rolling`, some `egen` subfunctions).',
    fixes: [
      '`sort <key>` (or `bysort <key>`) immediately before, and keep that key explicit in the do-file.',
      '`xtset`/`tsset` must run before panel/time operators are used.',
      'A `preserve`/`restore` pair restores the old sort order; re-sort after restoring.',
    ],
  },
  480: {
    title: 'invalid file specification',
    cause: 'The filename is malformed for this platform — a reserved character, a directory that does not exist, or a path longer than Windows allows.',
    fixes: [
      'Quote the path and use forward slashes; avoid `%`, `"` and trailing dots in filenames.',
      'Create the output directory in the do-file (`mkdir`) before writing into it.',
      'On Windows, a very deep Chinese-named path can hit MAX_PATH — shorten the root.',
    ],
  },
  601: {
    title: 'file not found',
    cause: 'The path does not resolve from the current working directory — the single most common replication failure.',
    fixes: [
      'The cwd of a run is the `cwd` argument, not the do-file folder: check both.',
      'Data shipped with the project belongs under `data/`, outputs under `output/`; a hard-coded `E:\\share\\x.dta` from the author\'s machine will never resolve.',
      'Write the path in the do-file and check it with `confirm file` before `use`, so the failure names the file.',
    ],
  },
  602: {
    title: 'file already exists',
    cause: 'A command that refuses to overwrite (`save`, `log using`, `estimates save`, `export`) found the file already there.',
    fixes: [
      'Add `, replace` where the file is yours to overwrite.',
      'For `estimates save`, re-running a chapter needs `replace` on the first model and `append` on the rest.',
      'If the file is someone else\'s data, do not replace it — write to `output/` instead.',
    ],
  },
  603: {
    title: 'file could not be opened',
    cause: 'The file exists but cannot be opened: still open in Excel/Stata, locked by another process, or the path is a directory.',
    fixes: [
      'Close the file in Excel/Word and retry — a lock is the usual cause on Windows.',
      '`capture log close _all` when the log itself is the locked file.',
      'Write outputs to `output/`, never next to the source data, so a lock cannot corrupt a deliverable.',
    ],
  },
  606: {
    title: 'no dataset in memory',
    cause: 'A data-touching command ran before any `use`/`import` in this session.',
    fixes: [
      'Load the data first in the same run, or rely on the session state deliberately and say so.',
      'In a do-file, a failed `use` earlier does not stop the script in batch mode — the next command then hits r(606).',
    ],
  },
  616: {
    title: 'invalid name',
    cause: 'A variable/label name does not match Stata\'s rules: starts with a digit, contains spaces, punctuation or a reserved word.',
    fixes: [
      'Use `rename, lower` and `rename (old) (new)` with valid names; Stata allows letters, digits and `_`, starting with a letter or `_`.',
      '`clean` from `clean_do` style workflows renames a whole dataset to snake_case.',
      'Variable labels can hold the readable text; names must stay ASCII.',
    ],
  },
  908: {
    title: 'no room to add more variables',
    cause: 'The dataset hit the variable limit (`set maxvar`) — wide surveys with hundreds of constructed variables.',
    fixes: [
      '`set maxvar 32767` before loading (Stata 15+), then reload.',
      'Or `keep`/`drop` the variables the analysis needs before constructing more.',
    ],
  },
  506: {
    title: 'matrix has missing values',
    cause: 'A matrix operation received missing values — usually a constant/dummy that is missing for part of the sample.',
    fixes: [
      '`misstable summarize <varlist>` before building the matrix.',
      'Drop or impute explicitly; a matrix with a missing cell silently poisons `matrix` arithmetic.',
    ],
  },
  2000: {
    title: 'no observations',
    cause: 'Same mechanism as r(200); it appears from `xtset`/`tsset` when every panel is empty or the time variable is missing.',
    fixes: [
      'Check the panel id and time variable: `xtdescribe` reports the pattern.',
      'A year variable stored as string yields no observations — `destring` it first.',
    ],
  },
});

/** Text patterns used when no numeric code survived truncation. */
const TEXT_PATTERNS = [
  [/already defined/i, 110],
  [/file .* not found|no such file/i, 601],
  [/already exists/i, 602],
  [/not sorted/i, 459],
  [/unrecognized command/i, 199],
  [/invalid syntax/i, 198],
  [/no observations/i, 2000],
  [/type mismatch/i, 109],
  [/no variables defined/i, 111],
  [/unknown function/i, 133],
];

/** Pull the first `r(NNN);` out of an error message or transcript tail. */
export function returnCodeFrom(text) {
  if (!text) return null;
  const match = String(text).match(/\br\((\d{1,5})\)/);
  return match ? Number(match[1]) : null;
}

/**
 * Turn a failure into something an agent can act on.
 *
 * @param {string|null|undefined} message the engine's error text
 * @param {number|null|undefined} code    the numeric code, when the engine gave one
 * @param {object} [options]
 * @param {object} [options.catalog]      builtin + approved user entries (see promote.mjs)
 * @returns {{code: number|null, title: string, cause: string, fixes: string[], note?: string, known: boolean}}
 */
export function diagnose(message, code = null, { catalog = ERROR_CATALOG } = {}) {
  const numeric = Number.isFinite(Number(code)) && Number(code) > 0 ? Number(code) : returnCodeFrom(message);
  const entry = numeric != null ? catalog[numeric] : null;
  if (entry) {
    return { code: numeric, ...entry, known: true };
  }
  if (numeric != null) {
    return {
      code: numeric,
      title: `Stata return code r(${numeric})`,
      cause: 'Not in the catalogue yet — read the transcript line above the code; it names the command and the object that failed.',
      fixes: [
        '`help error` lists the code family; the transcript names the failing command.',
        'Re-run the single command with `capture noisily` to see which part failed.',
        'Record the cause with `stata_lesson_add` while it is still fresh — the next run finds it.',
      ],
      known: false,
    };
  }
  const text = message ? String(message) : '';
  for (const [pattern, patternCode] of TEXT_PATTERNS) {
    if (pattern.test(text)) return { ...diagnose(null, patternCode, { catalog }), code: patternCode };
  }
  return {
    code: null,
    title: 'no Stata return code found',
    cause: text.includes('busy') || text.includes('BUSY')
      ? 'The session was busy: another run was executing when this one arrived.'
      : 'The failure is at the transport or engine layer, not in the Stata code.',
    fixes: [
      'If the message mentions `busy`, wait or call `stata_break`, then retry.',
      'Check `stata_status` for reachability and the active driver.',
      'Re-run the same code once; a transport failure is not reproducible, a code failure is.',
    ],
    known: false,
  };
}

/** Attach `diagnosis` to a failed run payload; a successful run is returned as is. */
export function withDiagnosis(result, options = {}) {
  if (!result || result.success !== false) return result;
  const diagnosis = diagnose(result.error, result.returnCode, options);
  return { ...result, errorCode: diagnosis.code, diagnosis };
}
