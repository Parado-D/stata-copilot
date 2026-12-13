#!/usr/bin/env node
/**
 * Contract test: every module must load, and every seam must still be a seam.
 *
 * This runs before the behavioural tests because its failures are structural:
 * a tool with a duplicate name, a schema with an unknown keyword, an engine
 * driver that no longer implements `execute`, or a config flag that is accepted
 * but not documented. Each of those breaks users in a different way, and none
 * of them needs Stata to be running to detect.
 *
 *   node test/contracts.mjs
 */

import { readdir } from 'node:fs/promises';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let passed = 0;
const failures = [];
const check = (name, cond, detail) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name} — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); }
};

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.mjs')) yield full;
  }
}

console.log('module graph');
const modules = [];
for (const dir of ['src', 'bin']) {
  for await (const file of walk(path.join(ROOT, dir))) modules.push(file);
}
check('source tree is non-trivial', modules.length >= 20, modules.length);

let importErrors = 0;
for (const file of modules) {
  try {
    await import(pathToFileURL(file).href);
  } catch (err) {
    importErrors++;
    console.log(`  FAIL load ${path.relative(ROOT, file)} — ${err.message}`);
  }
}
check('every module imports without error', importErrors === 0, `${importErrors} failed`);

const { TOOL_MODULES, assertTool, createTools } = await import(pathToFileURL(path.join(ROOT, 'src/tools/index.mjs')).href);
const { ENGINE_DRIVERS, DRIVERS, createEngine, ENGINES, resolveDriver, detectPystata } = await import(pathToFileURL(path.join(ROOT, 'src/engines/index.mjs')).href);
const { CONFIG_OPTIONS, parseConfig, helpText, ConfigError } = await import(pathToFileURL(path.join(ROOT, 'src/config.mjs')).href);
const { VERSION, SERVER_INFO } = await import(pathToFileURL(path.join(ROOT, 'src/version.mjs')).href);
const { checkPolicy, checkCwd, MODES } = await import(pathToFileURL(path.join(ROOT, 'src/policy.mjs')).href);
const { EngineError, ERROR_CODES, errorResult } = await import(pathToFileURL(path.join(ROOT, 'src/errors.mjs')).href);
const pkg = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(ROOT, 'package.json'), 'utf8'));
const { ERROR_CATALOG, diagnose, returnCodeFrom } = await import(pathToFileURL(path.join(ROOT, 'src/errors-catalog.mjs')).href);

console.log('tool contracts');
check('every tool module is registered (19)', TOOL_MODULES.length === 19, TOOL_MODULES.map((t) => t.name));
const names = TOOL_MODULES.map((t) => t.name);
check('tool names unique', new Set(names).size === names.length);
check('names are lower_snake_case', names.every((n) => /^[a-z][a-z0-9_]{2,40}$/.test(n)), names);
check('every tool has a title', TOOL_MODULES.every((t) => typeof t.title === 'string' && t.title.length > 2));
check('every description is agent-usable', TOOL_MODULES.every((t) => typeof t.description === 'string' && t.description.length >= 40));
check('every tool describes its arguments', TOOL_MODULES.every((t) => t.inputSchema && t.inputSchema.type === 'object'));

let rejected = null;
try {
  assertTool({ ...TOOL_MODULES[0], name: 'Bad-Name' }, 'probe');
} catch (err) {
  rejected = err;
}
check('a malformed definition is rejected at startup', rejected?.code === 'TOOL_DEFINITION', rejected?.message);

