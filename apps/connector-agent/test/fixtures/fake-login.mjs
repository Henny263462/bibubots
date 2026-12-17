// Fake login command speaking the JSON-lines protocol.
import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin });
const it = rl[Symbol.asyncIterator]();
const ask = async (field, label, secret) => {
  process.stdout.write(`${JSON.stringify({ ask: field, label, secret })}\n`);
  const { value } = await it.next();
  return value ?? "";
};
process.stdout.write("some noise that is not protocol\n");
const email = await ask("email", "E-Mail-Adresse", false);
const password = await ask("password", "Passwort", true);
if (password === "right") process.stdout.write(`${JSON.stringify({ ok: true, label: email })}\n`);
else process.stdout.write(`${JSON.stringify({ error: "Falsches Passwort." })}\n`);
rl.close();
