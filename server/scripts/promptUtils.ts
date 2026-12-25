import readline from 'node:readline';
import { Writable } from 'node:stream';

export function getCliArg(args: string[], flag: string): string {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return '';
  return args[idx + 1] ?? '';
}

export function promptText(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Reads a password without echoing characters on interactive TTY terminals.
 */
export function promptHiddenPassword(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      process.stdout.write(question);
      const rl = readline.createInterface({ input: process.stdin });
      rl.once('line', (line) => {
        rl.close();
        resolve(line);
      });
      rl.once('close', () => resolve(''));
      return;
    }

    let muted = false;
    const mutableStdout = new Writable({
      write(chunk: Buffer | string, encoding: BufferEncoding, callback: () => void) {
        if (!muted) {
          process.stdout.write(chunk, encoding);
        } else {
          const text = chunk.toString();
          if (text === '\r' || text === '\n' || text === '\r\n') {
            process.stdout.write(text);
          }
        }
        callback();
      },
    });

    process.stdout.write(`${question.replace(/: $/, '')} (hidden input, type & press Enter): `);
    muted = true;

    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    rl.on('SIGINT', () => {
      muted = false;
      rl.close();
      process.stdout.write('\n');
      reject(new Error('Aborted by user.'));
    });

    rl.question('', (answer) => {
      muted = false;
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}
