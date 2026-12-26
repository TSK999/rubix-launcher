// Keep the full lint report visible. Prevent expansion of legacy any use.
const { ESLint } = require("eslint");
const path = require("node:path");
(async () => {
  const limits = require("./legacy-any-counts.json");
  const lint = new ESLint();
  const files = await lint.lintFiles(["."]);
  let legacy = 0;
  let errors = 0;
  for (const f of files) {
    const file = path.relative(process.cwd(), f.filePath).split(path.sep).join("/");
    let remaining = limits[file] || 0;
    for (const issue of f.messages) {
      if (issue.severity !== 2) continue;
      if (issue.ruleId === "@typescript-eslint/no-explicit-any" && remaining-- > 0) {
        legacy++;
        continue;
      }
      console.error(file,issue.line,issue.message);
      errors++;
    }
  }
  console.log({errors,legacy});
  if (errors) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