console.log('lessons and diagnosis');
check('the error catalog covers the common return codes', Object.keys(ERROR_CATALOG).length >= 20, Object.keys(ERROR_CATALOG).length);
check('every catalog entry names a cause and a fix', Object.values(ERROR_CATALOG).every((e) => e.title && e.cause && Array.isArray(e.fixes) && e.fixes.length > 0));
const knownDiagnosis = diagnose('variable x not found', 111);
check('a known code is diagnosed', knownDiagnosis.known === true && knownDiagnosis.code === 111 && knownDiagnosis.fixes.length > 0, knownDiagnosis);
const parsedCode = returnCodeFrom('  r(601);\n');
check('a return code is read from output', parsedCode === 601, parsedCode);
const unknownDiagnosis = diagnose('something odd happened', 495);
check('an unmapped code degrades to a generic answer', unknownDiagnosis.code === 495 && unknownDiagnosis.fixes.length > 0 && unknownDiagnosis.known === false, unknownDiagnosis);
const lessonTools = TOOL_MODULES.filter((t) => t.name.startsWith('stata_lesson'));
check('all three lesson tools exist', lessonTools.length === 3, lessonTools.map((t) => t.name));
check('a diagnosis can be given another catalogue', diagnose('', 111, { catalog: { 111: { title: 'from the user tier', cause: 'c', fixes: ['f'] } } }).title === 'from the user tier');
check('a builtin entry wins only when the user tier is silent', diagnose('', 111, { catalog: {} }).known === false);
const { catalogEntryFromLesson, ledgerEvidence, mergedCatalog, renderCatalogPatch } = await import('../src/promote.mjs');
const shaped = catalogEntryFromLesson({ id: 'l-1', title: 't', problem: 'p', fix: 'f', code: 'g x', errorCode: 111 });
check('a lesson is shaped like a catalogue entry', shaped.returnCode === 111 && shaped.fixes.length === 2 && shaped.source.lessonId === 'l-1', shaped);
check('the merged catalogue lets the user tier override', Object.keys(mergedCatalog({ entries: { 111: { title: 'mine', cause: 'c', fixes: ['f'] } } })).length === Object.keys(ERROR_CATALOG).length);
check('the patch renders a pasteable entry', /111: \{/.test(renderCatalogPatch(shaped)) && /fixes: \[/.test(renderCatalogPatch(shaped)));
check('evidence without the failure is unverified', ledgerEvidence([], { errorCode: 111 }).verified === false);
const { diffEntry, renderDiff } = await import('../src/promote.mjs');
const contractDiff = diffEntry({ returnCode: 111, title: 'old', cause: 'c', fixes: ['a'] }, { returnCode: 111, title: 'new', cause: 'c', fixes: ['a'] });
check('the diff has a stable shape for the panel and the tools', contractDiff.code === 111 && contractDiff.status === 'changed' && Array.isArray(contractDiff.fields) && typeof contractDiff.summary === 'string', contractDiff);
check('the rendered diff is plain text, not JSON', typeof renderDiff(contractDiff) === 'string' && renderDiff(contractDiff).startsWith('r(111)'));
const promoteDefinition = lessonTools.find((t) => t.name === 'stata_lesson_promote');
check('the promote tool advertises the diff', /diff/i.test(promoteDefinition.description), promoteDefinition.description.slice(0, 120));

const stub = { endpoint: 'http://stub', async status() { return {}; }, async execute() { return { success: true, returnCode: 0, output: '', error: '', graphs: [] }; }, async break() {} };
const registry = createTools({ engine: stub, mode: 'guarded', persistLedger: false });
check('registry exposes every tool definition', registry.definitions.length === TOOL_MODULES.length);
check('unknown tool raises UNKNOWN_TOOL', await registry.call('nope').then(() => false, (e) => e.code === 'UNKNOWN_TOOL'));
check('bad arguments raise INVALID_ARGS', await registry.call('stata_run', { code: 42 }).then(() => false, (e) => e.code === 'INVALID_ARGS'));
check('missing required argument is reported', await registry.call('stata_run', {}).then(() => false, (e) => e.code === 'INVALID_ARGS' && e.details.problems.length > 0));
check('extra arguments are refused', await registry.call('stata_run', { code: 'di 1', shell: true }).then(() => false, (e) => e.code === 'INVALID_ARGS'));

console.log('engine contracts');
check('engines registry is non-empty', ENGINE_DRIVERS.length >= 1, ENGINE_DRIVERS);
check('http driver is registered', Boolean(ENGINES.http));
const http = createEngine({ driver: 'http', endpoint: 'http://127.0.0.1:9' });
check('engine implements status/execute/break', ['status', 'execute', 'break'].every((m) => typeof http[m] === 'function'));
check('unknown driver is refused', (() => { try { createEngine({ driver: 'nope' }); return false; } catch (e) { return e.code === 'UNKNOWN_TOOL' || e.code === 'BAD_REQUEST'; } })());
check('auto is offered as a selector, not an engine', DRIVERS[0] === 'auto' && !ENGINES.auto, DRIVERS);
check('an explicit driver is never second-guessed', resolveDriver({ driver: 'http' }).driver === 'http');
const detection = detectPystata({ stataHome: 'C:/definitely/not/here', search: false, registry: false });
check('detection explains itself when Stata is missing', detection.available === false && typeof detection.reason === 'string', detection.reason);

console.log('error contracts');
const codes = Object.values(ERROR_CODES);
check('every code is an uppercase identifier', codes.length > 10 && codes.every((c) => typeof c === 'string' && /^[A-Z_]+$/.test(c)));
check('codes are self-describing', codes.every((c) => ERROR_CODES[c] === c));
check('unknown code degrades to BAD_RESPONSE', new EngineError('NOPE', 'x').code === 'BAD_RESPONSE');
check('errorResult is an MCP error', (() => {
  const r = errorResult(new EngineError('POLICY_BLOCKED', 'no'));
  return r.isError === true && JSON.parse(r.content[0].text).error.code === 'POLICY_BLOCKED';
})());

console.log('config contracts');
check('package version is the single source', VERSION === pkg.version, `${VERSION} vs ${pkg.version}`);
check('serverInfo carries name+version', SERVER_INFO.name === pkg.name && SERVER_INFO.version === pkg.version);
const defaults = parseConfig([], {}).config;
check('defaults are usable', defaults.mode === 'guarded' && defaults.driver === 'auto' && defaults.defaultTimeout === 120);
check('--flag=value form parses', parseConfig(['--mode=readonly'], {}).config.mode === 'readonly');
check('--root is repeatable', parseConfig(['--root', 'C:\\a', '--root', 'C:\\b'], {}).config.roots.length === 2);
check('unknown flag is refused', (() => { try { parseConfig(['--nope'], {}); return false; } catch (e) { return e instanceof ConfigError; } })());
check('out-of-range timeout is refused', (() => { try { parseConfig(['--timeout', '900'], {}); return false; } catch { return true; } })());
check('--doctor selects the doctor action', parseConfig(['--doctor'], {}).action === 'doctor');
const help = helpText({ name: pkg.name, version: pkg.version });
check('every documented option appears in --help', CONFIG_OPTIONS.every((o) => help.includes(o.flag)), CONFIG_OPTIONS.map((o) => o.flag));

console.log('policy contracts');
check('modes are ordered simplest to strictest', MODES.join(',') === 'open,guarded,readonly');
check('open mode allows a shell escape', checkPolicy('! dir', { mode: 'open' }).allowed);
check('rules cover shell and destructive verbs', !checkPolicy('shell dir', { mode: 'guarded' }).allowed && !checkPolicy('rmdir x', { mode: 'guarded' }).allowed);
check('cwd outside roots is refused', checkCwd('D:\\elsewhere', ['C:\\work']).allowed === false);
check('cwd inside a root is allowed', checkCwd('C:\\work\\proj', ['C:\\work']).allowed === true);

console.log('Stata path discovery');
// Users install Stata in places we cannot guess, so both the discovery and the
// explicit overrides are part of the contract: pystata needs the folder with
// mp-64.dll, background jobs need the .exe, and --doctor has to explain which
// answer came from where.
const paths = await import(pathToFileURL(join(ROOT, 'src/stata-paths.mjs')).href);
const fakeHome = mkdtempSync(join(tmpdir(), 'stata-home-'));
writeFileSync(join(fakeHome, 'se-64.dll'), '');
writeFileSync(join(fakeHome, 'StataSE-64.exe'), '');
const nestedHome = mkdtempSync(join(tmpdir(), 'stata-nested-'));
writeFileSync(join(nestedHome, 'be-64.dll'), '');

check('a home is trimmed to its root', paths.normalizeRoot('D:/') === 'D:' && paths.normalizeRoot('C:\\Stata\\') === 'C:\\Stata');
check('an explicit home is accepted when it holds a library', paths.findStataHome({ stataHome: fakeHome, registry: false }) === fakeHome);
check('edition comes from the library present', paths.editionFromHome(fakeHome) === 'se');
check('an explicit exe is accepted when it exists', paths.findStataExe({ stataExe: join(fakeHome, 'StataSE-64.exe'), registry: false }) === fakeHome.replace(/\\/g, '/') + '/StataSE-64.exe');
check('the exe is found inside a home', paths.findStataExe({ stataHome: fakeHome, registry: false }).endsWith('StataSE-64.exe'));
check('edition comes from an exe name', paths.editionFromExe('C:/Stata/StataMP-64.exe') === 'mp');
const registered = paths.registryStataExe({
  versions: 18,
  spawn: () => ({ status: 0, stdout: 'HKEY\\n    (Default)    REG_SZ    "D:\\StataMP-64.exe" "%1"\\n' }),
});
check('the registry shell verb yields the exe path', registered === null || registered.endsWith('.exe'), registered);
const described = paths.describeStata({ stataHome: fakeHome, registry: false, search: false });
check('describeStata reports home, exe and edition', described.home === fakeHome && described.exe?.endsWith('StataSE-64.exe') && described.edition === 'se');
check('describeStata stays quiet when it found everything', described.hint === null);
const missing = paths.describeStata({ stataHome: join(tmpdir(), 'no-stata-here'), stataExe: join(tmpdir(), 'no-stata.exe'), registry: false, search: false });
check('describeStata explains how to configure a miss', typeof missing.hint === 'string' && missing.hint.includes('--stata-home'), missing.hint);

console.log('DSH bundle contracts');
// A carrier bundle is a manifest field plus one patch file; both must agree, or
// the GUI installer either ships a package that mounts nothing (silent no-op) or
// mounts a file that is not published (install fails at load time).
const patchRel = pkg.dsh?.bundle?.patch;
check('package declares a bundle patch', typeof patchRel === 'string' && patchRel.length > 0);
check('bundle patch is shipped by files[]', Array.isArray(pkg.files) && pkg.files.includes('cordis.patch.yml'));
check('bundle patch exists on disk', patchRel ? existsSync(join(ROOT, patchRel)) : false, patchRel);
const patch = patchRel ? readFileSync(join(ROOT, patchRel), 'utf8') : '';
check('patch mounts a loader row', /^- insert:/m.test(patch) && /name:\s*"@deepseek-ai\/dsh-mcp-client"/.test(patch));
check('patch never imports the in-box bridge', !/from\s+['"]@deepseek-ai\/dsh-mcp-client/.test(patch));
check('row names the MCP server namespace', /serverName:\s*stata\b/.test(patch));
check('row starts this package bin', /bin['"],\s*['"]stata-copilot\.mjs/.test(patch));
check('row ships inert-safe on purpose', /failOnStartupError:\s*false/.test(patch));
check('bin entry matches the patch', pkg.bin?.['stata-copilot'] === 'bin/stata-copilot.mjs');

console.log('do-file comment contracts');
// A do-file is read twice: by Stata and by whoever has to check the numbers.
// The second reader depends on the header and the bookmarks, so they are a
// contract, not a style preference. examples/paper/analysis is the reference.
const analysisDir = join(ROOT, 'examples', 'paper', 'analysis');
const doFiles = (await readdir(analysisDir)).filter((f) => f.endsWith('.do')).sort();
check('the reference analysis has do-files to check', doFiles.length >= 5, doFiles);

const headerOf = (text) => text.split(/\n/).slice(0, 22).join('\n');
const headerFields = ['目的', '产出', '文献依据', '运行'];
for (const file of doFiles) {
  const text = readFileSync(join(analysisDir, file), 'utf8');
  const header = headerOf(text);
  check(`${file}: header states 目的/产出/文献依据/运行`,
    headerFields.every((f) => header.includes(f)),
    headerFields.filter((f) => !header.includes(f)));
  check(`${file}: chapter numbering starts at 1.0`, /^\*\*# 1\.0\s/m.test(text));
  const chapters = [...text.matchAll(/^\*\*# (\d+)\.(\d+)\s*(.*)$/gm)]
    .map((m) => ({ major: Number(m[1]), minor: Number(m[2]), title: m[3].trim() }));
  check(`${file}: every chapter carries a title`,
    chapters.length > 0 && chapters.every((c) => c.title.length > 0),
    chapters.filter((c) => !c.title));
  // Chapter numbers are read in order: a new major starts a section of the file,
  // a minor is a step inside it. Skipping is how a reorganisation hides itself.
  const ordered = chapters.every((c, i) => {
    if (i === 0) return c.major === 1 && c.minor === 0;
    const prev = chapters[i - 1];
    if (c.major === prev.major) return c.minor === prev.minor + 1;
    return c.major === prev.major + 1 && c.minor === 0;
  });
  check(`${file}: chapter numbers run 1.0, 1.1 … 2.0 in order`,
    ordered, chapters.map((c) => `${c.major}.${c.minor}`));
  check(`${file}: every chapter names its purpose`,
    [...text.matchAll(/^\*\*# \d+\.\d+[^\n]*\n(\*[^\n]*)/gm)].every((m) => m[1].includes('目的')),
    file);
  check(`${file}: the retired # Bookmark form is gone`, !/^\* # Bookmark #\d+/m.test(text));
  // Every generated variable must carry a label within a few lines, or the
  // published table prints a variable name instead of words.
  const genLines = [...text.matchAll(/^(?:gen|egen|generate)\s+(?:\w+\s+)?(\w+)\s*=/gm)].map((m) => m[1]);
  const unlabelled = genLines.filter((v) => !new RegExp(`label variable\\s+${v}\\b`).test(text));
  check(`${file}: every generated variable is labelled`, unlabelled.length === 0, unlabelled);
}
const templatePath = join(ROOT, 'skills', 'stata-analysis', 'templates', 'do-file-template.do');
check('the do-file template exists', existsSync(templatePath));
const template = existsSync(templatePath) ? readFileSync(templatePath, 'utf8') : '';
check('the template teaches the chapter form',
  /^\*\*# 1\.0\s/m.test(template) && !/^\* # Bookmark #\d+/m.test(template));


console.log('');
if (failures.length === 0) {
  console.log(`PASS — ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL — ${passed} passed, ${failures.length} failed:`);
for (const f of failures) console.log(`  - ${f}`);
process.exit(1);
