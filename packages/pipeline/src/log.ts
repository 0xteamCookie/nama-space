const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
export const dim = paint(2);
export const bold = paint(1);
export const green = paint(32);
export const red = paint(31);
export const cyan = paint(36);

export interface Logger {
  stage(name: string): void;
  done(detail?: string): void;
  info(msg: string): void;
  warn(msg: string): void;
}

export const silentLogger: Logger = { stage() {}, done() {}, info() {}, warn() {} };

export function consoleLogger(): Logger {
  let started = 0;
  let current = '';
  return {
    stage(name) {
      current = name;
      started = performance.now();
      process.stdout.write(`  ${cyan('>')} ${name.padEnd(30)}`);
    },
    done(detail = '') {
      const ms = performance.now() - started;
      process.stdout.write(`${green('ok')} ${dim(`${ms.toFixed(0).padStart(6)} ms`)}  ${detail}\n`);
      current = '';
    },
    info(msg) {
      if (current) process.stdout.write('\n');
      console.log(`    ${dim(msg)}`);
    },
    warn(msg) {
      if (current) process.stdout.write('\n');
      console.log(`  ${red('!')} ${msg}`);
    },
  };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(2)} MB`;
}
