// Set the password for signing in to Paddock. `--random` makes one up and prints it.
const crypto = require('crypto'); const fs = require('fs'); const os = require('os'); const path = require('path'); const readline = require('readline');
const { setPassword } = require('../auth');

const dir = process.env.PADDOCK_DATA || path.join(os.homedir(), '.config/paddock');
function ask(question) {
  return new Promise((done) => {
    const r = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    r.question(question, (a) => { r.close(); process.stdout.write('\n'); done(a); });
    r._writeToOutput = () => {}; // don't show what is typed
  });
}
(async () => {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.argv[2] === '--random') {
    const p = crypto.randomBytes(12).toString('base64url');
    await setPassword(dir, p);
    return console.log(p);
  }
  const p = await ask('New password: ');
  if (process.stdin.isTTY && await ask('Once more: ') !== p) throw new Error("Those weren't the same.");
  await setPassword(dir, p);
  console.log('Password set. Browsers signed in with the old one are signed out.');
})().catch((e) => { console.error(e.message); process.exit(1); });
