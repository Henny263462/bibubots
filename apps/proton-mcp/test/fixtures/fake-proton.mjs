// Fake `proton` CLI for tests. Records nothing; answers a few commands like the real one.
import readline from "node:readline";

const args = process.argv.slice(2);
const has = (a) => args.includes(a);
const val = (name) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
const words = [];
for (const a of args) {
  if (a.startsWith("-")) break;
  words.push(a);
}
const cmd = words.slice(0, 3).join(" ");

async function readAll() {
  let s = "";
  for await (const c of process.stdin) s += c;
  return s;
}

if (cmd.startsWith("account login")) {
  const rl = readline.createInterface({ input: process.stdin });
  const it = rl[Symbol.asyncIterator]();
  const ask = async (label, raw = false) => {
    process.stderr.write(raw ? `${label} ` : `${label}: `);
    const { value } = await it.next();
    return (value ?? "").trim();
  };
  const user = val("--user");
  process.stderr.write("Signing in…\r\n");
  const password = await ask("Password");
  if (password !== "pw") {
    process.stderr.write("Error: Incorrect login credentials. Please try again.\r\n");
    process.exit(2);
  }
  if (user === "captcha@x.de") {
    process.stderr.write("\r\nProton wants to confirm you are human. Solve the CAPTCHA on this page -\r\nyou can open it on any device:\r\n\r\n  https://verify.proton.me/?token=t1\r\n\r\n");
    await ask("Press Enter once it says you are verified.", true);
  }
  if (user?.startsWith("2fa")) {
    const code = await ask("Two-factor code");
    if (code !== "123456") {
      process.stderr.write("Error: incorrect two-factor code\r\n");
      process.exit(2);
    }
  }
  process.stdout.write(`✓ Signed in as ${user}\r\n`);
  process.exit(0);
} else if (cmd === "account get") {
  process.stdout.write(JSON.stringify({ account: { email: "real@proton.me" } }));
} else if (cmd === "mail conversations list") {
  process.stdout.write(JSON.stringify({ conversations: [{ id: "C1", subject: args.join(" "), num_messages: 1, num_unread: 1, num_attachments: 0, time: 1765965900, senders: [] }], count: 1 }));
} else if (cmd === "mail drafts create") {
  const body = await readAll();
  process.stdout.write(JSON.stringify({ action: "created", count: 1, dry_run: false, ids: [`D-${body.length}`], kind: "draft" }));
} else if (cmd === "mail conversations get") {
  process.stderr.write("Error: session expired\n");
  process.exit(2);
} else {
  process.stderr.write(`Error: unknown command ${cmd}\n`);
  process.exit(1);
}
