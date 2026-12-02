/**
 * Prints one GitHub Actions annotation with its title and message escaped.
 * Use it from workflows instead of a raw `echo "::warning title=...::..."`.
 *
 *   npx tsx scripts/annotate.ts warning "Title, with commas: and colons" "Message"
 */
import { type Annotation, workflowCommand } from '../src/ci/workflow-command';

const [command, title, message] = process.argv.slice(2);
const kinds: Annotation[] = ['notice', 'warning', 'error'];
if (!kinds.includes(command as Annotation) || title === undefined || message === undefined) {
  console.error('usage: annotate.ts <notice|warning|error> <title> <message>');
  process.exit(2);
}
console.log(workflowCommand(command as Annotation, { title }, message));
