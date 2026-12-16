'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const patterns = [
  /sk_(?:live|test)_[A-Za-z0-9]{12,}/g,
  /mfa\.[A-Za-z0-9_-]{30,}/g,
  /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{25,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /gh[pousr]_[A-Za-z0-9]{30,}/g,
  /github_pat_[A-Za-z0-9_]{30,}/g,
  /(?:password|client_secret|api_key|bot_token)\s*[:=]\s*['"][^'"\r\n]{12,}['"]/gi
];
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
let findings = 0;
for (const file of new Set(files)) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size > 5_000_000) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (patterns.some((pattern) => { pattern.lastIndex = 0; return pattern.test(line); })) {
      console.log(`${file}:${index + 1} possível segredo`);
      findings++;
    }
  }
}
console.log(`${findings} ocorrência(s) para revisão.`);
process.exitCode = findings ? 1 : 0;
