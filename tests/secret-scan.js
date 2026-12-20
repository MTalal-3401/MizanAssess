const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const ignoredDirectories = new Set(['.git', 'backups', 'outputs', 'node_modules']);
const ignoredExtensions = new Set(['.xlsx', '.zip', '.gz', '.png', '.jpg', '.jpeg', '.pdf']);
const secretPatterns = [
  { label: 'OpenAI API key', regex: /sk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { label: 'Supabase secret key', regex: /sb_secret_[A-Za-z0-9_-]{20,}/g },
  { label: 'private key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g }
];

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) return [];
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(fullPath);
    if (ignoredExtensions.has(path.extname(entry.name).toLowerCase())) return [];
    return [fullPath];
  });
}

const findings = [];
for (const filePath of filesUnder(root)) {
  const source = fs.readFileSync(filePath, 'utf8');
  for (const pattern of secretPatterns) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(source)) {
      findings.push(`${pattern.label}: ${path.relative(root, filePath)}`);
    }
  }
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*OPENAI_API_KEY\s*=\s*(.+?)\s*$/);
    if (!match) continue;
    const value = match[1].replace(/^['"]|['"]$/g, '');
    const placeholder = /^(?:PASTE_|YOUR_|CHANGE_|<)/i.test(value);
    if (value && !placeholder) findings.push(`OpenAI environment value: ${path.relative(root, filePath)}`);
  }
}

assert.deepStrictEqual(findings, [], `Potential secrets found:\n${findings.join('\n')}`);
console.log('Secret scan checks passed.');
